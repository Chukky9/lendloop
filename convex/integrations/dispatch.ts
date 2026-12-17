import { v } from "convex/values";
import { internalAction, internalQuery } from "../_generated/server";
import { internal } from "../_generated/api";
import { log } from "../lib/logger";

/** Load an outbox event (used by the dispatch action). */
export const loadEvent = internalQuery({
  args: { eventId: v.id("integrationEvents") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.eventId);
  },
});

/**
 * Scheduled dispatch of an outbound notification event.
 * Core phases: stub. It loads the event, logs that delivery is deferred and
 * leaves the event status unchanged (pending).
 */
export const dispatchEvent = internalAction({
  args: { eventId: v.id("integrationEvents") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const event = await ctx.runQuery(internal.integrations.dispatch.loadEvent, { eventId: args.eventId });
    if (event === null) {
      log.warn("integration.dispatch.missing", { eventId: args.eventId });
      return null;
    }
    // TODO(n8n)[D1]: Sign the payload with HMAC (convex/lib/hmac.ts) and POST it to
    //   `${N8N_WEBHOOK_BASE_URL}${N8N_REQUEST_EVENTS_PATH}` with headers defined in docs/PLAN.md §14.
    //   On non-2xx or network error, record a failed attempt and reschedule with backoff (see §13.5).
    log.info("integration.dispatch.deferred", {
      eventId: event._id,
      eventType: event.eventType,
      status: event.status,
    });
    return null;
  },
});
