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

export function CancelRequestButton({ requestId }: { requestId: Id<"borrowRequests"> }) {
  const { execute, pending } = useAppMutation(api.borrowRequests.cancel, "Request cancelled.");
  return (
    <Button variant="outline" size="sm" disabled={pending} onClick={() => void execute({ requestId })}>
      Cancel request
    </Button>
  );
}

export function ApproveDeclineButtons({ requestId, toolName }: { requestId: Id<"borrowRequests">; toolName: string }) {
  const approve = useAppMutation(api.borrowRequests.approve, "Request approved. The loan is active.");
  const decline = useAppMutation(api.borrowRequests.decline, "Request declined.");
  const [reason, setReason] = useState("");
  const busy = approve.pending || decline.pending;
  return (
    <>
      <Button size="sm" disabled={busy} onClick={() => void approve.execute({ requestId })}>
        Approve
      </Button>
      <ConfirmDialog
        trigger={
          <Button variant="outline" size="sm" disabled={busy}>
            Decline
          </Button>
        }
        title={`Decline request for ${toolName}?`}
        description="The borrower will be notified."
        confirmLabel="Decline"
        onConfirm={() => void decline.execute({ requestId, reason: reason.trim() || undefined })}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor={`decline-reason-${requestId}`}>Reason (optional)</Label>
          <Textarea
            id={`decline-reason-${requestId}`}
            rows={2}
            maxLength={LIMITS.requestMessage.max}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      </ConfirmDialog>
    </>
  );
}
