import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { getViewer, isAdminEmail, requireAdmin } from "./lib/auth";

// Called by the client right after sign-in. Creates or refreshes the user's row from the
// verified Clerk identity; the client never supplies its own role or email.
export const store = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Sign in required");
    const name = identity.name ?? identity.nickname ?? identity.email ?? "Neighbor";
    const email = identity.email;
    const shouldBeAdmin = isAdminEmail(email);

    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
      .unique();
    if (existing) {
      const patch: Record<string, unknown> = {};
      if (existing.name !== name) patch.name = name;
      if (existing.email !== email) patch.email = email;
      // Role follows ADMIN_EMAILS, so removing an email there demotes on next sign-in.
      const role = shouldBeAdmin ? "admin" : "user";
      if (existing.role !== role) patch.role = role;
      if (Object.keys(patch).length) await ctx.db.patch(existing._id, patch);
      return existing._id;
    }
    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      name,
      email,
      role: shouldBeAdmin ? "admin" : "user",
      trustedLender: false,
    });
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return null;
    return { _id: viewer._id, name: viewer.name, role: viewer.role, trustedLender: viewer.trustedLender };
  },
});

export const listForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").collect();
    return users.map((u) => ({
      _id: u._id,
      name: u.name,
      email: u.email,
      role: u.role,
      trustedLender: u.trustedLender,
    }));
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    const user = await ctx.db.get(userId);
    if (!user) throw new ConvexError("User not found");
    await ctx.db.patch(userId, { trustedLender: trusted });
  },
});
