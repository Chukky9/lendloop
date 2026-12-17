/**
 * Single source of truth for every dataset in LendLoop: roles, categories,
 * conditions, statuses, audit actions, error codes and limits.
 * Convex validators (convex/lib/validators.ts), TypeScript types and UI
 * lists/badges all derive from these arrays. Do not repeat these literals elsewhere.
 */

export const ROLES = ["user", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const TOOL_CATEGORIES = [
  { value: "power_tools", label: "Power tools" },
  { value: "hand_tools", label: "Hand tools" },
  { value: "garden", label: "Garden" },
  { value: "kitchen", label: "Kitchen" },
  { value: "camping", label: "Camping" },
  { value: "ladders", label: "Ladders" },
  { value: "other", label: "Other" },
] as const;
export type ToolCategory = (typeof TOOL_CATEGORIES)[number]["value"];
export const TOOL_CATEGORY_VALUES = TOOL_CATEGORIES.map((c) => c.value) as readonly ToolCategory[];

export const TOOL_CONDITIONS = [
  { value: "new", label: "New" },
  { value: "good", label: "Good" },
  { value: "fair", label: "Fair" },
  { value: "worn", label: "Worn" },
] as const;
export type ToolCondition = (typeof TOOL_CONDITIONS)[number]["value"];
export const TOOL_CONDITION_VALUES = TOOL_CONDITIONS.map((c) => c.value) as readonly ToolCondition[];

export const TOOL_STATUSES = ["available", "removed"] as const; // "lent" is derived
export type ToolStatus = (typeof TOOL_STATUSES)[number];

export const REQUEST_STATUSES = ["pending", "approved", "declined", "cancelled"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const LOAN_STATUSES = ["active", "returned"] as const; // "overdue" is derived
export type LoanStatus = (typeof LOAN_STATUSES)[number];

export const INTEGRATION_EVENT_TYPES = [
  "request.created",
  "request.approved",
  "request.declined",
  "request.cancelled",
  "loan.returned",
] as const;
export type IntegrationEventType = (typeof INTEGRATION_EVENT_TYPES)[number];

export const INTEGRATION_EVENT_STATUSES = ["pending", "delivered", "failed", "skipped"] as const;
export type IntegrationEventStatus = (typeof INTEGRATION_EVENT_STATUSES)[number];

export const AUTOMATION_KINDS = [
  "request_notification",
  "overdue_reminder",
  "overdue_run",
  "error_report",
] as const;
export type AutomationKind = (typeof AUTOMATION_KINDS)[number];

export const AUTOMATION_STATUSES = ["queued", "sent", "failed", "skipped"] as const;
export type AutomationStatus = (typeof AUTOMATION_STATUSES)[number];

export const AUDIT_ACTIONS = [
  "user.created",
  "user.profile_synced",
  "user.role_changed",
  "user.trusted_set",
  "tool.created",
  "tool.updated",
  "tool.deleted",
  "tool.removed_by_admin",
  "request.created",
  "request.approved",
  "request.declined",
  "request.cancelled",
  "request.auto_declined",
  "loan.created",
  "loan.returned",
  "integration.event_queued",
  "integration.event_status_changed",
  "reminder.recorded",
  "automation.failure_recorded",
  "seed.completed",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** Who performed an audited action. */
export const AUDIT_ACTOR_TYPES = ["user", "system", "integration"] as const;
export type AuditActorType = (typeof AUDIT_ACTOR_TYPES)[number];

/** Entities that can appear in the audit log. */
export const AUDIT_ENTITY_TYPES = [
  "user",
  "tool",
  "borrowRequest",
  "loan",
  "integrationEvent",
  "automationLog",
] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

/** Party being notified by an integration event. */
export const RECIPIENT_ROLES = ["borrower", "lender"] as const;
export type RecipientRole = (typeof RECIPIENT_ROLES)[number];

/** Origin of an automation log entry. */
export const AUTOMATION_SOURCES = ["convex", "n8n"] as const;

/**
 * Build a lookup whose keys are exactly the values of a constants array, so each
 * key is guaranteed to equal its value (ROLE.admin === "admin") no matter how the
 * array is ordered. Code uses these lookups instead of repeating the literals.
 */
export function lookupByValue<T extends string>(values: readonly T[]): { readonly [K in T]: K } {
  return Object.fromEntries(values.map((value) => [value, value])) as { readonly [K in T]: K };
}

/** Named lookups derived from the arrays above, so code never repeats the literals. */
export const ROLE = lookupByValue(ROLES);
export const TOOL_STATUS = lookupByValue(TOOL_STATUSES);
export const REQUEST_STATUS = lookupByValue(REQUEST_STATUSES);
export const LOAN_STATUS = lookupByValue(LOAN_STATUSES);
export const AUDIT_ACTOR = lookupByValue(AUDIT_ACTOR_TYPES);
export const AUDIT_ENTITY = lookupByValue(AUDIT_ENTITY_TYPES);
export const RECIPIENT_ROLE = lookupByValue(RECIPIENT_ROLES);
export const INTEGRATION_EVENT_TYPE = lookupByValue(INTEGRATION_EVENT_TYPES);
export const INTEGRATION_EVENT_STATUS = lookupByValue(INTEGRATION_EVENT_STATUSES);

export const TOOL_CATEGORY = lookupByValue(TOOL_CATEGORY_VALUES);
export const TOOL_CONDITION = lookupByValue(TOOL_CONDITION_VALUES);

export const AUTOMATION_KIND = lookupByValue(AUTOMATION_KINDS);
export const AUTOMATION_STATUS = lookupByValue(AUTOMATION_STATUSES);
export const AUTOMATION_SOURCE = lookupByValue(AUTOMATION_SOURCES);

/** Results n8n may report through the reminder write-back (docs/PLAN.md §13.2). */
export const REMINDER_RESULT_STATUSES = [AUTOMATION_STATUS.sent, AUTOMATION_STATUS.failed] as const;

/** Results n8n may report through the event status callback (docs/PLAN.md §13.3). */
export const EVENT_RESULT_STATUSES = [AUTOMATION_STATUS.sent, AUTOMATION_STATUS.failed, AUTOMATION_STATUS.skipped] as const;
export type EventResultStatus = (typeof EVENT_RESULT_STATUSES)[number];

/** Derived availability shown in the UI (not stored). */
export const AVAILABILITIES = ["available", "on_loan"] as const;
export type Availability = (typeof AVAILABILITIES)[number];
export const AVAILABILITY = lookupByValue(AVAILABILITIES);

export const ERROR_CODES = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "INVALID_STATE",
  "VALIDATION",
  "CONFLICT",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const LIMITS = {
  toolName: { min: 2, max: 80 },
  toolDescription: { max: 500 },
  requestMessage: { max: 300 },
  maxBorrowDays: 30,
  listPageSize: 50,
} as const;

export const APP = { name: "LendLoop", tagline: "Borrow what you need. Lend what you don't." } as const;

/** Fallback display name when the identity provider gives none. */
export const DEFAULT_USER_NAME = "Neighbor";

export const HMAC = {
  signatureHeader: "x-lendloop-signature",
  timestampHeader: "x-lendloop-timestamp",
  idempotencyHeader: "x-lendloop-idempotency-key",
  signaturePrefix: "v1=",
  toleranceSeconds: 300,
} as const;

/** Signed HTTP endpoints called by n8n (docs/PLAN.md §13). */
export const INTEGRATION = {
  paths: {
    overdueLoans: "/integrations/loans/overdue",
    reminders: "/integrations/reminders",
    eventStatus: "/integrations/events/status",
  },
  overdue: { defaultLimit: 100, maxLimit: 200, scanPageSize: 100, maxScanPages: 10 },
  /** Max length of free-text fields (detail, workflow, executionId) accepted from n8n. */
  maxFieldLength: 200,
} as const;

/** Outbound delivery of outbox events to n8n (docs/PLAN.md §13.5). */
export const DISPATCH = {
  /** Delay before each attempt, in ms. The length is the maximum number of attempts. */
  retryDelaysMs: [0, 30_000, 120_000, 600_000, 1_800_000],
  timeoutMs: 10_000,
  defaultRequestEventsPath: "/webhook/lendloop-request-events",
} as const;

/** Outcomes of one delivery attempt, as classified by the dispatcher. */
export const DISPATCH_OUTCOMES = ["delivered", "retry", "failed", "skipped"] as const;
export type DispatchOutcome = (typeof DISPATCH_OUTCOMES)[number];
