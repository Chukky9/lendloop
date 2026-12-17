"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ListSkeleton, PageHeader } from "@/components/states";
import { LoanStatusBadge } from "@/components/StatusBadges";
import { AutomationActivity } from "@/components/loans/AutomationActivity";
import { MarkReturnedButton } from "@/components/loans/MarkReturnedButton";
import { formatDate, formatRelative } from "@/lib/format";
import { LOAN_STATUS } from "@/shared/constants";

/** Loan detail. Participants and admins only (loans.get enforces this). */
export default function LoanDetailPage() {
  const { loanId } = useParams<{ loanId: string }>();
  const loan = useQuery(api.loans.get, { loanId: loanId as Id<"loans"> });

  if (loan === undefined) return <ListSkeleton rows={1} label="Loading loan" />;

  return (
    <>
      <PageHeader
        title={loan.toolName}
        description="Loan details"
        actions={loan.status === LOAN_STATUS.active ? <MarkReturnedButton loanId={loan._id} /> : null}
      />
      <dl className="grid max-w-xl grid-cols-[auto_1fr] gap-x-6 gap-y-3 rounded-lg border p-4 text-sm">
        <dt className="text-muted-foreground">Status</dt>
        <dd>
          <LoanStatusBadge status={loan.status} isOverdue={loan.isOverdue} />
        </dd>
        <dt className="text-muted-foreground">Lender</dt>
        <dd>{loan.lenderName}</dd>
        <dt className="text-muted-foreground">Borrower</dt>
        <dd>{loan.borrowerName}</dd>
        <dt className="text-muted-foreground">Start</dt>
        <dd>{formatDate(loan.startDate)}</dd>
        <dt className="text-muted-foreground">Due</dt>
        <dd>{formatDate(loan.dueDate)}</dd>
        {loan.returnedAt !== null ? (
          <>
            <dt className="text-muted-foreground">Returned</dt>
            <dd>{formatRelative(loan.returnedAt)}</dd>
          </>
        ) : null}
      </dl>
      <AutomationActivity loanId={loan._id} />
      <p className="mt-6 text-sm">
        <Link href="/dashboard/requests" className="text-primary underline-offset-4 hover:underline">
          Back to my requests
        </Link>
      </p>
    </>
  );
}
