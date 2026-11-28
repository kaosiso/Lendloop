import { internalMutation } from "./_generated/server";
import { todayUtc } from "./lib/dates";

// Demo data for local testing: `npx convex run seed:demo`.
// Internal-only, so it can't be called from the browser.
export const demo = internalMutation({
  args: {},
  handler: async (ctx) => {
    const alice = await ctx.db.insert("users", {
      tokenIdentifier: "demo|alice",
      name: "Alice Owner",
      email: "alice@example.com",
      role: "user",
      trustedLender: true,
    });
    const bola = await ctx.db.insert("users", {
      tokenIdentifier: "demo|bola",
      name: "Bola Borrower",
      email: "bola@example.com",
      role: "user",
      trustedLender: false,
    });
    const drill = await ctx.db.insert("tools", {
      ownerId: alice,
      name: "Cordless drill",
      category: "power tools",
      condition: "good",
      description: "18V, two batteries.",
    });
    await ctx.db.insert("tools", {
      ownerId: alice,
      name: "Camping tent (4 person)",
      category: "camping",
      condition: "fair",
      description: "",
    });
    const day = 86_400_000;
    const overdueLoan = await ctx.db.insert("loans", {
      toolId: drill,
      ownerId: alice,
      borrowerId: bola,
      startDate: todayUtc(Date.now() - 6 * day),
      endDate: todayUtc(Date.now() - 2 * day),
      status: "approved",
    });
    return { alice, bola, drill, overdueLoan };
  },
});
