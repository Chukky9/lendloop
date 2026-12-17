import {
  AUTOMATION_KIND,
  AUTOMATION_STATUS,
  AVAILABILITY,
  LOAN_STATUS,
  REQUEST_STATUS,
  ROLE,
  TOOL_CATEGORIES,
  TOOL_CONDITIONS,
  TOOL_STATUS,
  type AutomationKind,
  type AutomationStatus,
  type Availability,
  type LoanStatus,
  type RequestStatus,
  type Role,
  type ToolCategory,
  type ToolCondition,
  type ToolStatus,
} from "@/shared/constants";

/** Display labels. Values come from shared/constants; this file only adds UI text. */

const CATEGORY_LABELS = Object.fromEntries(TOOL_CATEGORIES.map((c) => [c.value, c.label])) as Record<ToolCategory, string>;
const CONDITION_LABELS = Object.fromEntries(TOOL_CONDITIONS.map((c) => [c.value, c.label])) as Record<ToolCondition, string>;

export const categoryLabel = (value: ToolCategory): string => CATEGORY_LABELS[value];
export const conditionLabel = (value: ToolCondition): string => CONDITION_LABELS[value];

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  [REQUEST_STATUS.pending]: "Pending",
  [REQUEST_STATUS.approved]: "Approved",
  [REQUEST_STATUS.declined]: "Declined",
  [REQUEST_STATUS.cancelled]: "Cancelled",
};

export const LOAN_STATUS_LABELS: Record<LoanStatus, string> = {
  [LOAN_STATUS.active]: "Active",
  [LOAN_STATUS.returned]: "Returned",
};

export const AVAILABILITY_LABELS: Record<Availability, string> = {
  [AVAILABILITY.available]: "Available",
  [AVAILABILITY.on_loan]: "On loan",
};

export const TOOL_STATUS_LABELS: Record<ToolStatus, string> = {
  [TOOL_STATUS.available]: "Listed",
  [TOOL_STATUS.removed]: "Removed",
};

export const ROLE_LABELS: Record<Role, string> = {
  [ROLE.user]: "User",
  [ROLE.admin]: "Admin",
};

export const AUTOMATION_KIND_LABELS: Record<AutomationKind, string> = {
  [AUTOMATION_KIND.request_notification]: "Notification",
  [AUTOMATION_KIND.overdue_reminder]: "Reminder",
  [AUTOMATION_KIND.overdue_run]: "Overdue check",
  [AUTOMATION_KIND.error_report]: "Automation error",
};

export const AUTOMATION_STATUS_LABELS: Record<AutomationStatus, string> = {
  [AUTOMATION_STATUS.queued]: "queued",
  [AUTOMATION_STATUS.sent]: "sent",
  [AUTOMATION_STATUS.failed]: "failed",
  [AUTOMATION_STATUS.skipped]: "skipped",
};

/** "Reminder sent", "Notification failed", ... (the time is appended by the caller). */
export function automationActivityText(kind: AutomationKind, status: AutomationStatus): string {
  return `${AUTOMATION_KIND_LABELS[kind]} ${AUTOMATION_STATUS_LABELS[status]}`;
}
