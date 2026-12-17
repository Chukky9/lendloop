"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { EmptyState, ListSkeleton, PageHeader } from "@/components/states";
import { AvailabilityBadge, TrustedLenderBadge, YoursBadge } from "@/components/StatusBadges";
import { BorrowRequestDialog } from "@/components/requests/BorrowRequestDialog";
import { CategoryFilter } from "@/components/tools/CategoryFilter";
import { ToolCard, ToolGrid } from "@/components/tools/ToolCard";
import { categoryLabel, conditionLabel } from "@/lib/labels";
import { AVAILABILITY, type ToolCategory } from "@/shared/constants";

export default function AllToolsPage() {
  const [category, setCategory] = useState<ToolCategory | undefined>(undefined);
  // The category filter runs on the server through tools.by_status_category.
  const tools = useQuery(api.tools.listForMembers, { category });

  return (
    <>
      <PageHeader title="All tools" description="Everything listed by your neighbours." />
      <CategoryFilter value={category} onChange={setCategory} />
      {tools === undefined ? (
        <ListSkeleton rows={6} label="Loading tools" />
      ) : tools.length === 0 ? (
        <EmptyState
          title={category ? `No ${categoryLabel(category).toLowerCase()} tools yet` : "No tools listed yet"}
          description="Be the first: list a tool from My listings."
        />
      ) : (
        <ToolGrid label="Tools">
          {tools.map((tool) => (
            <li key={tool._id}>
              <ToolCard
                name={tool.name}
                category={tool.category}
                badges={
                  <>
                    {tool.isOwn ? <YoursBadge /> : null}
                    <AvailabilityBadge availability={tool.availability} />
                  </>
                }
                footer={
                  tool.isOwn ? null : (
                    <BorrowRequestDialog
                      toolId={tool._id}
                      toolName={tool.name}
                      onLoan={tool.availability === AVAILABILITY.on_loan}
                    />
                  )
                }
              >
                <p className="text-muted-foreground">Condition: {conditionLabel(tool.condition)}</p>
                {tool.description ? <p className="mt-2 line-clamp-3">{tool.description}</p> : null}
                <p className="mt-3 flex flex-wrap items-center gap-2 text-muted-foreground">
                  <span>Lent by {tool.isOwn ? "you" : tool.ownerName}</span>
                  {tool.ownerIsTrusted ? <TrustedLenderBadge /> : null}
                </p>
              </ToolCard>
            </li>
          ))}
        </ToolGrid>
      )}
    </>
  );
}
