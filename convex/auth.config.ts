import type { AuthConfig } from "convex/server";
import { env } from "./_generated/server";

// Clerk must have the Convex integration activated; the token audience is "convex".
export default {
  providers: [
    {
      domain: env.CLERK_JWT_ISSUER_DOMAIN ?? "",
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
