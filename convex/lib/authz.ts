import type { UserIdentity } from "convex/server";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { ROLE } from "../../shared/constants";
import { appError } from "./errors";

type ReadCtx = QueryCtx | MutationCtx;

/**
 * Look up the signed-in user's row via users.by_clerkUserId, or null.
 * Pass an already-read identity to avoid reading it again.
 */
export async function getCurrentUserOrNull(
  ctx: ReadCtx,
  knownIdentity?: UserIdentity | null,
): Promise<Doc<"users"> | null> {
  const identity = knownIdentity === undefined ? await ctx.auth.getUserIdentity() : knownIdentity;
  if (identity === null) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", identity.subject))
    .unique();
}

/** Require a signed-in caller with a user row. */
export async function requireUser(ctx: ReadCtx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (identity === null) {
    throw appError("UNAUTHENTICATED", "You must be signed in.");
  }
  const user = await getCurrentUserOrNull(ctx, identity);
  if (user === null) {
    throw appError("UNAUTHENTICATED", "Your account is not set up yet. Please reload and try again.");
  }
  return user;
}

export function isAdmin(user: Doc<"users">): boolean {
  return user.role === ROLE.admin;
}

/** Require a signed-in admin. */
export async function requireAdmin(ctx: ReadCtx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (!isAdmin(user)) {
    throw appError("FORBIDDEN", "Admin access required.");
  }
  return user;
}

/** Require the caller to own the resource, or to be an admin. Returns the caller. */
export async function requireOwnerOrAdmin(ctx: ReadCtx, ownerId: Id<"users">): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user._id !== ownerId && !isAdmin(user)) {
    throw appError("FORBIDDEN", "You do not have permission to do that.");
  }
  return user;
}

/**
 * Lender actions on a request (approve/decline): only the lender of the request.
 * Returns the caller.
 */
export async function assertCanActOnRequest(
  ctx: ReadCtx,
  request: Pick<Doc<"borrowRequests">, "lenderId">,
): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (request.lenderId !== user._id) {
    throw appError("FORBIDDEN", "Only the owner of this tool can respond to this request.");
  }
  return user;
}

/** Loan actions (mark returned): only the lender or the borrower of the loan. Returns the caller. */
export async function assertCanActOnLoan(
  ctx: ReadCtx,
  loan: Pick<Doc<"loans">, "lenderId" | "borrowerId">,
): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (loan.lenderId !== user._id && loan.borrowerId !== user._id) {
    throw appError("FORBIDDEN", "Only the lender or borrower of this loan can do that.");
  }
  return user;
}

/** Read access to a loan and its activity: lender, borrower or admin. Returns the caller. */
export async function assertCanViewLoan(
  ctx: ReadCtx,
  loan: Pick<Doc<"loans">, "lenderId" | "borrowerId">,
): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (loan.lenderId !== user._id && loan.borrowerId !== user._id && !isAdmin(user)) {
    throw appError("FORBIDDEN", "You do not have access to this loan.");
  }
  return user;
}
