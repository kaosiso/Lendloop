// Convex validates Clerk-issued JWTs. CLERK_JWT_ISSUER_DOMAIN is set in the Convex dashboard
// (or `npx convex env set`), never in code.
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN!,
      applicationID: "convex",
    },
  ],
};
