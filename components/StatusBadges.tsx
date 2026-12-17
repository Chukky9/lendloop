import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  AVAILABILITY_LABELS,
  LOAN_STATUS_LABELS,
  REQUEST_STATUS_LABELS,
  TOOL_STATUS_LABELS,
} from "@/lib/labels";
import {
  AVAILABILITY,
  LOAN_STATUS,
  REQUEST_STATUS,
  TOOL_STATUS,
  type Availability,
  type LoanStatus,
  type RequestStatus,
  type ToolStatus,
} from "@/shared/constants";
import { BadgeCheck } from "lucide-react";

const TONE = {
  positive: "border-transparent bg-accent text-accent-foreground",
  neutral: "border-border bg-background text-muted-foreground",
  warning: "border-transparent bg-amber-100 text-amber-900",
  negative: "border-transparent bg-destructive/10 text-destructive",
} as const;

type Tone = keyof typeof TONE;

function ToneBadge({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <Badge variant="outline" className={cn("font-medium", TONE[tone])}>
      {children}
    </Badge>
  );
}

const AVAILABILITY_TONE: Record<Availability, Tone> = {
  [AVAILABILITY.available]: "positive",
  [AVAILABILITY.on_loan]: "warning",
};

const REQUEST_TONE: Record<RequestStatus, Tone> = {
  [REQUEST_STATUS.pending]: "warning",
  [REQUEST_STATUS.approved]: "positive",
  [REQUEST_STATUS.declined]: "negative",
  [REQUEST_STATUS.cancelled]: "neutral",
};

const LOAN_TONE: Record<LoanStatus, Tone> = {
  [LOAN_STATUS.active]: "positive",
  [LOAN_STATUS.returned]: "neutral",
};

const TOOL_TONE: Record<ToolStatus, Tone> = {
  [TOOL_STATUS.available]: "neutral",
  [TOOL_STATUS.removed]: "negative",
};

export function AvailabilityBadge({ availability }: { availability: Availability }) {
  return <ToneBadge tone={AVAILABILITY_TONE[availability]}>{AVAILABILITY_LABELS[availability]}</ToneBadge>;
}

export function RequestStatusBadge({ status }: { status: RequestStatus }) {
  return <ToneBadge tone={REQUEST_TONE[status]}>{REQUEST_STATUS_LABELS[status]}</ToneBadge>;
}

export function LoanStatusBadge({ status, isOverdue }: { status: LoanStatus; isOverdue?: boolean }) {
  if (isOverdue) return <ToneBadge tone="negative">Overdue</ToneBadge>;
  return <ToneBadge tone={LOAN_TONE[status]}>{LOAN_STATUS_LABELS[status]}</ToneBadge>;
}

export function ToolStatusBadge({ status }: { status: ToolStatus }) {
  return <ToneBadge tone={TOOL_TONE[status]}>{TOOL_STATUS_LABELS[status]}</ToneBadge>;
}

export function TrustedLenderBadge() {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
      <BadgeCheck className="size-3.5" aria-hidden="true" />
      Trusted lender
    </span>
  );
}

export function YoursBadge() {
  return <ToneBadge tone="neutral">Yours</ToneBadge>;
}
