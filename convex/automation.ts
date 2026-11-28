import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { firstName } from "./lib/auth";

const eventKind = v.union(v.literal("request_notification"), v.literal("overdue_reminder"));
const eventStatus = v.union(v.literal("sent"), v.literal("failed"), v.literal("retrying"));

// Only the fields a notification needs — no user IDs, tokens or other users' contact details.
export const loanEventPayload = internalQuery({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await ctx.db.get(loanId);
    if (!loan) return null;
    const [tool, owner, borrower] = await Promise.all([
      ctx.db.get(loan.toolId),
      ctx.db.get(loan.ownerId),
      ctx.db.get(loan.borrowerId),
    ]);
    // Who needs to hear about it: the owner for new/cancelled requests, the borrower otherwise.
    const toOwner = loan.status === "pending" || loan.status === "cancelled";
    const recipient = toOwner ? owner : borrower;
    const other = toOwner ? borrower : owner;
    return {
      loanId,
      status: loan.status,
      toolName: tool?.name ?? "a tool",
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipient: { email: recipient?.email ?? null, firstName: firstName(recipient?.name ?? "") },
      counterpartFirstName: firstName(other?.name ?? ""),
    };
  },
});

export const getEvent = internalQuery({
  args: { idempotencyKey: v.string() },
  handler: async (ctx, { idempotencyKey }) =>
    await ctx.db.query("automationEvents").withIndex("by_key", (q) => q.eq("idempotencyKey", idempotencyKey)).unique(),
});

// Upsert by idempotency key: a retry updates the same row instead of adding a new one.
export const recordEvent = internalMutation({
  args: {
    loanId: v.id("loans"),
    kind: eventKind,
    idempotencyKey: v.string(),
    status: eventStatus,
    attempts: v.number(),
    detail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, { status: args.status, attempts: args.attempts, detail: args.detail });
      return existing._id;
    }
    return await ctx.db.insert("automationEvents", args);
  },
});

export const overdueLoans = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", today))
      .collect();
    const out = [];
    for (const loan of loans) {
      const [tool, borrower, reminderToday] = await Promise.all([
        ctx.db.get(loan.toolId),
        ctx.db.get(loan.borrowerId),
        ctx.db
          .query("automationEvents")
          .withIndex("by_key", (q) => q.eq("idempotencyKey", `overdue_reminder:${loan._id}:${today}`))
          .unique(),
      ]);
      // Skip loans already reminded today, so a re-run of the workflow doesn't double-send.
      if (reminderToday?.status === "sent") continue;
      out.push({
        loanId: loan._id,
        dueDate: loan.endDate,
        toolName: tool?.name ?? "a tool",
        borrower: { email: borrower?.email ?? null, firstName: firstName(borrower?.name ?? "") },
      });
    }
    return out;
  },
});

// Write-back from n8n. Keyed per loan per day, so retries and re-runs are safe.
export const recordReminder = internalMutation({
  args: { loanId: v.string(), date: v.string(), status: v.union(v.literal("sent"), v.literal("failed")), detail: v.optional(v.string()) },
  handler: async (ctx, { loanId, date, status, detail }) => {
    const id = ctx.db.normalizeId("loans", loanId);
    if (!id || !(await ctx.db.get(id))) return { ok: false as const, error: "unknown loan" };
    const idempotencyKey = `overdue_reminder:${id}:${date}`;
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", idempotencyKey))
      .unique();
    if (existing?.status === "sent") return { ok: true as const, duplicate: true };
    if (existing) {
      await ctx.db.patch(existing._id, { status, attempts: existing.attempts + 1, detail });
    } else {
      await ctx.db.insert("automationEvents", { loanId: id, kind: "overdue_reminder", status, idempotencyKey, attempts: 1, detail });
    }
    return { ok: true as const, duplicate: false };
  },
});
