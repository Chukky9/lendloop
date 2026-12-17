import { internal } from "../_generated/api";
import { AUTOMATION_KIND, AUTOMATION_KINDS, EVENT_RESULT_STATUSES, INTEGRATION } from "../../shared/constants";
import { idempotencyKeys } from "../lib/idempotency";
import { boundedString, httpErrors, jsonResponse, oneOf, parseJsonObject, signedEndpoint } from "../lib/signedHttp";

/**
 * POST /integrations/events/status (docs/PLAN.md §13.3).
 * With eventId: delivery status for an outbound event; key status:{eventId}:{status}.
 * Without eventId: an error_report from an n8n workflow run; key run:{encodeURIComponent(workflow)}:{encodeURIComponent(executionId)}.
 */
export const postEventStatus = signedEndpoint(INTEGRATION.paths.eventStatus, async (ctx, request) => {
  const body = parseJsonObject(request.rawBody);
  if (body === null) return httpErrors.invalidRequest("Body must be a JSON object.");
  const kind = oneOf(body.kind, AUTOMATION_KINDS);
  if (kind === null) return httpErrors.invalidRequest(`kind must be one of: ${AUTOMATION_KINDS.join(", ")}.`);
  const status = oneOf(body.status, EVENT_RESULT_STATUSES);
  if (status === null) return httpErrors.invalidRequest(`status must be one of: ${EVENT_RESULT_STATUSES.join(", ")}.`);
  if (body.detail !== undefined && typeof body.detail !== "string") {
    return httpErrors.invalidRequest("detail must be a string.");
  }
  const detail = typeof body.detail === "string" ? body.detail.trim().slice(0, INTEGRATION.maxFieldLength) : "";

  let eventId: string | undefined;
  let expectedKey: string;
  let fullDetail = detail;
  if (body.eventId !== undefined) {
    const id = boundedString(body.eventId, INTEGRATION.maxFieldLength);
    if (id === null) return httpErrors.invalidRequest("eventId must be a non-empty string.");
    eventId = id;
    expectedKey = idempotencyKeys.eventStatus(id, status);
  } else {
    if (kind !== AUTOMATION_KIND.error_report) {
      return httpErrors.invalidRequest(`eventId is required unless kind is ${AUTOMATION_KIND.error_report}.`);
    }
    const workflow = boundedString(body.workflow, INTEGRATION.maxFieldLength);
    const executionId = boundedString(body.executionId, INTEGRATION.maxFieldLength);
    if (workflow === null || executionId === null) {
      return httpErrors.invalidRequest("workflow and executionId are required for an error report.");
    }
    expectedKey = idempotencyKeys.run(workflow, executionId);
    fullDetail = `${workflow} #${executionId}${detail ? `: ${detail}` : ""}`.slice(0, INTEGRATION.maxFieldLength);
  }
  if (request.idempotencyKey !== expectedKey) {
    return httpErrors.invalidRequest("Idempotency key does not match the body (see docs/PLAN.md §9.8).");
  }

  const result = await ctx.runMutation(internal.integrations.events.recordStatus, {
    ...(eventId !== undefined ? { eventId } : {}),
    kind,
    status,
    idempotencyKey: request.idempotencyKey,
    ...(fullDetail ? { detail: fullDetail } : {}),
  });
  switch (result.outcome) {
    case "not_found":
      return httpErrors.notFound("Event not found.");
    case "duplicate":
      return jsonResponse(200, { duplicate: true });
    case "ignored":
      return jsonResponse(200, { ignored: true });
    case "recorded":
      return jsonResponse(200, { duplicate: false, automationLogId: result.automationLogId });
  }
});
