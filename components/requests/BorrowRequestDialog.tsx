"use client";

import { useId, useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { todayUtc } from "@/lib/format";
import { useAppMutation } from "@/lib/useAppMutation";
import { LIMITS } from "@/shared/constants";

function rangeError(start: string, end: string): string | null {
  if (!start || !end) return "Choose a start and end date.";
  if (end < start) return "The end date must be on or after the start date.";
  return null;
}

/** Date range + optional message. The server re-validates dates and the request rules. */
export function BorrowRequestDialog({ toolId, toolName, onLoan }: { toolId: Id<"tools">; toolName: string; onLoan: boolean }) {
  const today = todayUtc();
  const fieldId = useId();
  const startId = `${fieldId}-start`;
  const endId = `${fieldId}-end`;
  const messageId = `${fieldId}-message`;
  const errorId = `${fieldId}-range-error`;
  const [open, setOpen] = useState(false);
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [message, setMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const { execute, pending } = useAppMutation(api.borrowRequests.create, "Request sent to the owner.");
  const error = submitted ? rangeError(startDate, endDate) : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (rangeError(startDate, endDate) !== null) return;
    const id = await execute({ toolId, startDate, endDate, message: message.trim() || undefined });
    if (id !== undefined) {
      setOpen(false);
      setMessage("");
      setSubmitted(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">Request to borrow</Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Borrow {toolName}</DialogTitle>
            <DialogDescription>
              Pick the dates you need it (up to {LIMITS.maxBorrowDays} days).
              {onLoan ? " It is on loan right now, so the owner can approve once it is returned." : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor={startId}>Start date</Label>
              <Input
                id={startId}
                type="date"
                min={today}
                value={startDate}
                required
                aria-invalid={error !== null}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={endId}>End date</Label>
              <Input
                id={endId}
                type="date"
                min={startDate || today}
                value={endDate}
                required
                aria-invalid={error !== null}
                aria-describedby={error ? errorId : undefined}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
          </div>
          {error ? (
            <p id={errorId} role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex flex-col gap-2">
            <Label htmlFor={messageId}>Message (optional)</Label>
            <Textarea
              id={messageId}
              rows={3}
              maxLength={LIMITS.requestMessage.max}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Sending…" : "Send request"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
