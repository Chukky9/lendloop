import { describe, expect, it } from "vitest";
import { api } from "../convex/_generated/api";
import { LIMITS, LOAN_STATUS, RECIPIENT_ROLE, ROLE } from "../shared/constants";
import {
  allAuditLogs,
  allEvents,
  dayOffset,
  errorCode,
  identity,
  insertLoan,
  insertUser,
  insertTool,
  setup,
} from "./helpers";

async function scene(dueOffset = 2) {
  const t = setup();
  const lender = await insertUser(t, { subject: "lender", name: "Ada" });
  const borrower = await insertUser(t, { subject: "borrower", name: "Bola" });
  await insertUser(t, { subject: "other" });
  await insertUser(t, { subject: "adm", role: ROLE.admin });
  const tool = await insertTool(t, lender);
  const loan = await insertLoan(t, { toolId: tool, borrowerId: borrower, lenderId: lender, startDate: dayOffset(-4), dueDate: dayOffset(dueOffset) });
  return { t, lender, borrower, tool, loan };
}

describe("loans.markReturned", () => {
  it.each(["lender", "borrower"])("can be done by the %s", async (who) => {
    const { t, lender, borrower, loan } = await scene();
    await t.withIdentity(identity({ subject: who })).mutation(api.loans.markReturned, { loanId: loan });
    const row = await t.run((ctx) => ctx.db.get(loan));
    expect(row?.status).toBe(LOAN_STATUS.returned);
    expect(row?.returnedBy).toBe(who === "lender" ? lender : borrower);
    expect((await allAuditLogs(t)).map((a) => a.action)).toContain("loan.returned");
    const events = await allEvents(t);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      eventType: "loan.returned",
      loanId: loan,
      recipientId: who === "lender" ? borrower : lender,
    });
  });

  it("is forbidden for others, including admins, and for signed-out callers", async () => {
    const { t, loan } = await scene();
    expect(await errorCode(t.withIdentity(identity({ subject: "other" })).mutation(api.loans.markReturned, { loanId: loan }))).toBe("FORBIDDEN");
    expect(await errorCode(t.withIdentity(identity({ subject: "adm" })).mutation(api.loans.markReturned, { loanId: loan }))).toBe("FORBIDDEN");
    expect(await errorCode(t.mutation(api.loans.markReturned, { loanId: loan }))).toBe("UNAUTHENTICATED");
    expect((await t.run((ctx) => ctx.db.get(loan)))?.status).toBe(LOAN_STATUS.active);
  });

  it("cannot return a loan twice", async () => {
    const { t, loan } = await scene();
    const as = t.withIdentity(identity({ subject: "lender" }));
    await as.mutation(api.loans.markReturned, { loanId: loan });
    expect(await errorCode(as.mutation(api.loans.markReturned, { loanId: loan }))).toBe("INVALID_STATE");
  });
});

describe("loans queries", () => {
  it("listMine returns loans as lender or borrower with derived overdue", async () => {
    const { t } = await scene(-2);
    const lenderRows = await t.withIdentity(identity({ subject: "lender" })).query(api.loans.listMine, {});
    expect(lenderRows).toHaveLength(1);
    expect(lenderRows[0]).toMatchObject({ isOverdue: true, borrowerName: "Bola", lenderName: "Ada", myRole: "lender" });
    const borrowerRows = await t.withIdentity(identity({ subject: "borrower" })).query(api.loans.listMine, {});
    expect(borrowerRows).toHaveLength(1);
    expect(borrowerRows[0].myRole).toBe("borrower");
    expect(await t.withIdentity(identity({ subject: "other" })).query(api.loans.listMine, {})).toHaveLength(0);
  });

  it("get is allowed for participants and admin, not others", async () => {
    const { t, loan } = await scene(2);
    for (const who of ["lender", "borrower", "adm"]) {
      const row = await t.withIdentity(identity({ subject: who })).query(api.loans.get, { loanId: loan });
      expect(row).toMatchObject({ _id: loan, isOverdue: false });
    }
    expect(await errorCode(t.withIdentity(identity({ subject: "other" })).query(api.loans.get, { loanId: loan }))).toBe("FORBIDDEN");
  });

  it("listMine narrows by role and status on the server, so borrower loans can't crowd out lender loans", async () => {
    const t = setup();
    const me = await insertUser(t, { subject: "me" });
    const other = await insertUser(t, { subject: "other" });
    const myTool = await insertTool(t, me);
    const theirTool = await insertTool(t, other);
    const lent = await insertLoan(t, { toolId: myTool, borrowerId: other, lenderId: me, startDate: dayOffset(0), dueDate: dayOffset(3) });
    for (let i = 0; i < LIMITS.listPageSize + 5; i++) {
      await insertLoan(t, { toolId: theirTool, borrowerId: me, lenderId: other, startDate: dayOffset(0), dueDate: dayOffset(1), returned: true });
    }
    const asMe = t.withIdentity(identity({ subject: "me" }));

    const all = await asMe.query(api.loans.listMine, {});
    expect(all).toHaveLength(LIMITS.listPageSize);
    expect(all.some((l) => l._id === lent)).toBe(false);

    const lending = await asMe.query(api.loans.listMine, { role: RECIPIENT_ROLE.lender, status: LOAN_STATUS.active });
    expect(lending.map((l) => l._id)).toEqual([lent]);
    expect(lending[0].myRole).toBe(RECIPIENT_ROLE.lender);

    expect(await asMe.query(api.loans.listMine, { role: RECIPIENT_ROLE.borrower, status: LOAN_STATUS.active })).toHaveLength(0);
    expect(await asMe.query(api.loans.listMine, { role: RECIPIENT_ROLE.borrower })).toHaveLength(LIMITS.listPageSize);
  });

  it("automation.listForLoan returns activity newest first for participants only", async () => {
    const { t, loan } = await scene(2);
    const requestId = (await t.run((ctx) => ctx.db.get(loan)))!.requestId;
    await t.run(async (ctx) => {
      await ctx.db.insert("automationLogs", { kind: "request_notification", status: "sent", requestId, idempotencyKey: "a", source: "n8n", createdAt: 1000 });
      await ctx.db.insert("automationLogs", { kind: "overdue_reminder", status: "sent", loanId: loan, requestId, idempotencyKey: "b", source: "n8n", createdAt: 2000 });
    });
    const rows = await t.withIdentity(identity({ subject: "borrower" })).query(api.automation.listForLoan, { loanId: loan });
    expect(rows.map((r) => r.kind)).toEqual(["overdue_reminder", "request_notification"]);
    expect(await errorCode(t.withIdentity(identity({ subject: "other" })).query(api.automation.listForLoan, { loanId: loan }))).toBe("FORBIDDEN");
  });
});
