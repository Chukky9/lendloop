"use client";

import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAppMutation } from "@/lib/useAppMutation";
import { LIMITS } from "@/shared/constants";

export function RemoveListingDialog({ toolId, toolName }: { toolId: Id<"tools">; toolName: string }) {
  const { execute, pending } = useAppMutation(api.tools.adminRemove, "Listing removed.");
  const [reason, setReason] = useState("");
  return (
    <ConfirmDialog
      trigger={
        <Button variant="outline" size="sm" disabled={pending}>
          Remove
        </Button>
      }
      title={`Remove "${toolName}"?`}
      description="The listing is hidden from everyone and pending requests are declined."
      confirmLabel="Remove listing"
      onConfirm={() => void execute({ toolId, reason: reason.trim() || undefined })}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor={`remove-reason-${toolId}`}>Reason (optional)</Label>
        <Textarea
          id={`remove-reason-${toolId}`}
          rows={2}
          maxLength={LIMITS.requestMessage.max}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
    </ConfirmDialog>
  );
}
