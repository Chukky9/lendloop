import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { api } from "../convex/_generated/api";
import { ROLE } from "../shared/constants";
import { allAuditLogs, identity, insertUser, setup } from "./helpers";

function convexSourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "_generated" ? [] : convexSourceFiles(p);
    return p.endsWith(".ts") ? [p] : [];
  });
}

describe("audit log", () => {
  it("records actor, action, entity, before/after and timestamp", async () => {
    const t = setup();
    const before = Date.now();
    const id = await t.withIdentity(identity({ subject: "user_a" })).mutation(api.users.ensureCurrent, {});
    const [row] = await allAuditLogs(t);
    expect(row.actorType).toBe("user");
    expect(row.actorUserId).toBe(id);
    expect(row.action).toBe("user.created");
    expect(row.entityType).toBe("user");
    expect(row.entityId).toBe(id);
    expect(row.before).toBeUndefined();
    expect(row.after).toMatchObject({ clerkUserId: "user_a" });
    expect(row.at).toBeGreaterThanOrEqual(before);
  });

  it("never stores tokenIdentifier in snapshots", async () => {
    const t = setup();
    await t.withIdentity(identity({ subject: "user_a", name: "A" })).mutation(api.users.ensureCurrent, {});
    await t.withIdentity(identity({ subject: "user_a", name: "B" })).mutation(api.users.ensureCurrent, {});
    for (const row of await allAuditLogs(t)) {
      expect(JSON.stringify(row)).not.toContain("tokenIdentifier");
    }
  });

  it("appends rather than modifying earlier rows", async () => {
    const t = setup();
    const adminId = await insertUser(t, { subject: "adm", role: ROLE.admin });
    const targetId = await insertUser(t, { subject: "usr" });
    const as = t.withIdentity(identity({ subject: "adm" }));
    await as.mutation(api.users.adminSetTrustedLender, { userId: targetId, trusted: true });
    const [first] = await allAuditLogs(t);
    await as.mutation(api.users.adminSetTrustedLender, { userId: targetId, trusted: false });
    const rows = await allAuditLogs(t);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual(first);
    expect(adminId).toBeDefined();
  });

  it("has no code path that patches, replaces or deletes audit rows", () => {
    const pattern = /db\.(patch|replace|delete)\(\s*(["'`])auditLogs/;
    for (const file of convexSourceFiles(join(process.cwd(), "convex"))) {
      expect(readFileSync(file, "utf8")).not.toMatch(pattern);
    }
  });

  it("exposes no public function that writes audit rows directly", () => {
    const auditModule = join(process.cwd(), "convex", "lib", "audit.ts");
    const src = readFileSync(auditModule, "utf8");
    expect(src).not.toMatch(/export const \w+ = (mutation|internalMutation)/);
  });
});
