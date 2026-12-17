import { v, type Validator } from "convex/values";
import {
  AUDIT_ACTIONS,
  AUDIT_ACTOR_TYPES,
  AUDIT_ENTITY_TYPES,
  AUTOMATION_KINDS,
  AUTOMATION_SOURCES,
  AUTOMATION_STATUSES,
  EVENT_RESULT_STATUSES,
  INTEGRATION_EVENT_STATUSES,
  INTEGRATION_EVENT_TYPES,
  LOAN_STATUSES,
  RECIPIENT_ROLES,
  REMINDER_RESULT_STATUSES,
  REQUEST_STATUSES,
  ROLES,
  TOOL_CATEGORY_VALUES,
  TOOL_CONDITION_VALUES,
  TOOL_STATUSES,
} from "../../shared/constants";

/**
 * Build a union of string literals from a shared constants array, so validators
 * are derived from the single source of truth instead of being hand-copied.
 */
export function literalUnion<T extends string>(values: readonly T[]): Validator<T, "required", never> {
  if (values.length === 0) {
    throw new Error("literalUnion requires at least one value");
  }
  const literals = values.map((value) => v.literal(value));
  return v.union(...(literals as [(typeof literals)[number], ...(typeof literals)[number][]])) as unknown as Validator<
    T,
    "required",
    never
  >;
}

export const roleValidator = literalUnion(ROLES);
export const categoryValidator = literalUnion(TOOL_CATEGORY_VALUES);
export const conditionValidator = literalUnion(TOOL_CONDITION_VALUES);
export const toolStatusValidator = literalUnion(TOOL_STATUSES);
export const requestStatusValidator = literalUnion(REQUEST_STATUSES);
export const loanStatusValidator = literalUnion(LOAN_STATUSES);
export const integrationEventTypeValidator = literalUnion(INTEGRATION_EVENT_TYPES);
export const integrationEventStatusValidator = literalUnion(INTEGRATION_EVENT_STATUSES);
export const automationKindValidator = literalUnion(AUTOMATION_KINDS);
export const automationStatusValidator = literalUnion(AUTOMATION_STATUSES);
export const automationSourceValidator = literalUnion(AUTOMATION_SOURCES);
export const recipientRoleValidator = literalUnion(RECIPIENT_ROLES);
export const auditActionValidator = literalUnion(AUDIT_ACTIONS);
export const auditActorTypeValidator = literalUnion(AUDIT_ACTOR_TYPES);
export const auditEntityTypeValidator = literalUnion(AUDIT_ENTITY_TYPES);
export const reminderResultStatusValidator = literalUnion(REMINDER_RESULT_STATUSES);
export const eventResultStatusValidator = literalUnion(EVENT_RESULT_STATUSES);
