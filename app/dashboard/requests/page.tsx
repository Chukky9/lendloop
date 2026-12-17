"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { EmptyState, ListSkeleton, PageHeader } from "@/components/states";
import { LoanStatusBadge, RequestStatusBadge } from "@/components/StatusBadges";
import { CancelRequestButton } from "@/components/requests/RequestActions";
import { MarkReturnedButton } from "@/components/loans/MarkReturnedButton";
import { formatDate, formatDateRange } from "@/lib/format";
import { LOAN_STATUS, REQUEST_STATUS } from "@/shared/constants";

export default function MyRequestsPage() {
  const requests = useQuery(api.borrowRequests.listMine);
  return (
    <>
      <PageHeader title="My requests" description="Tools you asked to borrow." />
      {requests === undefined ? (
        <ListSkeleton label="Loading your requests" />
      ) : requests.length === 0 ? (
        <EmptyState
          title="No requests yet"
          description="Find something you need in All tools and request to borrow it."
          action={
            <Link href="/dashboard" className="text-sm text-primary underline-offset-4 hover:underline">
              Browse tools
            </Link>
          }
        />
      ) : (
        <ul aria-label="My requests" className="flex flex-col gap-3">
          {requests.map((r) => (
            <li key={r._id} className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-medium">{r.toolName}</h2>
                  <RequestStatusBadge status={r.status} />
                  {r.loan ? <LoanStatusBadge status={r.loan.status} /> : null}
                </div>
                <p className="text-sm text-muted-foreground">
                  From {r.lenderName} · {formatDateRange(r.startDate, r.endDate)}
                </p>
                {r.loan && r.loan.status === LOAN_STATUS.active ? (
                  <p className="text-sm">Due back {formatDate(r.loan.dueDate)}</p>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {r.status === REQUEST_STATUS.pending ? <CancelRequestButton requestId={r._id} /> : null}
                {r.loan && r.loan.status === LOAN_STATUS.active ? <MarkReturnedButton loanId={r.loan._id} /> : null}
                {r.loan ? (
                  <Link href={`/dashboard/loans/${r.loan._id}`} className="text-sm text-primary underline-offset-4 hover:underline">
                    View loan
                  </Link>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
