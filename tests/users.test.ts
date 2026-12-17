import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { ConvexError } from "convex/values";
import { ROLE } from "../shared/constants";
import { allAuditLogs, getUser, identity, insertUser, setup } from "./helpers";

async function errorCode(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
    return undefined;
  } catch (e) {
    if (e instanceof ConvexError) return (e.data as { code: string }).code;
    throw e;
  }
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("users.ensureCurrent", () => {
  it("requires an identity", async () => {
    const t = setup();
    expect(await errorCode(t.mutation(api.users.ensureCurrent, {}))).toBe("UNAUTHENTICATED");
  });

  it("creates a user with role user and audits user.created", async () => {
    const t = setup();
    const id = await t.withIdentity(identity({ subject: "user_a", name: "Ada" })).mutation(api.users.ensureCurrent, {});
    const user = await getUser(t, id);
    expect(user).toMatchObject({ clerkUserId: "user_a", name: "Ada", role: ROLE.user, isTrustedLender: false });
    const audits = await allAuditLogs(t);
    expect(audits.map((a) => a.action)).toEqual(["user.created"]);
    expect(audits[0]).toMatchObject({ actorType: "user", actorUserId: id, entityType: "user", entityId: id });
  });

  it("is idempotent and does not audit when nothing changed", async () => {
    const t = setup();
    const as = t.withIdentity(identity({ subject: "user_a", name: "Ada" }));
    const first = await as.mutation(api.users.ensureCurrent, {});
    const second = await as.mutation(api.users.ensureCurrent, {});
    expect(second).toBe(first);
    expect(await allAuditLogs(t)).toHaveLength(1);
  });

  it("syncs a changed profile and audits user.profile_synced", async () => {
    const t = setup();
    const id = await t.withIdentity(identity({ subject: "user_a", name: "Ada" })).mutation(api.users.ensureCurrent, {});
    await t.withIdentity(identity({ subject: "user_a", name: "Ada B." })).mutation(api.users.ensureCurrent, {});
    expect((await getUser(t, id))?.name).toBe("Ada B.");
    const audits = await allAuditLogs(t);
    expect(audits.map((a) => a.action)).toEqual(["user.created", "user.profile_synced"]);
    expect(audits[1].before).toMatchObject({ name: "Ada" });
    expect(audits[1].after).toMatchObject({ name: "Ada B." });
  });

  it("falls back to the default display name", async () => {
    const t = setup();
    const id = await t.withIdentity(identity({ subject: "user_a" })).mutation(api.users.ensureCurrent, {});
    expect((await getUser(t, id))?.name).toBe("Neighbor");
  });

  it("cannot set role through args", async () => {
    const t = setup();
    const as = t.withIdentity(identity({ subject: "user_a" }));
    await expect(
      as.mutation(api.users.ensureCurrent, { role: ROLE.admin } as unknown as Record<string, never>),
    ).rejects.toThrow();
  });

  it("promotes the bootstrap admin and audits user.role_changed as system", async () => {
    vi.stubEnv("ADMIN_BOOTSTRAP_CLERK_USER_ID", "user_boss");
    const t = setup();
    const id = await t.withIdentity(identity({ subject: "user_boss" })).mutation(api.users.ensureCurrent, {});
    expect((await getUser(t, id))?.role).toBe(ROLE.admin);
    const audits = await allAuditLogs(t);
    expect(audits.map((a) => a.action)).toEqual(["user.created", "user.role_changed"]);
    expect(audits[1]).toMatchObject({ actorType: "system" });

    // Calling again does not re-audit.
    await t.withIdentity(identity({ subject: "user_boss" })).mutation(api.users.ensureCurrent, {});
    expect(await allAuditLogs(t)).toHaveLength(2);
  });

  it("does not promote other users", async () => {
    vi.stubEnv("ADMIN_BOOTSTRAP_CLERK_USER_ID", "user_boss");
    const t = setup();
    const id = await t.withIdentity(identity({ subject: "user_other" })).mutation(api.users.ensureCurrent, {});
    expect((await getUser(t, id))?.role).toBe(ROLE.user);
  });
});

describe("users.me", () => {
  it("returns null when signed out or not synced", async () => {
    const t = setup();
    expect(await t.query(api.users.me, {})).toBeNull();
    expect(await t.withIdentity(identity({ subject: "ghost" })).query(api.users.me, {})).toBeNull();
  });

  it("returns only the caller's public profile fields", async () => {
    const t = setup();
    const as = t.withIdentity(identity({ subject: "user_a", name: "Ada", email: "ada@example.com" }));
    await as.mutation(api.users.ensureCurrent, {});
    const me = await as.query(api.users.me, {});
    expect(me).toMatchObject({ name: "Ada", role: ROLE.user, isTrustedLender: false });
    expect(Object.keys(me ?? {}).sort()).toEqual(["_id", "isTrustedLender", "name", "role"]);
  });
});

describe("users.adminSetTrustedLender", () => {
  it("lets an admin toggle the flag and audits it", async () => {
    const t = setup();
    const adminId = await insertUser(t, { subject: "adm", role: ROLE.admin });
    const targetId = await insertUser(t, { subject: "usr" });
    await t.withIdentity(identity({ subject: "adm" })).mutation(api.users.adminSetTrustedLender, { userId: targetId, trusted: true });
    expect((await getUser(t, targetId))?.isTrustedLender).toBe(true);
    const audits = await allAuditLogs(t);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: "user.trusted_set", actorUserId: adminId, actorRole: ROLE.admin, entityId: targetId });
    expect(audits[0].before).toMatchObject({ isTrustedLender: false });
    expect(audits[0].after).toMatchObject({ isTrustedLender: true });
  });

  it("rejects non-admins and signed-out callers", async () => {
    const t = setup();
    await insertUser(t, { subject: "usr" });
    const targetId = await insertUser(t, { subject: "other" });
    expect(
      await errorCode(t.withIdentity(identity({ subject: "usr" })).mutation(api.users.adminSetTrustedLender, { userId: targetId, trusted: true })),
    ).toBe("FORBIDDEN");
    expect(await errorCode(t.mutation(api.users.adminSetTrustedLender, { userId: targetId, trusted: true }))).toBe("UNAUTHENTICATED");
    expect((await getUser(t, targetId))?.isTrustedLender).toBe(false);
    expect(await allAuditLogs(t)).toHaveLength(0);
  });

  it("returns NOT_FOUND for an unknown user", async () => {
    const t = setup();
    await insertUser(t, { subject: "adm", role: ROLE.admin });
    const gone = await insertUser(t, { subject: "gone" });
    await t.run(async (ctx) => ctx.db.delete(gone));
    expect(
      await errorCode(t.withIdentity(identity({ subject: "adm" })).mutation(api.users.adminSetTrustedLender, { userId: gone, trusted: true })),
    ).toBe("NOT_FOUND");
  });
});

describe("admin.listUsers", () => {
  it("lists users for admins without emails", async () => {
    const t = setup();
    await insertUser(t, { subject: "adm", role: ROLE.admin });
    await insertUser(t, { subject: "usr", email: "u@example.com" });
    const list = await t.withIdentity(identity({ subject: "adm" })).query(api.admin.listUsers, {});
    expect(list).toHaveLength(2);
    expect(list.map((u) => u.role).sort()).toEqual([ROLE.admin, ROLE.user].sort());
    for (const u of list) expect(u).not.toHaveProperty("email");
  });

  it("rejects non-admins", async () => {
    const t = setup();
    await insertUser(t, { subject: "usr" });
    expect(await errorCode(t.withIdentity(identity({ subject: "usr" })).query(api.admin.listUsers, {}))).toBe("FORBIDDEN");
    expect(await errorCode(t.query(api.admin.listUsers, {}))).toBe("UNAUTHENTICATED");
  });
});

describe("seed", () => {
  it("seeds demo data once and is idempotent", async () => {
    const t = setup();
    expect(await t.mutation(internal.seed.run, {})).toEqual({ seeded: true });
    const counts = await t.run(async (ctx) => ({
      users: (await ctx.db.query("users").collect()).length,
      tools: (await ctx.db.query("tools").collect()).length,
      loans: (await ctx.db.query("loans").collect()).length,
    }));
    expect(counts).toEqual({ users: 4, tools: 10, loans: 2 });
    expect(await t.mutation(internal.seed.run, {})).toEqual({ seeded: false });
    const audits = await allAuditLogs(t);
    expect(audits.map((a) => a.action)).toEqual(["seed.completed"]);
  });

  it("assigns some demo tools to the real user when given", async () => {
    const t = setup();
    const realId = await insertUser(t, { subject: "real_user" });
    await t.mutation(internal.seed.run, { ownerClerkUserId: "real_user" });
    const owned = await t.run(async (ctx) =>
      ctx.db.query("tools").withIndex("by_owner", (q) => q.eq("ownerId", realId)).collect(),
    );
    expect(owned.length).toBeGreaterThan(0);
  });

  it("makeAdmin promotes a user and audits, and is a no-op for admins", async () => {
    const t = setup();
    const id = await insertUser(t, { subject: "usr" });
    expect(await t.mutation(internal.seed.makeAdmin, { clerkUserId: "usr" })).toEqual({ changed: true });
    expect((await getUser(t, id))?.role).toBe(ROLE.admin);
    expect(await t.mutation(internal.seed.makeAdmin, { clerkUserId: "usr" })).toEqual({ changed: false });
    const audits = await allAuditLogs(t);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: "user.role_changed", actorType: "system" });
  });

  it("makeAdmin fails for unknown Clerk ids", async () => {
    const t = setup();
    expect(await errorCode(t.mutation(internal.seed.makeAdmin, { clerkUserId: "nobody" }))).toBe("NOT_FOUND");
  });
});
