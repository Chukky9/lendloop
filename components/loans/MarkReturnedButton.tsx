"use client";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { useAppMutation } from "@/lib/useAppMutation";

export function MarkReturnedButton({ loanId }: { loanId: Id<"loans"> }) {
  const { execute, pending } = useAppMutation(api.loans.markReturned, "Marked as returned.");
  return (
    <Button size="sm" variant="outline" disabled={pending} onClick={() => void execute({ loanId })}>
      {pending ? "Saving…" : "Mark returned"}
    </Button>
  );
}
