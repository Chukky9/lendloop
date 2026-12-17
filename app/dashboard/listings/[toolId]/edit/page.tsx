"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import { EmptyState, ListSkeleton, PageHeader } from "@/components/states";
import { ToolForm } from "@/components/tools/ToolForm";
import { useAppMutation } from "@/lib/useAppMutation";

function BackToListings() {
  return (
    <Link href="/dashboard/listings" className="text-sm text-primary underline-offset-4 hover:underline">
      Back to my listings
    </Link>
  );
}

function EditToolForm({ toolId }: { toolId: Id<"tools"> }) {
  const router = useRouter();
  // getForEdit throws FORBIDDEN for non-owners; the boundary around this renders it inline.
  const tool = useQuery(api.tools.getForEdit, { toolId });
  const { execute, pending } = useAppMutation(api.tools.update, "Listing updated.");

  if (tool === undefined) return <ListSkeleton rows={1} label="Loading listing" />;
  return (
    <ToolForm
      initial={{ name: tool.name, category: tool.category, condition: tool.condition, description: tool.description }}
      submitLabel="Save changes"
      pending={pending}
      onSubmit={async (values) => {
        const ok = await execute({ toolId, ...values });
        if (ok !== undefined) router.push("/dashboard/listings");
      }}
    />
  );
}

export default function EditListingPage() {
  const { toolId } = useParams<{ toolId: string }>();
  return (
    <>
      <PageHeader title="Edit listing" />
      <AppErrorBoundary
        key={toolId}
        handle={{
          FORBIDDEN: (
            <EmptyState
              title="You can only edit your own listings"
              description="This tool belongs to someone else."
              action={<BackToListings />}
            />
          ),
          NOT_FOUND: (
            <EmptyState title="Listing not found" description="It may have been removed." action={<BackToListings />} />
          ),
        }}
      >
        <EditToolForm toolId={toolId as Id<"tools">} />
      </AppErrorBoundary>
    </>
  );
}
