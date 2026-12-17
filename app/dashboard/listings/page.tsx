"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { EmptyState, ListSkeleton, PageHeader } from "@/components/states";
import { AvailabilityBadge, ToolStatusBadge } from "@/components/StatusBadges";
import { DeleteToolDialog } from "@/components/tools/DeleteToolDialog";
import { ToolCard, ToolGrid } from "@/components/tools/ToolCard";
import { conditionLabel } from "@/lib/labels";
import { formatDate } from "@/lib/format";
import { TOOL_STATUS } from "@/shared/constants";

function ListToolButton() {
  return (
    <Button asChild>
      <Link href="/dashboard/listings/new">List a tool</Link>
    </Button>
  );
}

export default function MyListingsPage() {
  const tools = useQuery(api.tools.listMine);
  return (
    <>
      <PageHeader title="My listings" description="Tools you lend to the community." actions={<ListToolButton />} />
      {tools === undefined ? (
        <ListSkeleton label="Loading your listings" />
      ) : tools.length === 0 ? (
        <EmptyState title="You haven't listed any tools" description="Share a drill, a ladder or a tent with neighbours." action={<ListToolButton />} />
      ) : (
        <ToolGrid label="My listings">
          {tools.map((tool) => {
            const listed = tool.status === TOOL_STATUS.available;
            return (
              <li key={tool._id}>
                <ToolCard
                  name={tool.name}
                  category={tool.category}
                  badges={tool.availability ? <AvailabilityBadge availability={tool.availability} /> : <ToolStatusBadge status={tool.status} />}
                  footer={
                    listed ? (
                      <>
                        <Button variant="outline" size="sm" asChild>
                          <Link href={`/dashboard/listings/${tool._id}/edit`}>Edit</Link>
                        </Button>
                        <DeleteToolDialog toolId={tool._id} toolName={tool.name} />
                      </>
                    ) : null
                  }
                >
                  <p className="text-muted-foreground">Condition: {conditionLabel(tool.condition)}</p>
                  {tool.activeLoan ? <p className="mt-2">On loan until {formatDate(tool.activeLoan.dueDate)}</p> : null}
                  {tool.pendingRequestCount > 0 ? (
                    <p className="mt-2">
                      <Link href="/dashboard/incoming" className="text-primary underline-offset-4 hover:underline">
                        {tool.pendingRequestCount} pending {tool.pendingRequestCount === 1 ? "request" : "requests"}
                      </Link>
                    </p>
                  ) : null}
                </ToolCard>
              </li>
            );
          })}
        </ToolGrid>
      )}
    </>
  );
}
