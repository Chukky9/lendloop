import { describe, expect, it } from "vitest";
import * as C from "../shared/constants";

const lookups: [string, Record<string, string>, readonly string[]][] = [
  ["ROLE", C.ROLE, C.ROLES],
  ["TOOL_STATUS", C.TOOL_STATUS, C.TOOL_STATUSES],
  ["REQUEST_STATUS", C.REQUEST_STATUS, C.REQUEST_STATUSES],
  ["LOAN_STATUS", C.LOAN_STATUS, C.LOAN_STATUSES],
  ["AUDIT_ACTOR", C.AUDIT_ACTOR, C.AUDIT_ACTOR_TYPES],
  ["AUDIT_ENTITY", C.AUDIT_ENTITY, C.AUDIT_ENTITY_TYPES],
  ["RECIPIENT_ROLE", C.RECIPIENT_ROLE, C.RECIPIENT_ROLES],
  ["INTEGRATION_EVENT_TYPE", C.INTEGRATION_EVENT_TYPE, C.INTEGRATION_EVENT_TYPES],
  ["INTEGRATION_EVENT_STATUS", C.INTEGRATION_EVENT_STATUS, C.INTEGRATION_EVENT_STATUSES],
  ["TOOL_CATEGORY", C.TOOL_CATEGORY, C.TOOL_CATEGORY_VALUES],
  ["TOOL_CONDITION", C.TOOL_CONDITION, C.TOOL_CONDITION_VALUES],
  ["AUTOMATION_KIND", C.AUTOMATION_KIND, C.AUTOMATION_KINDS],
  ["AUTOMATION_STATUS", C.AUTOMATION_STATUS, C.AUTOMATION_STATUSES],
  ["AUTOMATION_SOURCE", C.AUTOMATION_SOURCE, C.AUTOMATION_SOURCES],
  ["AVAILABILITY", C.AVAILABILITY, C.AVAILABILITIES],
];

describe("named constant lookups", () => {
  it.each(lookups)("%s: every key equals its value and covers the source array", (_name, lookup, source) => {
    for (const [key, value] of Object.entries(lookup)) expect(key).toBe(value);
    expect(Object.keys(lookup).sort()).toEqual([...source].sort());
  });

  it("does not depend on array order", () => {
    const reversed = C.lookupByValue([...C.ROLES].reverse());
    expect(reversed.admin).toBe("admin");
    expect(reversed.user).toBe("user");
    expect(C.ROLE.admin).toBe("admin");
  });
});
