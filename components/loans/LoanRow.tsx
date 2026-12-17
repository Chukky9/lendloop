import Link from "next/link";
import type { Id } from "@/convex/_generated/dataModel";
import { LoanStatusBadge } from "@/components/StatusBadges";
import { MarkReturnedButton } from "@/components/loans/MarkReturnedButton";
import { formatDateRange } from "@/lib/format";
import { LOAN_STATUS, type LoanStatus } from "@/shared/constants";

export interface LoanRowData {
  _id: Id<"loans">;
  toolName: string;
  startDate: string;
  dueDate: string;
  status: LoanStatus;
  isOverdue: boolean;
}

/** One loan line with status, dates, detail link and Mark returned while active. */
export function LoanRow({ loan, party }: { loan: LoanRowData; party: string }) {
  return (
    <li className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-medium">{loan.toolName}</h3>
          <LoanStatusBadge status={loan.status} isOverdue={loan.isOverdue} />
        </div>
        <p className="text-sm text-muted-foreground">
          {party} · {formatDateRange(loan.startDate, loan.dueDate)}
        </p>
      </div>
      <div className="flex gap-2">
        {loan.status === LOAN_STATUS.active ? <MarkReturnedButton loanId={loan._id} /> : null}
        <Link href={`/dashboard/loans/${loan._id}`} className="self-center text-sm text-primary underline-offset-4 hover:underline">
          View loan
        </Link>
      </div>
    </li>
  );
}
