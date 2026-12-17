import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  AUDIT_ACTOR,
  AUDIT_ENTITY,
  AVAILABILITY,
  INTEGRATION_EVENT_TYPE,
  LIMITS,
  RECIPIENT_ROLE,
  REQUEST_STATUS,
  TOOL_STATUS,
  TOOL_STATUSES,
  LOAN_STATUS,
} from "../shared/constants";
import { recordAudit } from "./lib/audit";
import { requireAdmin, requireUser } from "./lib/authz";
import { appError } from "./lib/errors";
import { loadUsers } from "./lib/loaders";
import { log } from "./lib/logger";
import { queueEvent } from "./lib/automation";
import { cleanOptionalString, cleanToolDescription, cleanToolName } from "./lib/validation";
import { categoryValidator, conditionValidator } from "./lib/validators";

const PUBLIC_LIST_LIMIT = 100;

/** Tool ids that currently have an active loan (one indexed read, not one per tool). */
export async function activeLoanToolIds(ctx: QueryCtx | MutationCtx): Promise<Set<Id<"tools">>> {
  const loans = await ctx.db
    .query("loans")
    .withIndex("by_status", (q) => q.eq("status", LOAN_STATUS.active))
    .collect();
  return new Set(loans.map((loan) => loan.toolId));
}

async function getToolOrThrow(ctx: QueryCtx | MutationCtx, toolId: Id<"tools">): Promise<Doc<"tools">> {
  const tool = await ctx.db.get(toolId);
  if (tool === null) throw appError("NOT_FOUND", "Tool not found.");
  return tool;
}

function activeLoanSummary(loan: Doc<"loans"> | undefined) {
  return loan ? { _id: loan._id, dueDate: loan.dueDate, startDate: loan.startDate } : null;
}

function toolSnapshot(tool: Doc<"tools">): Record<string, unknown> {
  return {
    _id: tool._id,
    ownerId: tool.ownerId,
    name: tool.name,
    category: tool.category,
    condition: tool.condition,
    description: tool.description,
    status: tool.status,
  };
}

/** Page size used while scanning available tools for the public list. */
const PUBLIC_SCAN_PAGE_SIZE = 50;

/**
 * Public: available tools that are not on loan. Name and category only, never owner details.
 * Reads tools.by_status newest first in pages until it has PUBLIC_LIST_LIMIT tools or runs out,
 * skipping tools with an active loan. Pages are index key ranges: every index implicitly ends
 * with _creationTime, so each page continues strictly before the last row seen. (Convex allows
 * only one .paginate() call per query, so cursor pagination cannot be looped here.)
 */
export const listPublicAvailable = query({
  args: {},
  handler: async (ctx) => {
    const onLoan = await activeLoanToolIds(ctx);
    const result: { _id: Id<"tools">; name: string; category: Doc<"tools">["category"] }[] = [];
    let before: number | null = null;
    while (result.length < PUBLIC_LIST_LIMIT) {
      const upper: number | null = before;
      const page: Doc<"tools">[] = await ctx.db
        .query("tools")
        .withIndex("by_status", (q) => {
          const byStatus = q.eq("status", TOOL_STATUS.available);
          return upper === null ? byStatus : byStatus.lt("_creationTime", upper);
        })
        .order("desc")
        .take(PUBLIC_SCAN_PAGE_SIZE);
      for (const tool of page) {
        if (onLoan.has(tool._id)) continue;
        result.push({ _id: tool._id, name: tool.name, category: tool.category });
        if (result.length === PUBLIC_LIST_LIMIT) break;
      }
      if (page.length < PUBLIC_SCAN_PAGE_SIZE) break;
      before = page[page.length - 1]._creationTime;
    }
    return result;
  },
});

/** Signed-in: all listed tools with derived availability, optionally filtered by category. */
export const listForMembers = query({
  args: { category: v.optional(categoryValidator) },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const category = args.category;
    const tools =
      category === undefined
        ? await ctx.db
            .query("tools")
            .withIndex("by_status", (q) => q.eq("status", TOOL_STATUS.available))
            .order("desc")
            .take(LIMITS.listPageSize)
        : await ctx.db
            .query("tools")
            .withIndex("by_status_category", (q) =>
              q.eq("status", TOOL_STATUS.available).eq("category", category),
            )
            .order("desc")
            .take(LIMITS.listPageSize);
    const [onLoan, owners] = await Promise.all([
      activeLoanToolIds(ctx),
      loadUsers(ctx, tools.map((tool) => tool.ownerId)),
    ]);
    return tools.map((tool) => {
      const owner = owners.get(tool.ownerId);
      return {
        _id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        ownerName: owner?.name ?? "",
        ownerIsTrusted: owner?.isTrustedLender ?? false,
        availability: onLoan.has(tool._id) ? AVAILABILITY.on_loan : AVAILABILITY.available,
        isOwn: tool.ownerId === me._id,
      };
    });
  },
});

/** Signed-in: the caller's own listings, including removed ones, with loan info and pending request counts. */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const perStatus = await Promise.all(
      TOOL_STATUSES.map((status) =>
        ctx.db
          .query("tools")
          .withIndex("by_owner", (q) => q.eq("ownerId", me._id).eq("status", status))
          .order("desc")
          .take(LIMITS.listPageSize),
      ),
    );
    const tools = perStatus
      .flat()
      .sort((a, b) => b._creationTime - a._creationTime)
      .slice(0, LIMITS.listPageSize);

    // Batch: the caller's active loans (by_lender) and pending incoming requests
    // (by_lender_status), each one indexed read, joined in memory. No per-tool queries.
    const [myActiveLoans, myPendingRequests] = await Promise.all([
      ctx.db
        .query("loans")
        .withIndex("by_lender", (q) => q.eq("lenderId", me._id))
        .collect(),
      ctx.db
        .query("borrowRequests")
        .withIndex("by_lender_status", (q) => q.eq("lenderId", me._id).eq("status", REQUEST_STATUS.pending))
        .collect(),
    ]);
    const activeLoanByTool = new Map<Id<"tools">, Doc<"loans">>();
    for (const loan of myActiveLoans) {
      if (loan.status === LOAN_STATUS.active) activeLoanByTool.set(loan.toolId, loan);
    }
    const pendingCountByTool = new Map<Id<"tools">, number>();
    for (const request of myPendingRequests) {
      pendingCountByTool.set(request.toolId, (pendingCountByTool.get(request.toolId) ?? 0) + 1);
    }

    return tools.map((tool) => ({
      _id: tool._id,
      name: tool.name,
      category: tool.category,
      condition: tool.condition,
      description: tool.description,
      status: tool.status,
      availability:
        tool.status === TOOL_STATUS.removed
          ? null
          : (activeLoanByTool.get(tool._id) ?? null) !== null
            ? AVAILABILITY.on_loan
            : AVAILABILITY.available,
      activeLoan: activeLoanSummary(activeLoanByTool.get(tool._id)),
      pendingRequestCount: pendingCountByTool.get(tool._id) ?? 0,
    }));
  },
});

/** Owner: load one of the caller's tools for editing. */
export const getForEdit = query({
  args: { toolId: v.id("tools") },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const tool = await getToolOrThrow(ctx, args.toolId);
    if (tool.ownerId !== me._id) {
      throw appError("FORBIDDEN", "You can only edit your own listings.");
    }
    return {
      _id: tool._id,
      name: tool.name,
      category: tool.category,
      condition: tool.condition,
      description: tool.description,
      status: tool.status,
    };
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  },
  returns: v.id("tools"),
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const now = Date.now();
    const toolId = await ctx.db.insert("tools", {
      ownerId: me._id,
      name: cleanToolName(args.name),
      category: args.category,
      condition: args.condition,
      description: cleanToolDescription(args.description),
      status: TOOL_STATUS.available,
      createdAt: now,
      updatedAt: now,
    });
    const created = await ctx.db.get(toolId);
    await recordAudit(ctx, {
      actorType: AUDIT_ACTOR.user,
      actorUserId: me._id,
      actorRole: me.role,
      action: "tool.created",
      entityType: AUDIT_ENTITY.tool,
      entityId: toolId,
      before: null,
      after: created ? toolSnapshot(created) : null,
      at: now,
    });
    log.info("tool.created", { toolId, ownerId: me._id });
    return toolId;
  },
});

export const update = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.optional(v.string()),
    category: v.optional(categoryValidator),
    condition: v.optional(conditionValidator),
    description: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const tool = await getToolOrThrow(ctx, args.toolId);
    if (tool.ownerId !== me._id) {
      throw appError("FORBIDDEN", "You can only edit your own listings.");
    }
    if (tool.status === TOOL_STATUS.removed) {
      throw appError("INVALID_STATE", "This listing has been removed.");
    }
    const patch: Partial<Pick<Doc<"tools">, "name" | "category" | "condition" | "description">> = {};
    if (args.name !== undefined) patch.name = cleanToolName(args.name);
    if (args.category !== undefined) patch.category = args.category;
    if (args.condition !== undefined) patch.condition = args.condition;
    if (args.description !== undefined) patch.description = cleanToolDescription(args.description);

    const changed = Object.entries(patch).some(([key, value]) => tool[key as keyof typeof patch] !== value);
    if (!changed) return null;

    const now = Date.now();
    await ctx.db.patch(tool._id, { ...patch, updatedAt: now });
    const after = await ctx.db.get(tool._id);
    await recordAudit(ctx, {
      actorType: AUDIT_ACTOR.user,
      actorUserId: me._id,
      actorRole: me.role,
      action: "tool.updated",
      entityType: AUDIT_ENTITY.tool,
      entityId: tool._id,
      before: toolSnapshot(tool),
      after: after ? toolSnapshot(after) : null,
      at: now,
    });
    log.info("tool.updated", { toolId: tool._id, actorId: me._id });
    return null;
  },
});

/**
 * Soft-delete a tool: refuse while it has an active loan, mark it removed and
 * auto-decline its pending requests (each audited and queued for notification).
 * Shared by owner delete and admin remove.
 */
async function softRemoveTool(
  ctx: MutationCtx,
  tool: Doc<"tools">,
  actor: Doc<"users">,
  action: "tool.deleted" | "tool.removed_by_admin",
  reason?: string,
): Promise<void> {
  if (tool.status === TOOL_STATUS.removed) {
    throw appError("INVALID_STATE", "This listing has already been removed.");
  }
  const activeLoan = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", LOAN_STATUS.active))
    .first();
  if (activeLoan !== null) {
    throw appError("CONFLICT", "This tool is currently on loan and cannot be removed.");
  }

  const now = Date.now();
  await ctx.db.patch(tool._id, {
    status: TOOL_STATUS.removed,
    removedAt: now,
    removedBy: actor._id,
    updatedAt: now,
  });
  const after = await ctx.db.get(tool._id);
  await recordAudit(ctx, {
    actorType: AUDIT_ACTOR.user,
    actorUserId: actor._id,
    actorRole: actor.role,
    action,
    entityType: AUDIT_ENTITY.tool,
    entityId: tool._id,
    before: toolSnapshot(tool),
    after: { ...(after ? toolSnapshot(after) : {}), ...(reason ? { reason } : {}) },
    at: now,
  });

  const pending = await ctx.db
    .query("borrowRequests")
    .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", REQUEST_STATUS.pending))
    .collect();
  for (const request of pending) {
    await autoDeclineRequest(ctx, request, actor, now, "tool_removed");
  }
  log.info(action, { toolId: tool._id, actorId: actor._id, autoDeclined: pending.length });
}

/** Decline a pending request automatically, with audit and a notification to the borrower. */
export async function autoDeclineRequest(
  ctx: MutationCtx,
  request: Doc<"borrowRequests">,
  actor: Doc<"users"> | null,
  now: number,
  cause: "tool_removed" | "overlap_approved",
): Promise<void> {
  await ctx.db.patch(request._id, {
    status: REQUEST_STATUS.declined,
    decidedAt: now,
    ...(actor ? { decidedBy: actor._id } : {}),
    updatedAt: now,
  });
  const after = await ctx.db.get(request._id);
  await recordAudit(ctx, {
    actorType: actor ? AUDIT_ACTOR.user : AUDIT_ACTOR.system,
    actorUserId: actor?._id ?? null,
    actorRole: actor?.role ?? null,
    action: "request.auto_declined",
    entityType: AUDIT_ENTITY.borrowRequest,
    entityId: request._id,
    before: { status: request.status },
    after: { status: after?.status ?? REQUEST_STATUS.declined, cause },
    at: now,
  });
  await queueEvent(ctx, {
    eventType: INTEGRATION_EVENT_TYPE["request.declined"],
    requestId: request._id,
    recipientId: request.borrowerId,
    recipientRole: RECIPIENT_ROLE.borrower,
  });
}

/** Owner: delete own listing (soft delete). */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const tool = await getToolOrThrow(ctx, args.toolId);
    if (tool.ownerId !== me._id) {
      throw appError("FORBIDDEN", "You can only delete your own listings.");
    }
    await softRemoveTool(ctx, tool, me, "tool.deleted");
    return null;
  },
});

/** Admin: remove any listing (soft delete). */
export const adminRemove = mutation({
  args: { toolId: v.id("tools"), reason: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const tool = await getToolOrThrow(ctx, args.toolId);
    const reason = cleanOptionalString(args.reason, "Reason", LIMITS.requestMessage.max);
    await softRemoveTool(ctx, tool, admin, "tool.removed_by_admin", reason);
    return null;
  },
});

