import { LIMITS } from "../../shared/constants";
import { appError } from "./errors";

/** Trim and length-check a required string field. */
export function cleanRequiredString(
  value: string,
  field: string,
  bounds: { min?: number; max: number },
): string {
  const trimmed = value.trim();
  const min = bounds.min ?? 1;
  if (trimmed.length < min) {
    throw appError("VALIDATION", `${field} must be at least ${min} characters.`);
  }
  if (trimmed.length > bounds.max) {
    throw appError("VALIDATION", `${field} must be at most ${bounds.max} characters.`);
  }
  return trimmed;
}

/** Trim an optional string; empty becomes undefined. */
export function cleanOptionalString(value: string | undefined, field: string, max: number): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;
  if (trimmed.length > max) {
    throw appError("VALIDATION", `${field} must be at most ${max} characters.`);
  }
  return trimmed;
}

export function cleanToolName(name: string): string {
  return cleanRequiredString(name, "Name", LIMITS.toolName);
}

export function cleanToolDescription(description: string): string {
  const trimmed = description.trim();
  if (trimmed.length > LIMITS.toolDescription.max) {
    throw appError("VALIDATION", `Description must be at most ${LIMITS.toolDescription.max} characters.`);
  }
  return trimmed;
}
