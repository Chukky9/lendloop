/// <reference types="vite/client" />
import { convexTest, type TestConvex } from "convex-test";
import schema from "../convex/schema";
import type { Id } from "../convex/_generated/dataModel";
import {
  LOAN_STATUS,
  REQUEST_STATUS,
  ROLE,
  TOOL_CATEGORY,
  TOOL_CONDITION,
  TOOL_STATUS,
  type RequestStatus,
  type Role,
} from "../shared/constants";
import type { Doc } from "../convex/_generated/dataModel";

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

/** Insert a tool directly for arranging tests. */
export async function insertTool(
  t: T,
  ownerId: Id<"users">,
  overrides: Partial<Pick<Doc<"tools">, "name" | "category" | "condition" | "description" | "status">> = {},
): Promise<Id<"tools">> {
  const now = Date.now();
  return await t.run(async (ctx) =>
    ctx.db.insert("tools", {
      ownerId,
      name: overrides.name ?? "Cordless drill",
      category: overrides.category ?? TOOL_CATEGORY.power_tools,
      condition: overrides.condition ?? TOOL_CONDITION.good,
      description: overrides.description ?? "A drill",
      status: overrides.status ?? TOOL_STATUS.available,
      createdAt: now,
      updatedAt: now,
    }),
  );
}

/** Insert a borrow request directly for arranging tests. */
export async function insertRequest(
  t: T,
  spec: {
    toolId: Id<"tools">;
    borrowerId: Id<"users">;
    lenderId: Id<"users">;
    startDate: string;
    endDate: string;
    status?: RequestStatus;
  },
): Promise<Id<"borrowRequests">> {
  const now = Date.now();
  return await t.run(async (ctx) =>
    ctx.db.insert("borrowRequests", {
      toolId: spec.toolId,
      borrowerId: spec.borrowerId,
      lenderId: spec.lenderId,
      startDate: spec.startDate,
      endDate: spec.endDate,
      status: spec.status ?? REQUEST_STATUS.pending,
      createdAt: now,
      updatedAt: now,
    }),
  );
}

/** Insert an active or returned loan directly, with its approved request. */
export async function insertLoan(
  t: T,
  spec: {
    toolId: Id<"tools">;
    borrowerId: Id<"users">;
    lenderId: Id<"users">;
    startDate: string;
    dueDate: string;
    returned?: boolean;
  },
): Promise<Id<"loans">> {
  const now = Date.now();
  return await t.run(async (ctx) => {
    const requestId = await ctx.db.insert("borrowRequests", {
      toolId: spec.toolId,
      borrowerId: spec.borrowerId,
      lenderId: spec.lenderId,
      startDate: spec.startDate,
      endDate: spec.dueDate,
      status: REQUEST_STATUS.approved,
      createdAt: now,
      updatedAt: now,
    });
    const loanId = await ctx.db.insert("loans", {
      requestId,
      toolId: spec.toolId,
      borrowerId: spec.borrowerId,
      lenderId: spec.lenderId,
      toolName: "Cordless drill",
      startDate: spec.startDate,
      dueDate: spec.dueDate,
      status: spec.returned ? LOAN_STATUS.returned : LOAN_STATUS.active,
      reminderCount: 0,
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.patch(requestId, { loanId });
    return loanId;
  });
}

/** UTC date string offset by whole days from today. */
export function dayOffset(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Extract the application error code from a rejected promise. */
export async function errorCode(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
    return undefined;
  } catch (e) {
    const data = (e as { data?: unknown }).data;
    if (typeof data === "object" && data !== null && "code" in data) {
      return (data as { code: string }).code;
    }
    throw e;
  }
}

export async function allEvents(t: T) {
  return await t.run(async (ctx) => ctx.db.query("integrationEvents").collect());
}

export async function allScheduled(t: T) {
  return await t.run(async (ctx) => ctx.db.system.query("_scheduled_functions").collect());
}
