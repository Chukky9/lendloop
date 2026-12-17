/**
 * Idempotency key formats (docs/PLAN.md §9.8). Every producer and checker of a
 * key builds it here, so the formats are defined once.
 */
export const idempotencyKeys = {
  /** Outbound notification event. */
  event: (eventId: string): string => `event:${eventId}`,
  /** Reminder write-back for one loan on one UTC day. */
  reminder: (loanId: string, reminderDate: string): string => `reminder:${loanId}:${reminderDate}`,
  /** Delivery status callback for an outbound event. */
  eventStatus: (eventId: string, status: string): string => `status:${eventId}:${status}`,
  /**
   * Failure report from an n8n workflow run. Parts are percent-encoded because keys
   * travel in an HTTP header (ASCII only) and workflow names may contain characters
   * such as the en dash in "LendLoop – Overdue reminders".
   */
  run: (workflow: string, executionId: string): string =>
    `run:${encodeURIComponent(workflow)}:${encodeURIComponent(executionId)}`,
} as const;
