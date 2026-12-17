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

  it("has no code path that patches, replaces or deletes audit rows, even via ids held in variables", () => {
    const files = convexSourceFiles(join(process.cwd(), "convex"));
    expect(files.length).toBeGreaterThan(5);

    // Direct: db.patch("auditLogs", ...), db.delete(id) where the id came from an audit row, etc.
    const directTableArg = /\.\s*(patch|replace|delete)\s*\(\s*["'`]auditLogs["'`]/;
    // Indirect: a variable assigned from a query/get on auditLogs is later passed to patch/replace/delete.
    const auditVars = (src: string) => {
      const names = new Set<string>();
      const fromQuery = /(?:const|let|var)\s+(\w+)\s*=\s*[^;]*query\(\s*["'`]auditLogs["'`]/g;
      for (const m of src.matchAll(fromQuery)) names.add(m[1]);
      // ids collected from audit rows: rows.map((r) => r._id) etc.
      for (const name of [...names]) {
        const derived = new RegExp(`(?:const|let|var)\\s+(\\w+)\\s*=\\s*[^;]*\\b${name}\\b`, "g");
        for (const m of src.matchAll(derived)) names.add(m[1]);
      }
      return names;
    };

    for (const file of files) {
      const src = readFileSync(file, "utf8");
      expect(src, file).not.toMatch(directTableArg);
      // Any write call whose argument mentions auditLogs or an audit-derived variable.
      for (const m of src.matchAll(/\.\s*(patch|replace|delete)\s*\(([^)]*)\)/g)) {
        const args = m[2];
        expect(args, `${file}: ${m[0]}`).not.toMatch(/auditLogs/i);
        for (const name of auditVars(src)) {
          expect(args, `${file}: ${m[0]}`).not.toMatch(new RegExp(`\\b${name}\\b`));
        }
      }
      // Audit rows are only written from the audit helper.
      if (!file.endsWith(join("lib", "audit.ts"))) {
        expect(src, file).not.toMatch(/insert\(\s*["'`]auditLogs["'`]/);
      }
    }
  });

  it("exposes no Convex function that writes audit rows directly", () => {
    for (const file of convexSourceFiles(join(process.cwd(), "convex"))) {
      const src = readFileSync(file, "utf8");
      const exportedFns = [...src.matchAll(/export const (\w+) = (mutation|internalMutation|action|internalAction)\(/g)];
      for (const fn of exportedFns) {
        expect(fn[1], file).not.toMatch(/audit/i);
      }
    }
  });
});
