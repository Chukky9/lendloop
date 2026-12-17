import { v } from "convex/values";
import { mutation, query, env } from "./_generated/server";
import { AUDIT_ACTOR, AUDIT_ENTITY, ROLE } from "../shared/constants";
import { appError } from "./lib/errors";
import { recordAudit, userSnapshot } from "./lib/audit";
import { getCurrentUserOrNull, requireAdmin } from "./lib/authz";
import { log } from "./lib/logger";
import { findUserByClerkId, profileFromIdentity, promoteToAdmin } from "./lib/users";

/**
 * Create or sync the caller's user row from their Clerk identity.
 * New users get role "user"; the user whose Clerk id matches
 * ADMIN_BOOTSTRAP_CLERK_USER_ID is promoted to admin (audited, system actor).
 */
export const ensureCurrent = mutation({
  args: {},
  returns: v.id("users"),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (identity === null) {
      throw appError("UNAUTHENTICATED", "You must be signed in.");
    }
    const profile = profileFromIdentity(identity);
    const now = Date.now();
    let user = await findUserByClerkId(ctx, profile.clerkUserId);

    if (user === null) {
      const userId = await ctx.db.insert("users", {
        ...profile,
        role: ROLE.user,
        isTrustedLender: false,
        createdAt: now,
        updatedAt: now,
      });
      const created = await ctx.db.get(userId);
      await recordAudit(ctx, {
        actorType: AUDIT_ACTOR.user,
        actorUserId: userId,
        actorRole: ROLE.user,
        action: "user.created",
        entityType: AUDIT_ENTITY.user,
        entityId: userId,
        before: null,
        after: created ? userSnapshot(created) : null,
        at: now,
      });
      log.info("user.created", { userId });
      user = created;
    } else {
      const changed =
        user.tokenIdentifier !== profile.tokenIdentifier ||
        user.name !== profile.name ||
        user.email !== profile.email;
      if (changed) {
        const before = userSnapshot(user);
        await ctx.db.patch(user._id, { ...profile, updatedAt: now });
        const updated = await ctx.db.get(user._id);
        await recordAudit(ctx, {
          actorType: AUDIT_ACTOR.user,
          actorUserId: user._id,
          actorRole: user.role,
          action: "user.profile_synced",
          entityType: AUDIT_ENTITY.user,
          entityId: user._id,
          before,
          after: updated ? userSnapshot(updated) : null,
          at: now,
        });
        log.info("user.profile_synced", { userId: user._id });
        user = updated;
      }
    }

    if (user === null) {
      throw appError("NOT_FOUND", "User row could not be loaded.");
    }

    const bootstrapId = env.ADMIN_BOOTSTRAP_CLERK_USER_ID;
    if (bootstrapId && bootstrapId === profile.clerkUserId) {
      await promoteToAdmin(ctx, user, "bootstrap_env");
    }
    return user._id;
  },
});

/** The caller's own profile, or null when signed out or not yet synced. */
export const me = query({
  args: {},
  returns: v.union(
    v.object({
      _id: v.id("users"),
      name: v.string(),
      role: v.union(v.literal(ROLE.user), v.literal(ROLE.admin)),
      isTrustedLender: v.boolean(),
    }),
    v.null(),
  ),
  handler: async (ctx) => {
    const user = await getCurrentUserOrNull(ctx);
    if (user === null) return null;
    return { _id: user._id, name: user.name, role: user.role, isTrustedLender: user.isTrustedLender };
  },
});

/** Admin: mark or unmark a user as a Trusted Lender. */
export const adminSetTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const target = await ctx.db.get(args.userId);
    if (target === null) {
      throw appError("NOT_FOUND", "User not found.");
    }
    if (target.isTrustedLender === args.trusted) {
      return null; // no state change, nothing to audit
    }
    const now = Date.now();
    await ctx.db.patch(target._id, { isTrustedLender: args.trusted, updatedAt: now });
    const after = await ctx.db.get(target._id);
    await recordAudit(ctx, {
      actorType: AUDIT_ACTOR.user,
      actorUserId: admin._id,
      actorRole: admin.role,
      action: "user.trusted_set",
      entityType: AUDIT_ENTITY.user,
      entityId: target._id,
      before: userSnapshot(target),
      after: after ? userSnapshot(after) : null,
      at: now,
    });
    log.info("user.trusted_set", { actorId: admin._id, userId: target._id, trusted: args.trusted });
    return null;
  },
});
