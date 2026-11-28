import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireAdmin, requireUser } from "./lib/auth";
import { todayUtc } from "./lib/dates";

export const CATEGORIES = ["power tools", "hand tools", "garden", "kitchen", "camping", "cleaning", "other"] as const;
const CONDITIONS = ["new", "good", "fair", "worn"] as const;

const LIMITS = { name: 80, description: 500 };

function validateTool(args: { name: string; category: string; condition: string; description: string }) {
  const name = args.name.trim();
  const description = args.description.trim();
  if (!name || name.length > LIMITS.name) throw new ConvexError(`Name must be 1–${LIMITS.name} characters`);
  if (description.length > LIMITS.description) throw new ConvexError(`Description must be under ${LIMITS.description} characters`);
  if (!(CATEGORIES as readonly string[]).includes(args.category)) throw new ConvexError("Unknown category");
  if (!(CONDITIONS as readonly string[]).includes(args.condition)) throw new ConvexError("Unknown condition");
  return { name, description, category: args.category, condition: args.condition };
}

// A tool is "on loan" if an approved, unreturned loan covers today.
async function availability(ctx: QueryCtx, toolId: Id<"tools">) {
  const today = todayUtc();
  const loans = await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId))
    .collect();
  const current = loans.find((l) => l.status === "approved" && l.startDate <= today && today <= l.endDate);
  return current ? { available: false, until: current.endDate } : { available: true, until: null };
}

async function activeTools(ctx: QueryCtx, category?: string) {
  const tools = category
    ? await ctx.db.query("tools").withIndex("by_category", (q) => q.eq("category", category)).collect()
    : await ctx.db.query("tools").collect();
  return tools.filter((t) => t.removedAt === undefined);
}

// Public page: name and category only. No owner, condition notes or availability,
// so anonymous visitors learn nothing about who owns what.
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await activeTools(ctx);
    return tools.map((t) => ({ _id: t._id, name: t.name, category: t.category }));
  },
});

export const listForUser = query({
  args: { category: v.optional(v.string()) },
  handler: async (ctx, { category }) => {
    const viewer = await requireUser(ctx);
    const tools = await activeTools(ctx, category || undefined);
    return await Promise.all(
      tools.map(async (t) => {
        const owner = await ctx.db.get(t.ownerId);
        return {
          _id: t._id,
          name: t.name,
          category: t.category,
          condition: t.condition,
          description: t.description,
          ownerName: owner?.name ?? "Unknown",
          ownerTrusted: owner?.trustedLender ?? false,
          isMine: t.ownerId === viewer._id,
          ...(await availability(ctx, t._id)),
        };
      }),
    );
  },
});

export const myListings = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireUser(ctx);
    const tools = await ctx.db.query("tools").withIndex("by_owner", (q) => q.eq("ownerId", viewer._id)).collect();
    return await Promise.all(
      tools.filter((t) => t.removedAt === undefined).map(async (t) => ({ ...t, ...(await availability(ctx, t._id)) })),
    );
  },
});

export const create = mutation({
  args: { name: v.string(), category: v.string(), condition: v.string(), description: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireUser(ctx);
    return await ctx.db.insert("tools", { ownerId: viewer._id, ...validateTool(args) });
  },
});

async function loadOwnTool(ctx: QueryCtx, toolId: Id<"tools">, viewer: Doc<"users">) {
  const tool = await ctx.db.get(toolId);
  if (!tool || tool.removedAt !== undefined) throw new ConvexError("Tool not found");
  if (tool.ownerId !== viewer._id) throw new ConvexError("You can only change your own listings");
  return tool;
}

export const update = mutation({
  args: { toolId: v.id("tools"), name: v.string(), category: v.string(), condition: v.string(), description: v.string() },
  handler: async (ctx, { toolId, ...fields }) => {
    const viewer = await requireUser(ctx);
    await loadOwnTool(ctx, toolId, viewer);
    await ctx.db.patch(toolId, validateTool(fields));
  },
});

export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const viewer = await requireUser(ctx);
    await loadOwnTool(ctx, toolId, viewer);
    await softDelete(ctx, toolId);
  },
});

export const adminRemove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    await requireAdmin(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removedAt !== undefined) throw new ConvexError("Tool not found");
    await softDelete(ctx, toolId);
  },
});

// Removing a listing cancels its open requests so nobody waits on a tool that's gone.
async function softDelete(ctx: MutationCtx, toolId: Id<"tools">) {
  await ctx.db.patch(toolId, { removedAt: Date.now() });
  const loans = await ctx.db.query("loans").withIndex("by_tool", (q) => q.eq("toolId", toolId)).collect();
  for (const l of loans) if (l.status === "pending") await ctx.db.patch(l._id, { status: "cancelled" });
}
