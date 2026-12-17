import { describe, expect, it } from "vitest";
import { api } from "../convex/_generated/api";
import { LOAN_STATUS, REQUEST_STATUS, TOOL_STATUS } from "../shared/constants";
import {
  allAuditLogs,
  allEvents,
  allScheduled,
  dayOffset,
  errorCode,
  identity,
  insertLoan,
  insertRequest,
  insertTool,
  insertUser,
  setup,
} from "./helpers";

async function scene() {
  const t = setup();
  const lender = await insertUser(t, { subject: "lender", name: "Ada" });
  const borrower = await insertUser(t, { subject: "borrower", name: "Bola" });
  const other = await insertUser(t, { subject: "other", name: "Tunde" });
  const tool = await insertTool(t, lender);
  return { t, lender, borrower, other, tool };
}

describe("borrowRequests.create", () => {
  it("creates a pending request, audits it, writes an outbox row and schedules dispatch", async () => {
    const { t, lender, borrower, tool } = await scene();
    const id = await t
      .withIdentity(identity({ subject: "borrower" }))
      .mutation(api.borrowRequests.create, { toolId: tool, startDate: dayOffset(1), endDate: dayOffset(3), message: " please " });
    const req = await t.run((ctx) => ctx.db.get(id));
    expect(req).toMatchObject({ borrowerId: borrower, lenderId: lender, status: REQUEST_STATUS.pending, message: "please" });

    expect((await allAuditLogs(t)).map((a) => a.action)).toEqual(["request.created", "integration.event_queued"]);
    const events = await allEvents(t);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      eventType: "request.created",
      recipientId: lender,
      recipientRole: "lender",
      status: "pending",
      idempotencyKey: `event:${events[0]._id}`,
    });
    const scheduled = await allScheduled(t);
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0].name).toContain("dispatch");
  });

  it("requires auth", async () => {
    const { t, tool } = await scene();
    expect(await errorCode(t.mutation(api.borrowRequests.create, { toolId: tool, startDate: dayOffset(1), endDate: dayOffset(2) }))).toBe("UNAUTHENTICATED");
  });

  it("rejects requesting your own tool", async () => {
    const { t, tool } = await scene();
    expect(
      await errorCode(t.withIdentity(identity({ subject: "lender" })).mutation(api.borrowRequests.create, { toolId: tool, startDate: dayOffset(1), endDate: dayOffset(2) })),
    ).toBe("VALIDATION");
  });

  it("rejects a removed tool", async () => {
    const { t, lender } = await scene();
    const gone = await insertTool(t, lender, { status: TOOL_STATUS.removed });
    expect(
      await errorCode(t.withIdentity(identity({ subject: "borrower" })).mutation(api.borrowRequests.create, { toolId: gone, startDate: dayOffset(1), endDate: dayOffset(2) })),
    ).toBe("NOT_FOUND");
  });

  it("validates dates", async () => {
    const { t, tool } = await scene();
    const as = t.withIdentity(identity({ subject: "borrower" }));
    const create = (startDate: string, endDate: string) => as.mutation(api.borrowRequests.create, { toolId: tool, startDate, endDate });
    expect(await errorCode(create(dayOffset(-1), dayOffset(2)))).toBe("VALIDATION");
    expect(await errorCode(create(dayOffset(3), dayOffset(2)))).toBe("VALIDATION");
    expect(await errorCode(create(dayOffset(1), dayOffset(40)))).toBe("VALIDATION");
    expect(await errorCode(create("2026-02-30", "2026-03-01"))).toBe("VALIDATION");
    expect(await errorCode(create("tomorrow", dayOffset(2)))).toBe("VALIDATION");
    // 30 inclusive days is allowed
    await create(dayOffset(1), dayOffset(30));
  });

  it("allows only one pending request per borrower per tool", async () => {
    const { t, tool } = await scene();
    const as = t.withIdentity(identity({ subject: "borrower" }));
    await as.mutation(api.borrowRequests.create, { toolId: tool, startDate: dayOffset(1), endDate: dayOffset(2) });
    expect(await errorCode(as.mutation(api.borrowRequests.create, { toolId: tool, startDate: dayOffset(4), endDate: dayOffset(5) }))).toBe("CONFLICT");
  });
});

describe("borrowRequests.approve", () => {
  it("lender approves: creates loan, audits, notifies borrower", async () => {
    const { t, lender, borrower, tool } = await scene();
    const req = await insertRequest(t, { toolId: tool, borrowerId: borrower, lenderId: lender, startDate: dayOffset(1), endDate: dayOffset(3) });
    const loanId = await t.withIdentity(identity({ subject: "lender" })).mutation(api.borrowRequests.approve, { requestId: req });
    const loan = await t.run((ctx) => ctx.db.get(loanId));
    expect(loan).toMatchObject({ requestId: req, status: LOAN_STATUS.active, dueDate: dayOffset(3), toolName: "Cordless drill" });
    expect(await t.run((ctx) => ctx.db.get(req))).toMatchObject({ status: REQUEST_STATUS.approved, loanId, decidedBy: lender });
    const actions = (await allAuditLogs(t)).map((a) => a.action);
    expect(actions).toContain("request.approved");
    expect(actions).toContain("loan.created");
    const events = await allEvents(t);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ eventType: "request.approved", recipientId: borrower, recipientRole: "borrower", loanId });
    expect(await allScheduled(t)).toHaveLength(1);
  });

  it("rejects approval by borrower, other users and signed-out callers", async () => {
    const { t, lender, borrower, tool } = await scene();
    const req = await insertRequest(t, { toolId: tool, borrowerId: borrower, lenderId: lender, startDate: dayOffset(1), endDate: dayOffset(3) });
    expect(await errorCode(t.withIdentity(identity({ subject: "borrower" })).mutation(api.borrowRequests.approve, { requestId: req }))).toBe("FORBIDDEN");
    expect(await errorCode(t.withIdentity(identity({ subject: "other" })).mutation(api.borrowRequests.approve, { requestId: req }))).toBe("FORBIDDEN");
    expect(await errorCode(t.mutation(api.borrowRequests.approve, { requestId: req }))).toBe("UNAUTHENTICATED");
    expect((await t.run((ctx) => ctx.db.get(req)))?.status).toBe(REQUEST_STATUS.pending);
  });

  it("cannot approve a request that is not pending", async () => {
    const { t, lender, borrower, tool } = await scene();
    const req = await insertRequest(t, { toolId: tool, borrowerId: borrower, lenderId: lender, startDate: dayOffset(1), endDate: dayOffset(3), status: REQUEST_STATUS.cancelled });
    expect(await errorCode(t.withIdentity(identity({ subject: "lender" })).mutation(api.borrowRequests.approve, { requestId: req }))).toBe("INVALID_STATE");
  });

  it("refuses when the tool has an active loan", async () => {
    const { t, lender, borrower, other, tool } = await scene();
    await insertLoan(t, { toolId: tool, borrowerId: other, lenderId: lender, startDate: dayOffset(0), dueDate: dayOffset(2) });
    const req = await insertRequest(t, { toolId: tool, borrowerId: borrower, lenderId: lender, startDate: dayOffset(5), endDate: dayOffset(6) });
    expect(await errorCode(t.withIdentity(identity({ subject: "lender" })).mutation(api.borrowRequests.approve, { requestId: req }))).toBe("CONFLICT");
  });

  it("allows creating a request while the tool is on loan, but approval waits until the loan is returned", async () => {
    const { t, lender, other, tool } = await scene();
    const loan = await insertLoan(t, { toolId: tool, borrowerId: other, lenderId: lender, startDate: dayOffset(0), dueDate: dayOffset(2) });
    const req = await t
      .withIdentity(identity({ subject: "borrower" }))
      .mutation(api.borrowRequests.create, { toolId: tool, startDate: dayOffset(5), endDate: dayOffset(6) });
    expect((await t.run((ctx) => ctx.db.get(req)))?.status).toBe(REQUEST_STATUS.pending);

    const asLender = t.withIdentity(identity({ subject: "lender" }));
    expect(await errorCode(asLender.mutation(api.borrowRequests.approve, { requestId: req }))).toBe("CONFLICT");
    expect((await t.run((ctx) => ctx.db.get(req)))?.status).toBe(REQUEST_STATUS.pending);

    await asLender.mutation(api.loans.markReturned, { loanId: loan });
    const newLoan = await asLender.mutation(api.borrowRequests.approve, { requestId: req });
    expect((await t.run((ctx) => ctx.db.get(newLoan)))?.status).toBe(LOAN_STATUS.active);
  });

  it("auto-declines overlapping pending requests but keeps non-overlapping ones", async () => {
    const { t, lender, borrower, other, tool } = await scene();
    const target = await insertRequest(t, { toolId: tool, borrowerId: borrower, lenderId: lender, startDate: dayOffset(2), endDate: dayOffset(5) });
    const overlapping = await insertRequest(t, { toolId: tool, borrowerId: other, lenderId: lender, startDate: dayOffset(5), endDate: dayOffset(7) });
    const separate = await insertRequest(t, { toolId: tool, borrowerId: other, lenderId: lender, startDate: dayOffset(8), endDate: dayOffset(9) });

    await t.withIdentity(identity({ subject: "lender" })).mutation(api.borrowRequests.approve, { requestId: target });
    expect((await t.run((ctx) => ctx.db.get(overlapping)))?.status).toBe(REQUEST_STATUS.declined);
    expect((await t.run((ctx) => ctx.db.get(separate)))?.status).toBe(REQUEST_STATUS.pending);

    const audits = await allAuditLogs(t);
    const auto = audits.filter((a) => a.action === "request.auto_declined");
    expect(auto).toHaveLength(1);
    expect(auto[0].entityId).toBe(overlapping);
    const events = await allEvents(t);
    expect(events.map((e) => e.eventType).sort()).toEqual(["request.approved", "request.declined"]);
    expect(events.find((e) => e.eventType === "request.declined")?.recipientId).toBe(other);
  });
});

describe("borrowRequests.decline and cancel", () => {
  it("lender declines and notifies the borrower", async () => {
    const { t, lender, borrower, tool } = await scene();
    const req = await insertRequest(t, { toolId: tool, borrowerId: borrower, lenderId: lender, startDate: dayOffset(1), endDate: dayOffset(2) });
    expect(await errorCode(t.withIdentity(identity({ subject: "borrower" })).mutation(api.borrowRequests.decline, { requestId: req }))).toBe("FORBIDDEN");
    await t.withIdentity(identity({ subject: "lender" })).mutation(api.borrowRequests.decline, { requestId: req, reason: "busy" });
    expect((await t.run((ctx) => ctx.db.get(req)))?.status).toBe(REQUEST_STATUS.declined);
    expect((await allAuditLogs(t)).map((a) => a.action)).toContain("request.declined");
    expect((await allEvents(t))[0]).toMatchObject({ eventType: "request.declined", recipientId: borrower });
  });

  it("only the borrower can cancel, and only while pending", async () => {
    const { t, lender, borrower, tool } = await scene();
    const req = await insertRequest(t, { toolId: tool, borrowerId: borrower, lenderId: lender, startDate: dayOffset(1), endDate: dayOffset(2) });
    expect(await errorCode(t.withIdentity(identity({ subject: "lender" })).mutation(api.borrowRequests.cancel, { requestId: req }))).toBe("FORBIDDEN");
    expect(await errorCode(t.withIdentity(identity({ subject: "other" })).mutation(api.borrowRequests.cancel, { requestId: req }))).toBe("FORBIDDEN");
    await t.withIdentity(identity({ subject: "borrower" })).mutation(api.borrowRequests.cancel, { requestId: req });
    expect((await t.run((ctx) => ctx.db.get(req)))?.status).toBe(REQUEST_STATUS.cancelled);
    expect((await allEvents(t))[0]).toMatchObject({ eventType: "request.cancelled", recipientId: lender, recipientRole: "lender" });
    expect(await errorCode(t.withIdentity(identity({ subject: "borrower" })).mutation(api.borrowRequests.cancel, { requestId: req }))).toBe("INVALID_STATE");
  });
});

describe("borrowRequests lists", () => {
  it("listMine shows my requests with tool, lender and loan info", async () => {
    const { t, lender, borrower, tool } = await scene();
    const req = await insertRequest(t, { toolId: tool, borrowerId: borrower, lenderId: lender, startDate: dayOffset(1), endDate: dayOffset(2) });
    await t.withIdentity(identity({ subject: "lender" })).mutation(api.borrowRequests.approve, { requestId: req });
    const rows = await t.withIdentity(identity({ subject: "borrower" })).query(api.borrowRequests.listMine, {});
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ toolName: "Cordless drill", lenderName: "Ada", status: REQUEST_STATUS.approved });
    expect(rows[0].loan).toMatchObject({ status: LOAN_STATUS.active, dueDate: dayOffset(2) });
    expect(await t.withIdentity(identity({ subject: "other" })).query(api.borrowRequests.listMine, {})).toHaveLength(0);
  });

  it("listIncoming shows requests on my tools with borrower display info only, filterable by status", async () => {
    const { t, lender, borrower, other, tool } = await scene();
    await insertRequest(t, { toolId: tool, borrowerId: borrower, lenderId: lender, startDate: dayOffset(1), endDate: dayOffset(2) });
    await insertRequest(t, { toolId: tool, borrowerId: other, lenderId: lender, startDate: dayOffset(1), endDate: dayOffset(2), status: REQUEST_STATUS.declined });
    const as = t.withIdentity(identity({ subject: "lender" }));
    const all = await as.query(api.borrowRequests.listIncoming, {});
    expect(all).toHaveLength(2);
    expect(all.find((r) => r.borrowerName === "Bola")).toMatchObject({ borrowerIsTrusted: false, toolName: "Cordless drill" });
    for (const r of all) expect(r).not.toHaveProperty("email");
    const declined = await as.query(api.borrowRequests.listIncoming, { status: REQUEST_STATUS.declined });
    expect(declined.map((r) => r.borrowerName)).toEqual(["Tunde"]);
    expect(await t.withIdentity(identity({ subject: "borrower" })).query(api.borrowRequests.listIncoming, {})).toHaveLength(0);
  });
});
