import { describe, expect, it } from "vitest";
import { ConvexError } from "convex/values";
import { errorCode, errorMessage } from "../lib/errors";
import {
  automationActivityText,
  categoryLabel,
  conditionLabel,
  LOAN_STATUS_LABELS,
  REQUEST_STATUS_LABELS,
} from "../lib/labels";
import { formatDateRange } from "../lib/format";
import {
  AUTOMATION_KIND,
  AUTOMATION_KINDS,
  AUTOMATION_STATUS,
  AUTOMATION_STATUSES,
  ERROR_CODES,
  LOAN_STATUSES,
  REQUEST_STATUSES,
  TOOL_CATEGORIES,
  TOOL_CONDITIONS,
} from "../shared/constants";

describe("lib/errors", () => {
  it("maps strictly by code and never shows server message text", () => {
    const error = new ConvexError({ code: "CONFLICT", message: "Loan jd7abc overlaps request k17xyz." });
    expect(errorCode(error)).toBe("CONFLICT");
    expect(errorMessage(error)).not.toContain("jd7abc");
    expect(errorMessage(error)).toBe(errorMessage(new ConvexError({ code: "CONFLICT", message: "" })));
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

describe("automation activity text", () => {
  it("reads like the timeline copy in the plan", () => {
    expect(automationActivityText(AUTOMATION_KIND.overdue_reminder, AUTOMATION_STATUS.sent)).toBe("Reminder sent");
    expect(automationActivityText(AUTOMATION_KIND.request_notification, AUTOMATION_STATUS.sent)).toBe("Notification sent");
  });

  it("covers every kind and status", () => {
    for (const kind of AUTOMATION_KINDS) {
      for (const status of AUTOMATION_STATUSES) expect(automationActivityText(kind, status)).toMatch(/^\S.+\S$/);
    }
  });
});

describe("lib/format", () => {
  it("formats single-day and multi-day ranges", () => {
    expect(formatDateRange("2026-12-17", "2026-12-17")).toBe("17 Dec 2026");
    expect(formatDateRange("2026-12-17", "2026-12-20")).toBe("17 Dec 2026 – 20 Dec 2026");
  });
});
