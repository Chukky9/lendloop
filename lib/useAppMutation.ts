"use client";

import { useMutation } from "convex/react";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { errorMessage } from "@/lib/errors";

type AnyMutation = FunctionReference<"mutation">;

/**
 * Wrap a Convex mutation with pending state and toasts. Errors are shown to the
 * user as friendly messages and resolve to undefined, so callers never crash.
 */
export function useAppMutation<M extends AnyMutation>(mutation: M, successMessage?: string) {
  const run = useMutation(mutation);
  const [pending, setPending] = useState(false);

  const execute = useCallback(
    async (args: FunctionArgs<M>): Promise<FunctionReturnType<M> | undefined> => {
      setPending(true);
      try {
        const result = await run(args);
        if (successMessage) toast.success(successMessage);
        return result;
      } catch (error) {
        toast.error(errorMessage(error));
        return undefined;
      } finally {
        setPending(false);
      }
    },
    [run, successMessage],
  );

  return { execute, pending };
}
