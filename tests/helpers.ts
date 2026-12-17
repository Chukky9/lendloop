/// <reference types="vite/client" />
import { convexTest, type TestConvex } from "convex-test";
import schema from "../convex/schema";
import type { Id } from "../convex/_generated/dataModel";
import { ROLE, type Role } from "../shared/constants";

export const modules = import.meta.glob("../convex/**/*.ts");

export type T = TestConvex<typeof schema>;

export function setup(): T {
  return convexTest(schema, modules);
}

export interface IdentitySpec {
  subject: string;
  name?: string;
  email?: string;
}

/** Identity accepted by t.withIdentity, keyed by Clerk user id. */
export function identity(spec: IdentitySpec) {
  return {
    subject: spec.subject,
    issuer: "https://test.clerk.accounts.dev",
    tokenIdentifier: `https://test.clerk.accounts.dev|${spec.subject}`,
    ...(spec.name !== undefined ? { name: spec.name } : {}),
    ...(spec.email !== undefined ? { email: spec.email } : {}),
  };
}

/** Insert a user row directly (bypassing ensureCurrent) for arranging tests. */
export async function insertUser(
  t: T,
  spec: IdentitySpec & { role?: Role; isTrustedLender?: boolean },
): Promise<Id<"users">> {
  const now = Date.now();
  return await t.run(async (ctx) =>
    ctx.db.insert("users", {
      clerkUserId: spec.subject,
      tokenIdentifier: identity(spec).tokenIdentifier,
      name: spec.name ?? "Neighbor",
      ...(spec.email ? { email: spec.email } : {}),
      role: spec.role ?? ROLE.user,
      isTrustedLender: spec.isTrustedLender ?? false,
      createdAt: now,
      updatedAt: now,
    }),
  );
}

/** Read every audit row (test-only, direct DB access). */
export async function allAuditLogs(t: T) {
  return await t.run(async (ctx) => ctx.db.query("auditLogs").collect());
}

export async function getUser(t: T, id: Id<"users">) {
  return await t.run(async (ctx) => ctx.db.get(id));
}
