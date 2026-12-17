import { describe, expect, it } from "vitest";
import { ConvexError } from "convex/values";
import { errorCode, errorMessage } from "../lib/errors";
import { categoryLabel, conditionLabel, LOAN_STATUS_LABELS, REQUEST_STATUS_LABELS } from "../lib/labels";
import { formatDateRange } from "../lib/format";
import { ERROR_CODES, LOAN_STATUSES, REQUEST_STATUSES, TOOL_CATEGORIES, TOOL_CONDITIONS } from "../shared/constants";

describe("lib/errors", () => {
  it("uses the server message for app errors", () => {
    const error = new ConvexError({ code: "CONFLICT", message: "Those dates overlap an existing loan." });
    expect(errorCode(error)).toBe("CONFLICT");
    expect(errorMessage(error)).toBe("Those dates overlap an existing loan.");
  });

  it("falls back to a friendly message per code", () => {
    for (const code of ERROR_CODES) {
      const message = errorMessage(new ConvexError({ code, message: "" }));
      expect(message.length).toBeGreaterThan(0);
    }
  });

  it("never leaks unknown error text", () => {
    expect(errorCode(new Error("db exploded at 0x1"))).toBeNull();
    expect(errorMessage(new Error("db exploded at 0x1"))).toBe("Something went wrong. Please try again.");
    expect(errorMessage(new ConvexError({ code: "NOPE", message: "x" }))).toBe("Something went wrong. Please try again.");
  });
});

describe("lib/labels", () => {
  it("labels every category and condition from constants", () => {
    for (const c of TOOL_CATEGORIES) expect(categoryLabel(c.value)).toBe(c.label);
    for (const c of TOOL_CONDITIONS) expect(conditionLabel(c.value)).toBe(c.label);
  });

  it("labels every request and loan status", () => {
    for (const s of REQUEST_STATUSES) expect(REQUEST_STATUS_LABELS[s]).toBeTruthy();
    for (const s of LOAN_STATUSES) expect(LOAN_STATUS_LABELS[s]).toBeTruthy();
  });
});

describe("lib/format", () => {
  it("formats single-day and multi-day ranges", () => {
    expect(formatDateRange("2026-12-17", "2026-12-17")).toBe("17 Dec 2026");
    expect(formatDateRange("2026-12-17", "2026-12-20")).toBe("17 Dec 2026 – 20 Dec 2026");
  });
});
