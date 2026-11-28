import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireAdmin, requireUser } from "./lib/auth";
import { isValidDate, rangesOverlap, todayUtc } from "./lib/dates";

const MAX_LOAN_DAYS = 30;

// Every status change notifies n8n. The notification runs in a scheduled action, so a slow or
// failing webhook never blocks or rolls back the user's action.
async function notify(ctx: MutationCtx, loanId: Id<"loans">, status: Doc<"loans">["status"]) {
  await ctx.scheduler.runAfter(0, internal.notify.sendLoanEvent, {
    loanId,
    idempotencyKey: `request_notification:${loanId}:${status}`,
    attempt: 1,
  });
}

async function hasApprovedOverlap(ctx: QueryCtx, toolId: Id<"tools">, start: string, end: string, ignore?: Id<"loans">) {
  const loans = await ctx.db.query("loans").withIndex("by_tool", (q) => q.eq("toolId", toolId)).collect();
  return loans.some((l) => l._id !== ignore && l.status === "approved" && rangesOverlap(start, end, l.startDate, l.endDate));
}

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const viewer = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removedAt !== undefined) throw new ConvexError("Tool not found");
    if (tool.ownerId === viewer._id) throw new ConvexError("You can't borrow your own tool");
    if (!isValidDate(startDate) || !isValidDate(endDate)) throw new ConvexError("Use valid dates");
    if (startDate < todayUtc()) throw new ConvexError("Start date can't be in the past");
    if (endDate < startDate) throw new ConvexError("End date must be on or after the start date");
    const days = (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000 + 1;
    if (days > MAX_LOAN_DAYS) throw new ConvexError(`Loans can be at most ${MAX_LOAN_DAYS} days`);
    if (await hasApprovedOverlap(ctx, toolId, startDate, endDate)) throw new ConvexError("The tool is already booked for those dates");

    const mine = await ctx.db.query("loans").withIndex("by_borrower", (q) => q.eq("borrowerId", viewer._id)).collect();
    if (mine.some((l) => l.toolId === toolId && l.status === "pending")) throw new ConvexError("You already have a pending request for this tool");

    const loanId = await ctx.db.insert("loans", {
      toolId,
      ownerId: tool.ownerId,
      borrowerId: viewer._id,
      startDate,
      endDate,
      status: "pending",
    });
    await notify(ctx, loanId, "pending");
    return loanId;
  },
});

async function loadLoan(ctx: QueryCtx, loanId: Id<"loans">) {
  const loan = await ctx.db.get(loanId);
  if (!loan) throw new ConvexError("Request not found");
  return loan;
}

export const approve = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const viewer = await requireUser(ctx);
    const loan = await loadLoan(ctx, loanId);
    if (loan.ownerId !== viewer._id) throw new ConvexError("Only the tool's owner can approve");
    if (loan.status !== "pending") throw new ConvexError("Only pending requests can be approved");
    if (await hasApprovedOverlap(ctx, loan.toolId, loan.startDate, loan.endDate, loanId)) {
      throw new ConvexError("Another approved loan overlaps these dates");
    }
    await ctx.db.patch(loanId, { status: "approved" });
    await notify(ctx, loanId, "approved");
  },
});

export const decline = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const viewer = await requireUser(ctx);
    const loan = await loadLoan(ctx, loanId);
    if (loan.ownerId !== viewer._id) throw new ConvexError("Only the tool's owner can decline");
    if (loan.status !== "pending") throw new ConvexError("Only pending requests can be declined");
    await ctx.db.patch(loanId, { status: "declined" });
    await notify(ctx, loanId, "declined");
  },
});

export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const viewer = await requireUser(ctx);
    const loan = await loadLoan(ctx, loanId);
    if (loan.borrowerId !== viewer._id) throw new ConvexError("Only the borrower can cancel");
    if (loan.status !== "pending") throw new ConvexError("Only pending requests can be cancelled");
    await ctx.db.patch(loanId, { status: "cancelled" });
    await notify(ctx, loanId, "cancelled");
  },
});

export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const viewer = await requireUser(ctx);
    const loan = await loadLoan(ctx, loanId);
    // The owner confirms the return: they're the one who knows the tool is back.
    if (loan.ownerId !== viewer._id) throw new ConvexError("Only the tool's owner can mark it returned");
    if (loan.status !== "approved") throw new ConvexError("Only active loans can be returned");
    await ctx.db.patch(loanId, { status: "returned", returnedAt: Date.now() });
    await notify(ctx, loanId, "returned");
  },
});

async function describe(ctx: QueryCtx, loan: Doc<"loans">) {
  const [tool, owner, borrower, events] = await Promise.all([
    ctx.db.get(loan.toolId),
    ctx.db.get(loan.ownerId),
    ctx.db.get(loan.borrowerId),
    ctx.db.query("automationEvents").withIndex("by_loan", (q) => q.eq("loanId", loan._id)).collect(),
  ]);
  const latest = events.sort((a, b) => b._creationTime - a._creationTime)[0];
  return {
    _id: loan._id,
    toolName: tool?.name ?? "Removed tool",
    ownerName: owner?.name ?? "Unknown",
    borrowerName: borrower?.name ?? "Unknown",
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    overdue: loan.status === "approved" && loan.endDate < todayUtc(),
    lastAutomation: latest
      ? { kind: latest.kind, status: latest.status, at: latest._creationTime, detail: latest.detail ?? null }
      : null,
  };
}

export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireUser(ctx);
    const loans = await ctx.db.query("loans").withIndex("by_borrower", (q) => q.eq("borrowerId", viewer._id)).order("desc").collect();
    return await Promise.all(loans.map((l) => describe(ctx, l)));
  },
});

export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireUser(ctx);
    const loans = await ctx.db.query("loans").withIndex("by_owner", (q) => q.eq("ownerId", viewer._id)).order("desc").collect();
    return await Promise.all(loans.map((l) => describe(ctx, l)));
  },
});

export const allForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").take(200);
    return await Promise.all(loans.map((l) => describe(ctx, l)));
  },
});
