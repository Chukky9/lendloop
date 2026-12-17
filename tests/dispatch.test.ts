import { describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import {
  allEvents,
  dayOffset,
  identity,
  insertTool,
  insertUser,
  setup,
} from "./helpers";

describe("dispatch stub", () => {
  it("runs when a request is created, leaves the event pending and does not throw", async () => {
    vi.useFakeTimers();
    const t = setup();
    const lender = await insertUser(t, { subject: "lender" });
    await insertUser(t, { subject: "borrower" });
    const tool = await insertTool(t, lender);
    await t
      .withIdentity(identity({ subject: "borrower" }))
      .mutation(api.borrowRequests.create, { toolId: tool, startDate: dayOffset(1), endDate: dayOffset(2) });

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    vi.useRealTimers();

    const events = await allEvents(t);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ status: "pending", attempts: 0 });
  });

  it("tolerates a missing event", async () => {
    const t = setup();
    const lender = await insertUser(t, { subject: "lender" });
    await insertUser(t, { subject: "borrower" });
    const tool = await insertTool(t, lender);
    await t
      .withIdentity(identity({ subject: "borrower" }))
      .mutation(api.borrowRequests.create, { toolId: tool, startDate: dayOffset(1), endDate: dayOffset(2) });
    const [event] = await allEvents(t);
    await t.run((ctx) => ctx.db.delete(event._id));
    await expect(t.action(internal.integrations.dispatch.dispatchEvent, { eventId: event._id })).resolves.toBeNull();
  });
});
