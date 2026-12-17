import { describe, expect, it } from "vitest";
import { api } from "../convex/_generated/api";
import {
  AVAILABILITY,
  LIMITS,
  ROLE,
  TOOL_CATEGORY,
  TOOL_CONDITION,
  TOOL_STATUS,
} from "../shared/constants";
import {
  allAuditLogs,
  allEvents,
  dayOffset,
  errorCode,
  identity,
  insertLoan,
  insertRequest,
  insertTool,
  insertUser,
  setup,
} from "./helpers";

const toolArgs = {
  name: "Ladder",
  category: TOOL_CATEGORY.ladders,
  condition: TOOL_CONDITION.good,
  description: "Tall ladder",
};

describe("tools.listPublicAvailable", () => {
  it("returns only id, name and category of available tools that are not on loan", async () => {
    const t = setup();
    const owner = await insertUser(t, { subject: "owner", email: "o@example.com" });
    const borrower = await insertUser(t, { subject: "borrower" });
    const free = await insertTool(t, owner, { name: "Free drill" });
    const lent = await insertTool(t, owner, { name: "Lent saw" });
    await insertTool(t, owner, { name: "Gone", status: TOOL_STATUS.removed });
    await insertLoan(t, { toolId: lent, borrowerId: borrower, lenderId: owner, startDate: dayOffset(-1), dueDate: dayOffset(2) });

    const list = await t.query(api.tools.listPublicAvailable, {});
    expect(list).toEqual([{ _id: free, name: "Free drill", category: TOOL_CATEGORY.power_tools }]);
    expect(Object.keys(list[0]).sort()).toEqual(["_id", "category", "name"]);
  });

  it("shows a tool again once its loan is returned", async () => {
    const t = setup();
    const owner = await insertUser(t, { subject: "owner" });
    const borrower = await insertUser(t, { subject: "borrower" });
    const tool = await insertTool(t, owner);
    await insertLoan(t, { toolId: tool, borrowerId: borrower, lenderId: owner, startDate: dayOffset(-3), dueDate: dayOffset(-1), returned: true });
    expect(await t.query(api.tools.listPublicAvailable, {})).toHaveLength(1);
  });
});

describe("tools.listPublicAvailable pagination", () => {
  it("keeps paging past on-loan tools until it has 100 available tools", async () => {
    const t = setup();
    const owner = await insertUser(t, { subject: "owner" });
    const borrower = await insertUser(t, { subject: "borrower" });
    // 60 older free tools, then 120 newer on-loan tools: a single 200-row read would miss most free ones.
    for (let i = 0; i < 60; i++) await insertTool(t, owner, { name: `Free ${i}` });
    for (let i = 0; i < 120; i++) {
      const lent = await insertTool(t, owner, { name: `Lent ${i}` });
      await insertLoan(t, { toolId: lent, borrowerId: borrower, lenderId: owner, startDate: dayOffset(0), dueDate: dayOffset(1) });
    }
    for (let i = 60; i < 150; i++) await insertTool(t, owner, { name: `Free ${i}` });
    const list = await t.query(api.tools.listPublicAvailable, {});
    expect(list).toHaveLength(100);
    expect(list.every((r) => r.name.startsWith("Free"))).toBe(true);
  });
});

describe("tools.listForMembers", () => {
  it("requires a signed-in user with a user row", async () => {
    const t = setup();
    expect(await errorCode(t.query(api.tools.listForMembers, {}))).toBe("UNAUTHENTICATED");
    expect(await errorCode(t.withIdentity(identity({ subject: "nouser" })).query(api.tools.listForMembers, {}))).toBe("UNAUTHENTICATED");
  });

  it("returns availability, owner display name and trusted flag, never email, and filters by category", async () => {
    const t = setup();
    const owner = await insertUser(t, { subject: "owner", name: "Ada", email: "ada@example.com", isTrustedLender: true });
    const viewer = await insertUser(t, { subject: "viewer" });
    const drill = await insertTool(t, owner, { category: TOOL_CATEGORY.power_tools });
    await insertTool(t, owner, { name: "Tent", category: TOOL_CATEGORY.camping });
    await insertLoan(t, { toolId: drill, borrowerId: viewer, lenderId: owner, startDate: dayOffset(0), dueDate: dayOffset(1) });

    const as = t.withIdentity(identity({ subject: "viewer" }));
    const all = await as.query(api.tools.listForMembers, {});
    expect(all).toHaveLength(2);
    const drillRow = all.find((r) => r._id === drill)!;
    expect(drillRow).toMatchObject({
      ownerName: "Ada",
      ownerIsTrusted: true,
      availability: AVAILABILITY.on_loan,
      isOwn: false,
    });
    for (const row of all) {
      expect(row).not.toHaveProperty("email");
      expect(JSON.stringify(row)).not.toContain("ada@example.com");
    }
    const camping = await as.query(api.tools.listForMembers, { category: TOOL_CATEGORY.camping });
    expect(camping.map((r) => r.name)).toEqual(["Tent"]);
    expect(camping[0].availability).toBe(AVAILABILITY.available);

    const own = await t.withIdentity(identity({ subject: "owner" })).query(api.tools.listForMembers, {});
    expect(own.every((r) => r.isOwn)).toBe(true);
  });
});

describe("tools.listMine and getForEdit", () => {
  it("lists own available and removed tools with loan info and pending counts", async () => {
    const t = setup();
    const owner = await insertUser(t, { subject: "owner" });
    const other = await insertUser(t, { subject: "other" });
    const mine = await insertTool(t, owner, { name: "Mine" });
    await insertTool(t, owner, { name: "Removed", status: TOOL_STATUS.removed });
    await insertTool(t, other, { name: "Theirs" });
    await insertLoan(t, { toolId: mine, borrowerId: other, lenderId: owner, startDate: dayOffset(0), dueDate: dayOffset(1) });
    await insertRequest(t, { toolId: mine, borrowerId: other, lenderId: owner, startDate: dayOffset(3), endDate: dayOffset(4) });

    const rows = await t.withIdentity(identity({ subject: "owner" })).query(api.tools.listMine, {});
    expect(rows.map((r) => r.name).sort()).toEqual(["Mine", "Removed"]);
    const mineRow = rows.find((r) => r.name === "Mine")!;
    expect(mineRow.availability).toBe(AVAILABILITY.on_loan);
    expect(mineRow.activeLoan?.dueDate).toBe(dayOffset(1));
    expect(mineRow.pendingRequestCount).toBe(1);
    expect(rows.find((r) => r.name === "Removed")!.availability).toBeNull();
  });

  it("trims the merged list to the page size", async () => {
    const t = setup();
    const owner = await insertUser(t, { subject: "owner" });
    for (let i = 0; i < 40; i++) await insertTool(t, owner);
    for (let i = 0; i < 40; i++) await insertTool(t, owner, { status: TOOL_STATUS.removed });
    const rows = await t.withIdentity(identity({ subject: "owner" })).query(api.tools.listMine, {});
    expect(rows).toHaveLength(LIMITS.listPageSize);
  });

  it("getForEdit is owner-only", async () => {
    const t = setup();
    const owner = await insertUser(t, { subject: "owner" });
    await insertUser(t, { subject: "other" });
    await insertUser(t, { subject: "adm", role: ROLE.admin });
    const tool = await insertTool(t, owner);
    const row = await t.withIdentity(identity({ subject: "owner" })).query(api.tools.getForEdit, { toolId: tool });
    expect(row._id).toBe(tool);
    expect(await errorCode(t.withIdentity(identity({ subject: "other" })).query(api.tools.getForEdit, { toolId: tool }))).toBe("FORBIDDEN");
    expect(await errorCode(t.withIdentity(identity({ subject: "adm" })).query(api.tools.getForEdit, { toolId: tool }))).toBe("FORBIDDEN");
  });
});

describe("tools.create", () => {
  it("requires auth", async () => {
    const t = setup();
    expect(await errorCode(t.mutation(api.tools.create, toolArgs))).toBe("UNAUTHENTICATED");
  });

  it("creates a listing owned by the caller and audits it", async () => {
    const t = setup();
    const me = await insertUser(t, { subject: "me" });
    const id = await t.withIdentity(identity({ subject: "me" })).mutation(api.tools.create, { ...toolArgs, name: "  Ladder  " });
    const tool = await t.run((ctx) => ctx.db.get(id));
    expect(tool).toMatchObject({ ownerId: me, name: "Ladder", status: TOOL_STATUS.available });
    const audits = await allAuditLogs(t);
    expect(audits.map((a) => a.action)).toEqual(["tool.created"]);
    expect(audits[0]).toMatchObject({ actorUserId: me, entityId: id });
  });

  it("validates name length", async () => {
    const t = setup();
    await insertUser(t, { subject: "me" });
    const as = t.withIdentity(identity({ subject: "me" }));
    expect(await errorCode(as.mutation(api.tools.create, { ...toolArgs, name: " x " }))).toBe("VALIDATION");
    expect(await errorCode(as.mutation(api.tools.create, { ...toolArgs, name: "a".repeat(81) }))).toBe("VALIDATION");
    expect(await errorCode(as.mutation(api.tools.create, { ...toolArgs, description: "a".repeat(501) }))).toBe("VALIDATION");
  });
});

describe("tools.update", () => {
  it("lets the owner update and audits before/after", async () => {
    const t = setup();
    const owner = await insertUser(t, { subject: "owner" });
    const tool = await insertTool(t, owner, { name: "Old" });
    await t.withIdentity(identity({ subject: "owner" })).mutation(api.tools.update, { toolId: tool, name: "New" });
    expect((await t.run((ctx) => ctx.db.get(tool)))?.name).toBe("New");
    const audits = await allAuditLogs(t);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: "tool.updated", actorUserId: owner });
    expect(audits[0].before).toMatchObject({ name: "Old" });
    expect(audits[0].after).toMatchObject({ name: "New" });
  });

  it("rejects non-owners, including admins", async () => {
    const t = setup();
    const owner = await insertUser(t, { subject: "owner" });
    await insertUser(t, { subject: "other" });
    await insertUser(t, { subject: "adm", role: ROLE.admin });
    const tool = await insertTool(t, owner, { name: "Old" });
    expect(await errorCode(t.withIdentity(identity({ subject: "other" })).mutation(api.tools.update, { toolId: tool, name: "New" }))).toBe("FORBIDDEN");
    expect(await errorCode(t.withIdentity(identity({ subject: "adm" })).mutation(api.tools.update, { toolId: tool, name: "New" }))).toBe("FORBIDDEN");
    expect((await t.run((ctx) => ctx.db.get(tool)))?.name).toBe("Old");
  });
});

describe("tools.remove and tools.adminRemove", () => {
  it("owner soft-deletes, auto-declines pending requests, audits and queues notifications", async () => {
    const t = setup();
    const owner = await insertUser(t, { subject: "owner" });
    const borrower = await insertUser(t, { subject: "borrower" });
    const tool = await insertTool(t, owner);
    const req = await insertRequest(t, { toolId: tool, borrowerId: borrower, lenderId: owner, startDate: dayOffset(1), endDate: dayOffset(2) });

    await t.withIdentity(identity({ subject: "owner" })).mutation(api.tools.remove, { toolId: tool });
    expect((await t.run((ctx) => ctx.db.get(tool)))?.status).toBe(TOOL_STATUS.removed);
    expect((await t.run((ctx) => ctx.db.get(req)))?.status).toBe("declined");
    const actions = (await allAuditLogs(t)).map((a) => a.action);
    expect(actions).toContain("tool.deleted");
    expect(actions).toContain("request.auto_declined");
    const events = await allEvents(t);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ recipientId: borrower, status: "pending" });
  });

  it("refuses removal while the tool has an active loan", async () => {
    const t = setup();
    const owner = await insertUser(t, { subject: "owner" });
    const borrower = await insertUser(t, { subject: "borrower" });
    const tool = await insertTool(t, owner);
    await insertLoan(t, { toolId: tool, borrowerId: borrower, lenderId: owner, startDate: dayOffset(0), dueDate: dayOffset(1) });
    expect(await errorCode(t.withIdentity(identity({ subject: "owner" })).mutation(api.tools.remove, { toolId: tool }))).toBe("CONFLICT");
  });

  it("owner remove rejects non-owners; admin remove works for admins only", async () => {
    const t = setup();
    const owner = await insertUser(t, { subject: "owner" });
    await insertUser(t, { subject: "other" });
    const admin = await insertUser(t, { subject: "adm", role: ROLE.admin });
    const tool = await insertTool(t, owner);
    const tool2 = await insertTool(t, owner);

    expect(await errorCode(t.withIdentity(identity({ subject: "other" })).mutation(api.tools.remove, { toolId: tool }))).toBe("FORBIDDEN");
    expect(await errorCode(t.withIdentity(identity({ subject: "other" })).mutation(api.tools.adminRemove, { toolId: tool }))).toBe("FORBIDDEN");
    expect(await errorCode(t.mutation(api.tools.adminRemove, { toolId: tool }))).toBe("UNAUTHENTICATED");

    await t.withIdentity(identity({ subject: "adm" })).mutation(api.tools.adminRemove, { toolId: tool2, reason: "spam" });
    const removed = await t.run((ctx) => ctx.db.get(tool2));
    expect(removed).toMatchObject({ status: TOOL_STATUS.removed, removedBy: admin });
    const audit = (await allAuditLogs(t)).find((a) => a.action === "tool.removed_by_admin");
    expect(audit).toMatchObject({ actorUserId: admin, actorRole: ROLE.admin, entityId: tool2 });
    expect(audit?.after).toMatchObject({ reason: "spam" });
  });
});

describe("admin views", () => {
  it("listTools and listLoans are admin-only and batch-load names", async () => {
    const t = setup();
    const owner = await insertUser(t, { subject: "owner", name: "Ada" });
    const borrower = await insertUser(t, { subject: "borrower", name: "Bola" });
    await insertUser(t, { subject: "adm", role: ROLE.admin });
    const tool = await insertTool(t, owner);
    await insertTool(t, owner, { status: TOOL_STATUS.removed });
    await insertLoan(t, { toolId: tool, borrowerId: borrower, lenderId: owner, startDate: dayOffset(-5), dueDate: dayOffset(-2) });

    const asAdmin = t.withIdentity(identity({ subject: "adm" }));
    const tools = await asAdmin.query(api.admin.listTools, {});
    expect(tools).toHaveLength(2);
    expect(tools[0].ownerName).toBe("Ada");
    const loans = await asAdmin.query(api.admin.listLoans, {});
    expect(loans).toHaveLength(1);
    expect(loans[0]).toMatchObject({ borrowerName: "Bola", lenderName: "Ada", isOverdue: true });

    const asUser = t.withIdentity(identity({ subject: "owner" }));
    expect(await errorCode(asUser.query(api.admin.listTools, {}))).toBe("FORBIDDEN");
    expect(await errorCode(asUser.query(api.admin.listLoans, {}))).toBe("FORBIDDEN");
    expect(await errorCode(asUser.query(api.admin.listAuditLogs, {}))).toBe("FORBIDDEN");
  });

  it("listAuditLogs returns latest rows and filters by entity", async () => {
    const t = setup();
    await insertUser(t, { subject: "adm", role: ROLE.admin });
    await insertUser(t, { subject: "me" });
    const id = await t.withIdentity(identity({ subject: "me" })).mutation(api.tools.create, toolArgs);
    const asAdmin = t.withIdentity(identity({ subject: "adm" }));
    const all = await asAdmin.query(api.admin.listAuditLogs, {});
    expect(all.map((r) => r.action)).toEqual(["tool.created"]);
    const byEntity = await asAdmin.query(api.admin.listAuditLogs, { entityType: "tool", entityId: id });
    expect(byEntity).toHaveLength(1);
    expect(await asAdmin.query(api.admin.listAuditLogs, { entityType: "loan" })).toHaveLength(0);
    expect(await errorCode(asAdmin.query(api.admin.listAuditLogs, { entityId: id }))).toBe("VALIDATION");
  });
});
