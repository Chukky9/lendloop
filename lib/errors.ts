import { ConvexError } from "convex/values";
import { ERROR_CODES, type ErrorCode } from "@/shared/constants";

/** The only text users see for each application error code. */
const FRIENDLY_MESSAGES: Record<ErrorCode, string> = {
  UNAUTHENTICATED: "Please sign in to continue.",
  FORBIDDEN: "You don't have permission to do that.",
  NOT_FOUND: "We couldn't find that. It may have been removed.",
  INVALID_STATE: "That action is no longer possible. Refresh and try again.",
  VALIDATION: "Please check the form and try again.",
  CONFLICT: "That clashes with an existing request or loan. Try different dates or try again later.",
};

const GENERIC_MESSAGE = "Something went wrong. Please try again.";

function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && (ERROR_CODES as readonly string[]).includes(value);
}

/** Error code carried by a ConvexError from our backend, if any. */
export function errorCode(error: unknown): ErrorCode | null {
  if (!(error instanceof ConvexError)) return null;
  const data: unknown = error.data;
  if (typeof data !== "object" || data === null) return null;
  const code = (data as { code?: unknown }).code;
  return isErrorCode(code) ? code : null;
}

/**
 * Map an error thrown by a Convex call to a message safe to show the user.
 * Strictly by code (docs/PLAN.md §17): server message text is never shown.
 */
export function errorMessage(error: unknown): string {
  const code = errorCode(error);
  return code === null ? GENERIC_MESSAGE : FRIENDLY_MESSAGES[code];
}
