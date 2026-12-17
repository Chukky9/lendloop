import { ConvexError, type Value } from "convex/values";
import { ERROR_CODES, type ErrorCode } from "../../shared/constants";

/** Payload carried by every application ConvexError. */
export type AppErrorData = {
  code: ErrorCode;
  message: string;
  [key: string]: Value | undefined;
};

/** Build a typed application error. Throw the result with `throw appError(...)`. */
export function appError(code: ErrorCode, message: string): ConvexError<AppErrorData> {
  return new ConvexError<AppErrorData>({ code, message });
}

function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && (ERROR_CODES as readonly string[]).includes(value);
}

/** Extract the application error payload from an unknown thrown value, if present. */
export function getAppErrorData(error: unknown): AppErrorData | null {
  if (!(error instanceof ConvexError)) return null;
  const data: unknown = error.data;
  if (typeof data !== "object" || data === null) return null;
  const { code, message } = data as { code?: unknown; message?: unknown };
  if (!isErrorCode(code)) return null;
  return { code, message: typeof message === "string" ? message : "" };
}
