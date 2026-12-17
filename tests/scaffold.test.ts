import { describe, expect, it, vi } from "vitest";
import {
  AUDIT_ACTIONS,
  ROLES,
  TOOL_CATEGORIES,
  TOOL_CATEGORY_VALUES,
} from "../shared/constants";
import { auditActionValidator, categoryValidator, literalUnion, roleValidator } from "../convex/lib/validators";
import { appError, getAppErrorData } from "../convex/lib/errors";
import { log } from "../convex/lib/logger";

describe("shared constants and derived validators", () => {
  it("derives category validator members from TOOL_CATEGORIES", () => {
    expect(TOOL_CATEGORY_VALUES).toEqual(TOOL_CATEGORIES.map((c) => c.value));
    const members = (categoryValidator as unknown as { members: { value: string }[] }).members;
    expect(members.map((m) => m.value)).toEqual([...TOOL_CATEGORY_VALUES]);
  });

  it("derives role and audit action validators from constants", () => {
    const roles = (roleValidator as unknown as { members: { value: string }[] }).members;
    const actions = (auditActionValidator as unknown as { members: { value: string }[] }).members;
    expect(roles.map((m) => m.value)).toEqual([...ROLES]);
    expect(actions.map((m) => m.value)).toEqual([...AUDIT_ACTIONS]);
  });

  it("rejects an empty literal list", () => {
    expect(() => literalUnion([])).toThrow();
  });
});

describe("app errors", () => {
  it("round-trips code and message", () => {
    const err = appError("FORBIDDEN", "nope");
    expect(getAppErrorData(err)).toEqual({ code: "FORBIDDEN", message: "nope" });
    expect(getAppErrorData(new Error("x"))).toBeNull();
  });
});

describe("structured logger", () => {
  it("emits one JSON line with level, event, ts and fields", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    log.info("test.event", { count: 1 });
    expect(spy).toHaveBeenCalledTimes(1);
    const parsed = JSON.parse(spy.mock.calls[0][0] as string);
    expect(parsed).toMatchObject({ level: "info", event: "test.event", count: 1 });
    expect(typeof parsed.ts).toBe("string");
    spy.mockRestore();
  });
});
