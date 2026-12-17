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
export type AutomationSource = (typeof AUTOMATION_SOURCES)[number];

/** Named lookups derived from the arrays above, so code never repeats the literals. */
export const ROLE = { user: ROLES[0], admin: ROLES[1] } as const satisfies Record<Role, Role>;

export const TOOL_STATUS = {
  available: TOOL_STATUSES[0],
  removed: TOOL_STATUSES[1],
} as const satisfies Record<ToolStatus, ToolStatus>;

export const REQUEST_STATUS = {
  pending: REQUEST_STATUSES[0],
  approved: REQUEST_STATUSES[1],
  declined: REQUEST_STATUSES[2],
  cancelled: REQUEST_STATUSES[3],
} as const satisfies Record<RequestStatus, RequestStatus>;

export const LOAN_STATUS = {
  active: LOAN_STATUSES[0],
  returned: LOAN_STATUSES[1],
} as const satisfies Record<LoanStatus, LoanStatus>;

export const AUDIT_ACTOR = {
  user: AUDIT_ACTOR_TYPES[0],
  system: AUDIT_ACTOR_TYPES[1],
  integration: AUDIT_ACTOR_TYPES[2],
} as const satisfies Record<AuditActorType, AuditActorType>;

export const AUDIT_ENTITY = {
  user: AUDIT_ENTITY_TYPES[0],
  tool: AUDIT_ENTITY_TYPES[1],
  borrowRequest: AUDIT_ENTITY_TYPES[2],
  loan: AUDIT_ENTITY_TYPES[3],
  integrationEvent: AUDIT_ENTITY_TYPES[4],
  automationLog: AUDIT_ENTITY_TYPES[5],
} as const satisfies Record<AuditEntityType, AuditEntityType>;

export const TOOL_CATEGORY = Object.fromEntries(TOOL_CATEGORIES.map((c) => [c.value, c.value])) as {
  readonly [K in ToolCategory]: K;
};

export const TOOL_CONDITION = Object.fromEntries(TOOL_CONDITIONS.map((c) => [c.value, c.value])) as {
  readonly [K in ToolCondition]: K;
};

export const AUTOMATION_KIND = Object.fromEntries(AUTOMATION_KINDS.map((k) => [k, k])) as {
  readonly [K in AutomationKind]: K;
};

export const AUTOMATION_STATUS = Object.fromEntries(AUTOMATION_STATUSES.map((k) => [k, k])) as {
  readonly [K in AutomationStatus]: K;
};

export const AUTOMATION_SOURCE = Object.fromEntries(AUTOMATION_SOURCES.map((k) => [k, k])) as {
  readonly [K in AutomationSource]: K;
};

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
