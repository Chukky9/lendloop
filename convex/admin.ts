import { v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { ROLES, AUDIT_ACTIONS, LIMITS, LOAN_STATUSES, LOAN_STATUS, TOOL_STATUSES } from "../shared/constants";
import { requireAdmin } from "./lib/authz";
import { appError } from "./lib/errors";
import { loadUsers } from "./lib/loaders";
import { isOverdue, todayUtc } from "./lib/dates";

import {
  auditEntityTypeValidator,
  loanStatusValidator,
} from "./lib/validators";
import { roleValidator } from "./lib/validators";

/** Upper bound for the admin user list. */
const ADMIN_USER_LIST_LIMIT = 200;

/**
 * Admin: list users, oldest first, bounded.
 * Reads each role through users.by_role (indexed) and merges in memory,
 * so no unindexed scan is needed.
 */
export const listUsers = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("users"),
      name: v.string(),
      role: roleValidator,
      isTrustedLender: v.boolean(),
      createdAt: v.number(),
    }),
  ),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const perRole = await Promise.all(
      ROLES.map((role) =>
        ctx.db
          .query("users")
          .withIndex("by_role", (q) => q.eq("role", role))
          .order("asc")
          .take(ADMIN_USER_LIST_LIMIT),
      ),
    );
    const merged: Doc<"users">[] = perRole.flat();
    merged.sort((a, b) => a._creationTime - b._creationTime);
    return merged.slice(0, ADMIN_USER_LIST_LIMIT).map((u) => ({
      _id: u._id,
      name: u.name,
      role: u.role,
      isTrustedLender: u.isTrustedLender,
      createdAt: u.createdAt,
    }));
  },
});

const ADMIN_LIST_LIMIT = 200;

/** Admin: all loans, optionally by status, newest first. */
export const listLoans = query({
  args: { status: v.optional(loanStatusValidator) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const statuses = args.status === undefined ? LOAN_STATUSES : [args.status];
    const perStatus = await Promise.all(
      statuses.map((status) =>
        ctx.db
          .query("loans")
          .withIndex("by_status", (q) => q.eq("status", status))
          .order("desc")
          .take(ADMIN_LIST_LIMIT),
      ),
    );
    const loans = perStatus
      .flat()
      .sort((a, b) => b._creationTime - a._creationTime)
      .slice(0, ADMIN_LIST_LIMIT);
    const users = await loadUsers(ctx, loans.flatMap((l) => [l.borrowerId, l.lenderId]));
    const today = todayUtc();
    return loans.map((loan) => ({
      _id: loan._id,
      toolId: loan.toolId,
      toolName: loan.toolName,
      borrowerName: users.get(loan.borrowerId)?.name ?? "",
      lenderName: users.get(loan.lenderId)?.name ?? "",
      startDate: loan.startDate,
      dueDate: loan.dueDate,
      status: loan.status,
      isOverdue: isOverdue(loan.status, loan.dueDate, today, LOAN_STATUS.active),
      reminderCount: loan.reminderCount,
      returnedAt: loan.returnedAt ?? null,
    }));
  },
});

/** Admin: all listings, including removed ones, newest first. */
export const listTools = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const perStatus = await Promise.all(
      TOOL_STATUSES.map((status) =>
        ctx.db
          .query("tools")
          .withIndex("by_status", (q) => q.eq("status", status))
          .order("desc")
          .take(ADMIN_LIST_LIMIT),
      ),
    );
    const tools = perStatus
      .flat()
      .sort((a, b) => b._creationTime - a._creationTime)
      .slice(0, ADMIN_LIST_LIMIT);
    const owners = await loadUsers(ctx, tools.map((t) => t.ownerId));
    return tools.map((tool) => ({
      _id: tool._id,
      name: tool.name,
      category: tool.category,
      condition: tool.condition,
      status: tool.status,
      ownerId: tool.ownerId,
      ownerName: owners.get(tool.ownerId)?.name ?? "",
      createdAt: tool.createdAt,
    }));
  },
});

/** Admin: read-only audit log, newest first; optionally narrowed to one entity. */
export const listAuditLogs = query({
  args: {
    entityType: v.optional(auditEntityTypeValidator),
    entityId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const entityType = args.entityType;
    if (entityType === undefined && args.entityId !== undefined) {
      throw appError("VALIDATION", "entityType is required when entityId is given.");
    }
    let rows: Doc<"auditLogs">[];
    if (entityType !== undefined) {
      const entityId = args.entityId;
      rows = await ctx.db
        .query("auditLogs")
        .withIndex("by_entity", (q) =>
          entityId === undefined
            ? q.eq("entityType", entityType)
            : q.eq("entityType", entityType).eq("entityId", entityId),
        )
        .order("desc")
        .take(LIMITS.listPageSize);
    } else {
      // Latest rows across all entities, read through by_action per action and merged.
      // auditLogs has no index that orders all rows other than creation time, and a
      // bare table scan is avoided by reading each action's index range.
      rows = await latestAuditRows(ctx);
    }
    return rows.map((row) => ({
      _id: row._id,
      actorType: row.actorType,
      actorUserId: row.actorUserId ?? null,
      actorRole: row.actorRole ?? null,
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      before: row.before ?? null,
      after: row.after ?? null,
      correlationId: row.correlationId ?? null,
      at: row.at,
    }));
  },
});

async function latestAuditRows(ctx: QueryCtx): Promise<Doc<"auditLogs">[]> {
  const perAction = await Promise.all(
    AUDIT_ACTIONS.map((action) =>
      ctx.db
        .query("auditLogs")
        .withIndex("by_action", (q) => q.eq("action", action))
        .order("desc")
        .take(LIMITS.listPageSize),
    ),
  );
  return perAction
    .flat()
    .sort((a, b) => b._creationTime - a._creationTime)
    .slice(0, LIMITS.listPageSize);
}

