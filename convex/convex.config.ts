import { defineApp } from "convex/server";
import { v } from "convex/values";

// Deployment env vars, declared for typed access via `env` from ./_generated/server.
// All are optional so the app deploys before they are configured.
const app = defineApp({
  env: {
    CLERK_JWT_ISSUER_DOMAIN: v.optional(v.string()),
    ADMIN_BOOTSTRAP_CLERK_USER_ID: v.optional(v.string()),
    // Integration secrets and URLs. The inbound endpoints verify with
    // LENDLOOP_N8N_TO_CONVEX_SECRET; outbound delivery signs with
    // LENDLOOP_CONVEX_TO_N8N_SECRET and posts to N8N_WEBHOOK_BASE_URL + N8N_REQUEST_EVENTS_PATH.
    LENDLOOP_N8N_TO_CONVEX_SECRET: v.optional(v.string()),
    LENDLOOP_CONVEX_TO_N8N_SECRET: v.optional(v.string()),
    N8N_WEBHOOK_BASE_URL: v.optional(v.string()),
    N8N_REQUEST_EVENTS_PATH: v.optional(v.string()),
  },
});

export default app;
