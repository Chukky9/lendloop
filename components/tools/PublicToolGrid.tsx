"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { EmptyState, ListSkeleton } from "@/components/states";
import { ToolCard, ToolGrid } from "@/components/tools/ToolCard";

/** Public list: name and category only. The query never returns owner details. */
export function PublicToolGrid() {
  const tools = useQuery(api.tools.listPublicAvailable);
  if (tools === undefined) return <ListSkeleton rows={6} label="Loading available tools" />;
  if (tools.length === 0) {
    return <EmptyState title="No tools available right now" description="Check back soon, or sign in and list one of yours." />;
  }
  return (
    <ToolGrid label="Available tools">
      {tools.map((tool) => (
        <li key={tool._id}>
          <ToolCard name={tool.name} category={tool.category} />
        </li>
      ))}
    </ToolGrid>
  );
}
