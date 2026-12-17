import { v } from "convex/values";
import { query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { ROLES } from "../shared/constants";
import { requireAdmin } from "./lib/authz";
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
