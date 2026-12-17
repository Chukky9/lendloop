"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { EmptyState, ListSkeleton, PageHeader } from "@/components/states";
import { RequestStatusBadge, TrustedLenderBadge } from "@/components/StatusBadges";
import { ApproveDeclineButtons } from "@/components/requests/RequestActions";
import { LoanRow } from "@/components/loans/LoanRow";
import { formatDateRange } from "@/lib/format";
import { LOAN_STATUS, RECIPIENT_ROLE, REQUEST_STATUS } from "@/shared/constants";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const id = `section-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

export default function IncomingRequestsPage() {
  const requests = useQuery(api.borrowRequests.listIncoming, {});
  // Lender-only active loans come from their own indexed query (loans.by_lender_status).
  const lending = useQuery(api.loans.listMine, { role: RECIPIENT_ROLE.lender, status: LOAN_STATUS.active });
  // Splits one caller-scoped, server-capped list into sections for display.
  const pending = requests?.filter((r) => r.status === REQUEST_STATUS.pending);
  const decided = requests?.filter((r) => r.status !== REQUEST_STATUS.pending);

  return (
    <div className="flex flex-col gap-10">
      <PageHeader title="Incoming requests" description="Requests to borrow your tools, and your tools currently out on loan." />

      <Section title="Waiting for you">
        {pending === undefined ? (
          <ListSkeleton rows={2} label="Loading requests" />
        ) : pending.length === 0 ? (
          <EmptyState title="No pending requests" description="New requests on your tools show up here." />
        ) : (
          <ul aria-label="Pending requests" className="flex flex-col gap-3">
            {pending.map((r) => (
              <li key={r._id} className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-col gap-1">
                  <h3 className="font-medium">{r.toolName}</h3>
                  <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    <span>
                      {r.borrowerName} · {formatDateRange(r.startDate, r.endDate)}
                    </span>
                    {r.borrowerIsTrusted ? <TrustedLenderBadge /> : null}
                  </p>
                  {r.message ? <p className="text-sm">&ldquo;{r.message}&rdquo;</p> : null}
                </div>
                <div className="flex gap-2">
                  <ApproveDeclineButtons requestId={r._id} toolName={r.toolName} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Out on loan">
        {lending === undefined ? (
          <ListSkeleton rows={2} label="Loading loans" />
        ) : lending.length === 0 ? (
          <EmptyState title="None of your tools are on loan" />
        ) : (
          <ul aria-label="Your tools on loan" className="flex flex-col gap-3">
            {lending.map((loan) => (
              <LoanRow key={loan._id} loan={loan} party={`Borrowed by ${loan.borrowerName}`} />
            ))}
          </ul>
        )}
      </Section>

      <Section title="Past requests">
        {decided === undefined ? (
          <ListSkeleton rows={2} label="Loading past requests" />
        ) : decided.length === 0 ? (
          <EmptyState title="No past requests" />
        ) : (
          <ul aria-label="Past requests" className="flex flex-col gap-2">
            {decided.map((r) => (
              <li key={r._id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 text-sm">
                <span>
                  <span className="font-medium">{r.toolName}</span>
                  <span className="text-muted-foreground"> · {r.borrowerName} · {formatDateRange(r.startDate, r.endDate)}</span>
                </span>
                <RequestStatusBadge status={r.status} />
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
