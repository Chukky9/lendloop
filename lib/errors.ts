import { ConvexError } from "convex/values";
import { ERROR_CODES, type ErrorCode } from "@/shared/constants";

/** Friendly fallback message per application error code. */
const FRIENDLY_MESSAGES: Record<ErrorCode, string> = {
  UNAUTHENTICATED: "Please sign in to continue.",
  FORBIDDEN: "You don't have permission to do that.",
  NOT_FOUND: "We couldn't find that. It may have been removed.",
  INVALID_STATE: "That action is no longer possible. Refresh and try again.",
  VALIDATION: "Please check the form and try again.",
  CONFLICT: "That conflicts with something that already exists.",
};

const GENERIC_MESSAGE = "Something went wrong. Please try again.";

function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && (ERROR_CODES as readonly string[]).includes(value);
}

/** The { code, message } payload of a ConvexError from our backend, if any. */
function appErrorData(error: unknown): { code: ErrorCode; message: unknown } | null {
  if (!(error instanceof ConvexError)) return null;
  const data: unknown = error.data;
  if (typeof data !== "object" || data === null) return null;
  const { code, message } = data as { code?: unknown; message?: unknown };
  return isErrorCode(code) ? { code, message } : null;
}

/** Error code carried by a ConvexError from our backend, if any. */
export function errorCode(error: unknown): ErrorCode | null {
  return appErrorData(error)?.code ?? null;
}

/**
 * Map an error thrown by a Convex call to a message safe to show the user.
 * Server messages are written for users; unknown errors get a generic message.
 */
export function errorMessage(error: unknown): string {
  const data = appErrorData(error);
  if (data === null) return GENERIC_MESSAGE;
  return typeof data.message === "string" && data.message.trim() !== "" ? data.message : FRIENDLY_MESSAGES[data.code];
}
