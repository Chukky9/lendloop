import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";

type ReadCtx = QueryCtx | MutationCtx;

/**
 * Batch loaders: collect distinct ids, load them concurrently once, and return a
 * lookup map so list views join in memory instead of issuing N+1 queries.
 */
async function loadByIds<T extends "users" | "tools" | "borrowRequests" | "loans">(
  ctx: ReadCtx,
  ids: Iterable<Id<T>>,
): Promise<Map<Id<T>, Doc<T>>> {
  const unique = [...new Set(ids)];
  const docs = await Promise.all(unique.map((id) => ctx.db.get(id)));
  const map = new Map<Id<T>, Doc<T>>();
  docs.forEach((doc, i) => {
    if (doc !== null) map.set(unique[i], doc);
  });
  return map;
}

export async function loadUsers(ctx: ReadCtx, ids: Iterable<Id<"users">>): Promise<Map<Id<"users">, Doc<"users">>> {
  return await loadByIds(ctx, ids);
}

export async function loadTools(ctx: ReadCtx, ids: Iterable<Id<"tools">>): Promise<Map<Id<"tools">, Doc<"tools">>> {
  return await loadByIds(ctx, ids);
}

export async function loadLoans(ctx: ReadCtx, ids: Iterable<Id<"loans">>): Promise<Map<Id<"loans">, Doc<"loans">>> {
  return await loadByIds(ctx, ids);
}
