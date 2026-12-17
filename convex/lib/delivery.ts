import {
  DISPATCH,
  INTEGRATION_EVENT_STATUS,
  type DispatchOutcome,
  type IntegrationEventStatus,
} from "../../shared/constants";

/**
 * Pure delivery policy for outbound events (docs/PLAN.md §13.5). No I/O here, so
 * the rules are unit-testable and the dispatch action stays thin.
 */

export const MAX_DISPATCH_ATTEMPTS = DISPATCH.retryDelaysMs.length;

/** Classify the HTTP status n8n answered with. */
export function classifyHttpStatus(status: number): Exclude<DispatchOutcome, "skipped"> {
  if (status >= 200 && status < 300) return "delivered";
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) return "failed";
  return "retry";
}

export interface AttemptDecision {
  /** Status to store on the outbox row. */
  status: IntegrationEventStatus;
  /** Delay before the next attempt, or null when this attempt ends delivery. */
  retryInMs: number | null;
}

/**
 * Decide what happens after attempt number `attempts` (1-based) with the given outcome.
 * A retryable outcome becomes a final failure once the attempts are used up.
 */
export function decideAfterAttempt(outcome: DispatchOutcome, attempts: number): AttemptDecision {
  switch (outcome) {
    case "delivered":
      return { status: INTEGRATION_EVENT_STATUS.delivered, retryInMs: null };
    case "skipped":
      return { status: INTEGRATION_EVENT_STATUS.skipped, retryInMs: null };
    case "failed":
      return { status: INTEGRATION_EVENT_STATUS.failed, retryInMs: null };
    case "retry": {
      const nextDelay = DISPATCH.retryDelaysMs[attempts];
      if (attempts >= MAX_DISPATCH_ATTEMPTS || nextDelay === undefined) {
        return { status: INTEGRATION_EVENT_STATUS.failed, retryInMs: null };
      }
      return { status: INTEGRATION_EVENT_STATUS.pending, retryInMs: nextDelay };
    }
  }
}

/** Join the n8n base URL and webhook path, tolerating stray slashes. */
export function webhookUrl(baseUrl: string, path: string): string {
  const base = baseUrl.trim().replace(/\/+$/, "");
  const suffix = path.trim().replace(/^\/+/, "");
  return `${base}/${suffix}`;
}

/** Path plus query of a URL, as signed in the canonical string. */
export function pathWithQuery(url: string): string {
  const parsed = new URL(url);
  return parsed.pathname + parsed.search;
}
