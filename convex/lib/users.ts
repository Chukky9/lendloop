import type { UserIdentity } from "convex/server";
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { AUDIT_ACTOR, AUDIT_ENTITY, DEFAULT_USER_NAME, ROLE } from "../../shared/constants";
import { recordAudit, userSnapshot } from "./audit";
import { log } from "./logger";

/** Profile fields mirrored from the identity provider. */
export interface IdentityProfile {
  clerkUserId: string;
  tokenIdentifier: string;
  name: string;
  email?: string;
}

export function profileFromIdentity(identity: UserIdentity): IdentityProfile {
  const name = identity.name?.trim() || identity.nickname?.trim() || DEFAULT_USER_NAME;
  return {
    clerkUserId: identity.subject,
    tokenIdentifier: identity.tokenIdentifier,
    name,
    ...(identity.email ? { email: identity.email } : {}),
  };
}

export async function findUserByClerkId(ctx: MutationCtx, clerkUserId: string): Promise<Doc<"users"> | null> {
  return await ctx.db
    .query("users")
    .withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

/**
 * Promote a user to admin if not already, recording a system-actor audit row.
 * Shared by the env bootstrap in users.ensureCurrent and seed.makeAdmin.
 * Returns true when the role changed.
 */
export async function promoteToAdmin(
  ctx: MutationCtx,
  user: Doc<"users">,
  reason: "bootstrap_env" | "make_admin",
): Promise<boolean> {
  if (user.role === ROLE.admin) return false;
  const now = Date.now();
  await ctx.db.patch(user._id, { role: ROLE.admin, updatedAt: now });
  const after = await ctx.db.get(user._id);
  await recordAudit(ctx, {
    actorType: AUDIT_ACTOR.system,
    actorUserId: null,
    action: "user.role_changed",
    entityType: AUDIT_ENTITY.user,
    entityId: user._id,
    before: userSnapshot(user),
    after: after ? userSnapshot(after) : null,
    correlationId: reason,
    at: now,
  });
  log.info("user.role_changed", { userId: user._id, from: user.role, to: ROLE.admin, reason });
  return true;
}

export type { Id };
