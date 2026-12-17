"use client";

import { useConvexAuth, useMutation } from "convex/react";
import { useEffect, useRef } from "react";
import { api } from "@/convex/_generated/api";
import { log } from "@/lib/logger";

/** Bounded retry policy for the initial user sync. */
const RETRY = { maxRetries: 3, baseDelayMs: 500 } as const;

/**
 * Creates or syncs the caller's Convex user row once Convex auth is ready.
 * After a failure it retries a bounded number of times with exponential backoff.
 * Renders nothing. Mount inside the providers.
 */
export function EnsureUser() {
  const { isAuthenticated } = useConvexAuth();
  const ensureCurrent = useMutation(api.users.ensureCurrent);
  const synced = useRef(false);

  useEffect(() => {
    if (!isAuthenticated) {
      synced.current = false;
      return;
    }
    if (synced.current) return;
    synced.current = true;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const attempt = (retriesLeft: number, delayMs: number) => {
      ensureCurrent({}).catch(() => {
        if (cancelled) return;
        if (retriesLeft <= 0) {
          synced.current = false; // allow a fresh attempt on the next auth change
          log.error("user.ensure_failed", { attempts: RETRY.maxRetries + 1 });
          return;
        }
        log.warn("user.ensure_retry", { retriesLeft, delayMs });
        timer = setTimeout(() => attempt(retriesLeft - 1, delayMs * 2), delayMs);
      });
    };
    attempt(RETRY.maxRetries, RETRY.baseDelayMs);

    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [isAuthenticated, ensureCurrent]);

  return null;
}
