"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, ListSkeleton, PageHeader } from "@/components/states";
import { LoanStatusBadge } from "@/components/StatusBadges";
import { formatDate } from "@/lib/format";
import { LOAN_STATUS_LABELS } from "@/lib/labels";
import { LOAN_STATUSES, type LoanStatus } from "@/shared/constants";

const ALL = "all";

export default function AdminLoansPage() {
  const [status, setStatus] = useState<LoanStatus | undefined>(undefined);
  const loans = useQuery(api.admin.listLoans, { status });

  return (
    <>
      <PageHeader title="All loans" description="Every loan in the community, newest first." />
      <div className="mb-4 flex items-center gap-2">
        <Label htmlFor="loan-status-filter">Status</Label>
        <Select value={status ?? ALL} onValueChange={(v) => setStatus(v === ALL ? undefined : (v as LoanStatus))}>
          <SelectTrigger id="loan-status-filter" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All</SelectItem>
            {LOAN_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {LOAN_STATUS_LABELS[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {loans === undefined ? (
        <ListSkeleton rows={3} label="Loading loans" />
      ) : loans.length === 0 ? (
        <EmptyState title="No loans found" />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableCaption className="sr-only">All loans</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Tool</TableHead>
                <TableHead>Lender</TableHead>
                <TableHead>Borrower</TableHead>
                <TableHead>Start</TableHead>
                <TableHead>Due</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Reminders</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loans.map((loan) => (
                <TableRow key={loan._id}>
                  <TableCell className="font-medium">{loan.toolName}</TableCell>
                  <TableCell>{loan.lenderName}</TableCell>
                  <TableCell>{loan.borrowerName}</TableCell>
                  <TableCell>{formatDate(loan.startDate)}</TableCell>
                  <TableCell>{formatDate(loan.dueDate)}</TableCell>
                  <TableCell>
                    <LoanStatusBadge status={loan.status} isOverdue={loan.isOverdue} />
                  </TableCell>
                  <TableCell className="text-right">{loan.reminderCount}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
