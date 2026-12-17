import { internal } from "../_generated/api";
import { INTEGRATION, REMINDER_RESULT_STATUSES } from "../../shared/constants";
import { isValidDateString } from "../lib/dates";
import { idempotencyKeys } from "../lib/idempotency";
import { boundedString, httpErrors, jsonResponse, oneOf, parseJsonObject, signedEndpoint } from "../lib/signedHttp";

/** POST /integrations/reminders (docs/PLAN.md §13.2). Idempotent on its key. */
export const postReminder = signedEndpoint(INTEGRATION.paths.reminders, async (ctx, request) => {
  const body = parseJsonObject(request.rawBody);
  if (body === null) return httpErrors.invalidRequest("Body must be a JSON object.");
  const loanId = boundedString(body.loanId, INTEGRATION.maxFieldLength);
  if (loanId === null) return httpErrors.invalidRequest("loanId is required.");
  const reminderDate = typeof body.reminderDate === "string" ? body.reminderDate : "";
  if (!isValidDateString(reminderDate)) return httpErrors.invalidRequest("reminderDate must be a YYYY-MM-DD date.");
  const status = oneOf(body.status, REMINDER_RESULT_STATUSES);
  if (status === null) return httpErrors.invalidRequest(`status must be one of: ${REMINDER_RESULT_STATUSES.join(", ")}.`);
  if (request.idempotencyKey !== idempotencyKeys.reminder(loanId, reminderDate)) {
    return httpErrors.invalidRequest("Idempotency key must be reminder:{loanId}:{reminderDate}.");
  }

  const result = await ctx.runMutation(internal.integrations.reminders.record, {
    loanId,
    reminderDate,
    status,
    idempotencyKey: request.idempotencyKey,
  });
  switch (result.outcome) {
    case "not_found":
      return httpErrors.notFound("Loan not found.");
    case "duplicate":
      return jsonResponse(200, { duplicate: true });
    case "recorded":
      return jsonResponse(200, {
        duplicate: false,
        automationLogId: result.automationLogId,
        ...(result.skipped ? { skipped: true } : {}),
      });
  }
});
