"use client";

import { useConvexAuth, useMutation } from "convex/react";
import { useEffect, useRef } from "react";
import { api } from "@/convex/_generated/api";
import { log } from "@/lib/logger";

/**
 * Creates or syncs the caller's Convex user row once Convex auth is ready.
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
    ensureCurrent({}).catch(() => {
      synced.current = false; // allow a retry on the next auth change
      log.error("user.ensure_failed", {});
    });
  }, [isAuthenticated, ensureCurrent]);

  return null;
}
