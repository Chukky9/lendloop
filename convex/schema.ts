import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  auditActionValidator,
  auditActorTypeValidator,
  auditEntityTypeValidator,
  automationKindValidator,
  automationSourceValidator,
  automationStatusValidator,
  categoryValidator,
  conditionValidator,
  integrationEventStatusValidator,
  integrationEventTypeValidator,
  loanStatusValidator,
  recipientRoleValidator,
  requestStatusValidator,
  roleValidator,
  toolStatusValidator,
} from "./lib/validators";

/**
 * LendLoop data model (docs/PLAN.md §9).
 * Timestamps are milliseconds since epoch; calendar dates are "YYYY-MM-DD" (UTC day).
 */
export default defineSchema({
  users: defineTable({
    clerkUserId: v.string(),
    tokenIdentifier: v.string(),
    name: v.string(),
    email: v.optional(v.string()),
    role: roleValidator,
    isTrustedLender: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_clerkUserId", ["clerkUserId"])
    .index("by_tokenIdentifier", ["tokenIdentifier"])
    .index("by_role", ["role"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
    status: toolStatusValidator,
    removedAt: v.optional(v.number()),
    removedBy: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_owner", ["ownerId", "status"])
    .index("by_status", ["status"])
    .index("by_status_category", ["status", "category"]),

  borrowRequests: defineTable({
    toolId: v.id("tools"),
    borrowerId: v.id("users"),
    // Denormalized copy of tool.ownerId at request time (no transfer feature),
    // so "Incoming requests" is one indexed query. See docs/PLAN.md §9.3.
    lenderId: v.id("users"),
    startDate: v.string(),
    endDate: v.string(),
    message: v.optional(v.string()),
    status: requestStatusValidator,
    decidedAt: v.optional(v.number()),
    decidedBy: v.optional(v.id("users")),
    loanId: v.optional(v.id("loans")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_borrower", ["borrowerId"])
    .index("by_lender_status", ["lenderId", "status"])
    .index("by_tool_status", ["toolId", "status"])
    .index("by_borrower_tool_status", ["borrowerId", "toolId", "status"]),

  loans: defineTable({
    requestId: v.id("borrowRequests"),
    toolId: v.id("tools"),
    borrowerId: v.id("users"),
    lenderId: v.id("users"),
    // Denormalized snapshot for list views and automation payloads.
    toolName: v.string(),
    startDate: v.string(),
    dueDate: v.string(),
    status: loanStatusValidator,
    returnedAt: v.optional(v.number()),
    returnedBy: v.optional(v.id("users")),
    reminderCount: v.number(),
    lastReminderAt: v.optional(v.number()),
    lastReminderDate: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_request", ["requestId"])
    .index("by_tool_status", ["toolId", "status"])
    .index("by_borrower", ["borrowerId"])
    .index("by_lender", ["lenderId"])
    .index("by_borrower_status", ["borrowerId", "status"])
    .index("by_lender_status", ["lenderId", "status"])
    .index("by_status_dueDate", ["status", "dueDate"])
    .index("by_status", ["status"]),

  // Transactional outbox for outbound notification events.
  // TODO(n8n)[D1]: rows stay in the pending state in core phases; D1 delivers them to n8n.
  integrationEvents: defineTable({
    eventType: integrationEventTypeValidator,
    requestId: v.id("borrowRequests"),
    loanId: v.optional(v.id("loans")),
    recipientId: v.id("users"),
    recipientRole: recipientRoleValidator,
    status: integrationEventStatusValidator,
    attempts: v.number(),
    lastAttemptAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
    idempotencyKey: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_status", ["status"])
    .index("by_request", ["requestId"])
    .index("by_idempotencyKey", ["idempotencyKey"]),

  automationLogs: defineTable({
    kind: automationKindValidator,
    status: automationStatusValidator,
    loanId: v.optional(v.id("loans")),
    requestId: v.optional(v.id("borrowRequests")),
    integrationEventId: v.optional(v.id("integrationEvents")),
    idempotencyKey: v.string(),
    reminderDate: v.optional(v.string()),
    source: automationSourceValidator,
    detail: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_idempotencyKey", ["idempotencyKey"])
    .index("by_loan", ["loanId"])
    .index("by_request", ["requestId"])
    .index("by_kind_createdAt", ["kind", "createdAt"]),

  // Append-only: code only inserts rows here (see convex/lib/audit.ts).
  auditLogs: defineTable({
    actorType: auditActorTypeValidator,
    actorUserId: v.optional(v.id("users")),
    actorRole: v.optional(roleValidator),
    action: auditActionValidator,
    entityType: auditEntityTypeValidator,
    entityId: v.string(),
    before: v.optional(v.any()),
    after: v.optional(v.any()),
    correlationId: v.optional(v.string()),
    at: v.number(),
  })
    .index("by_entity", ["entityType", "entityId"])
    .index("by_actor", ["actorUserId"])
    .index("by_action", ["action"]),
});
