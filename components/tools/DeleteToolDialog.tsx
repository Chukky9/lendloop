"use client";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useAppMutation } from "@/lib/useAppMutation";

export function DeleteToolDialog({ toolId, toolName }: { toolId: Id<"tools">; toolName: string }) {
  const { execute, pending } = useAppMutation(api.tools.remove, "Listing removed.");
  return (
    <ConfirmDialog
      trigger={
        <Button variant="outline" size="sm" disabled={pending}>
          Delete
        </Button>
      }
      title={`Delete "${toolName}"?`}
      description="It will no longer be listed. Pending requests for it are declined. Past loans stay in your history."
      confirmLabel="Delete listing"
      onConfirm={() => void execute({ toolId })}
    />
  );
}
