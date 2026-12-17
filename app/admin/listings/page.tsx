"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, ListSkeleton, PageHeader } from "@/components/states";
import { ToolStatusBadge } from "@/components/StatusBadges";
import { RemoveListingDialog } from "@/components/admin/RemoveListingDialog";
import { categoryLabel } from "@/lib/labels";
import { formatDate } from "@/lib/format";
import { TOOL_STATUS } from "@/shared/constants";

export default function AdminListingsPage() {
  const tools = useQuery(api.admin.listTools);
  return (
    <>
      <PageHeader title="All listings" description="Remove any listing that breaks the community rules." />
      {tools === undefined ? (
        <ListSkeleton rows={3} label="Loading listings" />
      ) : tools.length === 0 ? (
        <EmptyState title="No listings yet" />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableCaption className="sr-only">All listings</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Tool</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead>Listed</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tools.map((tool) => (
                <TableRow key={tool._id}>
                  <TableCell className="font-medium">{tool.name}</TableCell>
                  <TableCell>{categoryLabel(tool.category)}</TableCell>
                  <TableCell>{tool.ownerName}</TableCell>
                  <TableCell>{formatDate(new Date(tool.createdAt).toISOString().slice(0, 10))}</TableCell>
                  <TableCell>
                    <ToolStatusBadge status={tool.status} />
                  </TableCell>
                  <TableCell className="text-right">
                    {tool.status === TOOL_STATUS.available ? <RemoveListingDialog toolId={tool._id} toolName={tool.name} /> : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
