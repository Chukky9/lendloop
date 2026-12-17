import { internal } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import {
  AUDIT_ACTOR,
  AUDIT_ENTITY,
  INTEGRATION_EVENT_STATUS,
  type IntegrationEventType,
  type RecipientRole,
} from "../../shared/constants";
import { recordAudit } from "./audit";
import { idempotencyKeys } from "./idempotency";

/**
 * Outbound notification seam (docs/PLAN.md §5.2).
 * Business mutations depend on this interface, never on n8n directly.
 */
export interface QueueEventInput {
  eventType: IntegrationEventType;
  requestId: Id<"borrowRequests">;
  loanId?: Id<"loans">;
  recipientId: Id<"users">;
  recipientRole: RecipientRole;
}

export interface AutomationDispatcher {
  /** Write an outbox row in the current transaction and arrange delivery. */
  queueEvent(ctx: MutationCtx, input: QueueEventInput): Promise<Id<"integrationEvents">>;
  /** Schedule delivery of an already-written outbox row. */
  scheduleDispatch(ctx: MutationCtx, eventId: Id<"integrationEvents">): Promise<void>;
}

/**
 * Core-phase dispatcher: persists the outbox row and schedules the dispatch stub.
 * Delivery itself is deferred.
 */
export const outboxDispatcher: AutomationDispatcher = {
  async queueEvent(ctx, input) {
    const now = Date.now();
    const eventId = await ctx.db.insert("integrationEvents", {
      eventType: input.eventType,
      requestId: input.requestId,
      ...(input.loanId ? { loanId: input.loanId } : {}),
      recipientId: input.recipientId,
      recipientRole: input.recipientRole,
      status: INTEGRATION_EVENT_STATUS.pending,
      attempts: 0,
      idempotencyKey: "",
      createdAt: now,
      updatedAt: now,
    });
    // Idempotency key is derived from the row id, so fill it right after insert.
    const idempotencyKey = idempotencyKeys.event(eventId);
    await ctx.db.patch(eventId, { idempotencyKey });
    await recordAudit(ctx, {
      actorType: AUDIT_ACTOR.system,
      action: "integration.event_queued",
      entityType: AUDIT_ENTITY.integrationEvent,
      entityId: eventId,
      before: null,
      after: {
        eventType: input.eventType,
        requestId: input.requestId,
        loanId: input.loanId ?? null,
        recipientId: input.recipientId,
        recipientRole: input.recipientRole,
        status: INTEGRATION_EVENT_STATUS.pending,
      },
      correlationId: idempotencyKey,
      at: now,
    });
    await this.scheduleDispatch(ctx, eventId);
    return eventId;
  },

  async scheduleDispatch(ctx, eventId) {
    // Committed atomically with the mutation that queued the event.
    await ctx.scheduler.runAfter(0, internal.integrations.dispatch.dispatchEvent, { eventId });
  },
};

/** Queue a notification event through the configured dispatcher. */
export async function queueEvent(ctx: MutationCtx, input: QueueEventInput): Promise<Id<"integrationEvents">> {
  return await outboxDispatcher.queueEvent(ctx, input);
}
