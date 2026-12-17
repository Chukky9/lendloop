import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import {
  AUDIT_ACTOR,
  AUDIT_ENTITY,
  AUTOMATION_KIND,
  AUTOMATION_SOURCE,
  AUTOMATION_STATUS,
  LOAN_STATUS,
  REQUEST_STATUS,
  ROLE,
  TOOL_CATEGORY,
  TOOL_CONDITION,
  TOOL_STATUS,
  type RequestStatus,
  type ToolCategory,
  type ToolCondition,
} from "../shared/constants";
import { recordAudit } from "./lib/audit";
import { appError } from "./lib/errors";
import { log } from "./lib/logger";
import { findUserByClerkId, promoteToAdmin } from "./lib/users";

/**
 * Demo data (docs/PLAN.md §18). Internal only: run with
 *   npx convex run seed:run '{}'
 *   npx convex run seed:run '{"ownerClerkUserId":"user_..."}'
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** UTC calendar date "YYYY-MM-DD" offset by whole days from now. */
function utcDate(offsetDays: number, now: number): string {
  return new Date(now + offsetDays * DAY_MS).toISOString().slice(0, 10);
}

type SeedUserKey = "ada" | "tunde" | "bola" | "seedAdmin";

const SEED_USERS: ReadonlyArray<{
  key: SeedUserKey;
  clerkUserId: string;
  name: string;
  role: (typeof ROLE)[keyof typeof ROLE];
  isTrustedLender: boolean;
}> = [
  { key: "ada", clerkUserId: "seed_ada", name: "Ada", role: ROLE.user, isTrustedLender: true },
  { key: "tunde", clerkUserId: "seed_tunde", name: "Tunde", role: ROLE.user, isTrustedLender: false },
  { key: "bola", clerkUserId: "seed_bola", name: "Bola", role: ROLE.user, isTrustedLender: false },
  { key: "seedAdmin", clerkUserId: "seed_admin", name: "Admin", role: ROLE.admin, isTrustedLender: false },
];

type Owner = SeedUserKey | "real";

interface SeedTool {
  key: string;
  owner: Owner;
  name: string;
  category: ToolCategory;
  condition: ToolCondition;
  description: string;
}

const SEED_TOOLS: readonly SeedTool[] = [
  { key: "drill", owner: "ada", name: "Cordless drill", category: TOOL_CATEGORY.power_tools, condition: TOOL_CONDITION.good, description: "18V drill with two batteries and a charger." },
  { key: "saw", owner: "tunde", name: "Circular saw", category: TOOL_CATEGORY.power_tools, condition: TOOL_CONDITION.fair, description: "Corded circular saw, 165 mm blade." },
  { key: "wrench", owner: "bola", name: "Socket wrench set", category: TOOL_CATEGORY.hand_tools, condition: TOOL_CONDITION.good, description: "Metric socket set, 40 pieces." },
  { key: "mower", owner: "ada", name: "Lawn mower", category: TOOL_CATEGORY.garden, condition: TOOL_CONDITION.good, description: "Electric push mower with grass box." },
  { key: "trimmer", owner: "real", name: "Hedge trimmer", category: TOOL_CATEGORY.garden, condition: TOOL_CONDITION.worn, description: "Corded hedge trimmer, works fine." },
  { key: "mixer", owner: "bola", name: "Stand mixer", category: TOOL_CATEGORY.kitchen, condition: TOOL_CONDITION.new, description: "Stand mixer with dough hook and whisk." },
  { key: "tent", owner: "tunde", name: "Four-person tent", category: TOOL_CATEGORY.camping, condition: TOOL_CONDITION.good, description: "Waterproof tent with footprint." },
  { key: "stove", owner: "real", name: "Camping stove", category: TOOL_CATEGORY.camping, condition: TOOL_CONDITION.fair, description: "Single-burner gas stove." },
  { key: "ladder", owner: "ada", name: "Step ladder", category: TOOL_CATEGORY.ladders, condition: TOOL_CONDITION.good, description: "Six-step aluminium ladder." },
  { key: "projector", owner: "real", name: "Portable projector", category: TOOL_CATEGORY.other, condition: TOOL_CONDITION.good, description: "Small projector with HDMI cable." },
];

interface SeedRequest {
  tool: string;
  borrower: Owner;
  status: RequestStatus;
  startOffset: number;
  endOffset: number;
  message?: string;
  /** Loan to create for approved requests. */
  loan?: "active_overdue" | "returned_loan";
}

const SEED_REQUESTS: readonly SeedRequest[] = [
  { tool: "mower", borrower: "tunde", status: REQUEST_STATUS.pending, startOffset: 2, endOffset: 3, message: "Weekend lawn job." },
  { tool: "tent", borrower: "bola", status: REQUEST_STATUS.pending, startOffset: 5, endOffset: 8 },
  { tool: "drill", borrower: "real", status: REQUEST_STATUS.pending, startOffset: 1, endOffset: 2 },
  { tool: "mixer", borrower: "ada", status: REQUEST_STATUS.declined, startOffset: 3, endOffset: 4 },
  { tool: "saw", borrower: "bola", status: REQUEST_STATUS.approved, startOffset: -6, endOffset: -3, loan: "active_overdue" },
  { tool: "ladder", borrower: "tunde", status: REQUEST_STATUS.approved, startOffset: -12, endOffset: -10, loan: "returned_loan" },
];

async function insertSeedUsers(ctx: MutationCtx, now: number): Promise<Map<SeedUserKey, Id<"users">>> {
  const ids = new Map<SeedUserKey, Id<"users">>();
  for (const u of SEED_USERS) {
    const id = await ctx.db.insert("users", {
      clerkUserId: u.clerkUserId,
      tokenIdentifier: `seed|${u.clerkUserId}`,
      name: u.name,
      role: u.role,
      isTrustedLender: u.isTrustedLender,
      createdAt: now,
      updatedAt: now,
    });
    ids.set(u.key, id);
  }
  return ids;
}

export const run = internalMutation({
  args: { ownerClerkUserId: v.optional(v.string()) },
  returns: v.object({ seeded: v.boolean() }),
  handler: async (ctx, args) => {
    // Idempotent: if the first seed user exists, the seed has already run.
    if ((await findUserByClerkId(ctx, SEED_USERS[0].clerkUserId)) !== null) {
      log.info("seed.skipped", { reason: "already_seeded" });
      return { seeded: false };
    }

    const now = Date.now();
    const users = await insertSeedUsers(ctx, now);

    // Optional real signed-in user; "real" items fall back to a demo user when absent.
    const realUser = args.ownerClerkUserId ? await findUserByClerkId(ctx, args.ownerClerkUserId) : null;
    const resolve = (owner: Owner): Id<"users"> => {
      if (owner === "real" && realUser !== null) return realUser._id;
      const key: SeedUserKey = owner === "real" ? "bola" : owner;
      const id = users.get(key);
      if (id === undefined) throw new Error(`Seed user ${key} missing`);
      return id;
    };

    const tools = new Map<string, { id: Id<"tools">; ownerId: Id<"users">; name: string }>();
    for (const t of SEED_TOOLS) {
      const ownerId = resolve(t.owner);
      const id = await ctx.db.insert("tools", {
        ownerId,
        name: t.name,
        category: t.category,
        condition: t.condition,
        description: t.description,
        status: TOOL_STATUS.available,
        createdAt: now,
        updatedAt: now,
      });
      tools.set(t.key, { id, ownerId, name: t.name });
    }

    let requestCount = 0;
    let loanCount = 0;
    let automationLogCount = 0;
    for (const r of SEED_REQUESTS) {
      const tool = tools.get(r.tool);
      if (tool === undefined) throw new Error(`Seed tool ${r.tool} missing`);
      const borrowerId = resolve(r.borrower);
      if (borrowerId === tool.ownerId) continue; // never request your own tool
      const decided = r.status !== REQUEST_STATUS.pending;
      const startDate = utcDate(r.startOffset, now);
      const endDate = utcDate(r.endOffset, now);
      const requestId = await ctx.db.insert("borrowRequests", {
        toolId: tool.id,
        borrowerId,
        lenderId: tool.ownerId,
        startDate,
        endDate,
        ...(r.message ? { message: r.message } : {}),
        status: r.status,
        ...(decided ? { decidedAt: now, decidedBy: tool.ownerId } : {}),
        createdAt: now,
        updatedAt: now,
      });
      requestCount++;

      if (r.status !== REQUEST_STATUS.approved || r.loan === undefined) continue;
      const returned = r.loan === "returned_loan";
      const loanId = await ctx.db.insert("loans", {
        requestId,
        toolId: tool.id,
        borrowerId,
        lenderId: tool.ownerId,
        toolName: tool.name,
        startDate,
        dueDate: endDate,
        status: returned ? LOAN_STATUS.returned : LOAN_STATUS.active,
        ...(returned ? { returnedAt: now, returnedBy: borrowerId } : {}),
        reminderCount: 0,
        createdAt: now,
        updatedAt: now,
      });
      await ctx.db.patch(requestId, { loanId });
      loanCount++;

      // Automation activity for the loan detail view (bonus display).
      await ctx.db.insert("automationLogs", {
        kind: AUTOMATION_KIND.request_notification,
        status: AUTOMATION_STATUS.sent,
        loanId,
        requestId,
        idempotencyKey: `seed:notification:${loanId}`,
        source: AUTOMATION_SOURCE.n8n,
        detail: "Mock notification logged",
        createdAt: now - 2 * DAY_MS,
      });
      automationLogCount++;
      if (!returned) {
        const reminderDate = utcDate(-1, now);
        await ctx.db.insert("automationLogs", {
          kind: AUTOMATION_KIND.overdue_reminder,
          status: AUTOMATION_STATUS.sent,
          loanId,
          requestId,
          idempotencyKey: `reminder:${loanId}:${reminderDate}`,
          reminderDate,
          source: AUTOMATION_SOURCE.n8n,
          detail: "Mock reminder logged",
          createdAt: now - DAY_MS,
        });
        await ctx.db.patch(loanId, { reminderCount: 1, lastReminderAt: now - DAY_MS, lastReminderDate: reminderDate });
        automationLogCount++;
      }
    }

    await recordAudit(ctx, {
      actorType: AUDIT_ACTOR.system,
      action: "seed.completed",
      entityType: AUDIT_ENTITY.user,
      entityId: users.get("seedAdmin") ?? "seed",
      before: null,
      after: {
        users: SEED_USERS.length,
        tools: tools.size,
        requests: requestCount,
        loans: loanCount,
        automationLogs: automationLogCount,
        assignedToRealUser: realUser !== null,
      },
      at: now,
    });
    log.info("seed.completed", { users: SEED_USERS.length, tools: tools.size, requests: requestCount, loans: loanCount });
    return { seeded: true };
  },
});

/** Alternative admin bootstrap: promote a user by Clerk id. Internal only. */
export const makeAdmin = internalMutation({
  args: { clerkUserId: v.string() },
  returns: v.object({ changed: v.boolean() }),
  handler: async (ctx, args) => {
    const user = await findUserByClerkId(ctx, args.clerkUserId);
    if (user === null) {
      throw appError("NOT_FOUND", "No user with that Clerk id.");
    }
    const changed = await promoteToAdmin(ctx, user, "make_admin");
    return { changed };
  },
});
