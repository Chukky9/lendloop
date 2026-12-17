import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import type {
  AuditAction,
  AuditActorType,
  AuditEntityType,
  Role,
} from "../../shared/constants";

/**
 * Append-only audit log (docs/PLAN.md §4.6).
 * This module only ever inserts; there is deliberately no update or delete path.
 */

/** JSON snapshot of an entity. Must never contain Clerk tokens. */
export type AuditSnapshot = Record<string, unknown> | null;

export interface AuditEntry {
  actorType: AuditActorType;
  actorUserId?: Id<"users"> | null;
  actorRole?: Role | null;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
  before?: AuditSnapshot;
  after?: AuditSnapshot;
  correlationId?: string;
  /** Defaults to Date.now(). */
  at?: number;
}

/** Insert one audit row in the caller's transaction. */
export async function recordAudit(ctx: MutationCtx, entry: AuditEntry): Promise<Id<"auditLogs">> {
  return await ctx.db.insert("auditLogs", {
    actorType: entry.actorType,
    ...(entry.actorUserId ? { actorUserId: entry.actorUserId } : {}),
    ...(entry.actorRole ? { actorRole: entry.actorRole } : {}),
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    ...(entry.before !== undefined && entry.before !== null ? { before: entry.before } : {}),
    ...(entry.after !== undefined && entry.after !== null ? { after: entry.after } : {}),
    ...(entry.correlationId ? { correlationId: entry.correlationId } : {}),
    at: entry.at ?? Date.now(),
  });
}

/**
 * Snapshot of a user for audit rows. Excludes tokenIdentifier, which embeds the
 * identity issuer, and keeps only application fields.
 */
export function userSnapshot(user: {
  _id: Id<"users">;
  clerkUserId: string;
  name: string;
  role: Role;
  isTrustedLender: boolean;
}): Record<string, unknown> {
  return {
    _id: user._id,
    clerkUserId: user.clerkUserId,
    name: user.name,
    role: user.role,
    isTrustedLender: user.isTrustedLender,
  };
}
