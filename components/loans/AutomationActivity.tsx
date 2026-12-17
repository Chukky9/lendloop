"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Skeleton } from "@/components/ui/skeleton";
import { automationActivityText } from "@/lib/labels";
import { formatRelative } from "@/lib/format";
import { AUTOMATION_STATUS } from "@/shared/constants";
import { cn } from "@/lib/utils";

/** Automation activity timeline for a loan, e.g. "Reminder sent 2 days ago". */
export function AutomationActivity({ loanId }: { loanId: Id<"loans"> }) {
  const activity = useQuery(api.automation.listForLoan, { loanId });
  return (
    <section aria-labelledby="automation-activity-title" className="mt-8 flex max-w-xl flex-col gap-3">
      <h2 id="automation-activity-title" className="text-lg font-semibold">
        Automation activity
      </h2>
      {activity === undefined ? (
        <div role="status" className="flex flex-col gap-2">
          <span className="sr-only">Loading automation activity…</span>
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-5 w-1/2" />
        </div>
      ) : activity.length === 0 ? (
        <p className="text-sm text-muted-foreground">No automation activity yet.</p>
      ) : (
        <ol className="flex flex-col gap-3 border-l pl-4">
          {activity.map((entry) => (
            <li key={entry._id} className="relative text-sm">
              <span
                aria-hidden="true"
                className={cn(
                  "absolute top-1.5 -left-[21px] size-2.5 rounded-full border-2 border-background",
                  entry.status === AUTOMATION_STATUS.failed ? "bg-destructive" : "bg-primary",
                )}
              />
              <p>
                {automationActivityText(entry.kind, entry.status)}{" "}
                <time dateTime={new Date(entry.createdAt).toISOString()} className="text-muted-foreground">
                  {formatRelative(entry.createdAt)}
                </time>
              </p>
              {entry.detail ? <p className="text-xs text-muted-foreground">{entry.detail}</p> : null}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
