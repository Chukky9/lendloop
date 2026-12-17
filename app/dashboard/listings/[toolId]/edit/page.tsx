"use client";

import { useParams, useRouter } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ListSkeleton, PageHeader } from "@/components/states";
import { ToolForm } from "@/components/tools/ToolForm";
import { useAppMutation } from "@/lib/useAppMutation";

export default function EditListingPage() {
  const router = useRouter();
  const { toolId } = useParams<{ toolId: string }>();
  const id = toolId as Id<"tools">;
  // getForEdit throws FORBIDDEN for non-owners; the error boundary shows it.
  const tool = useQuery(api.tools.getForEdit, { toolId: id });
  const { execute, pending } = useAppMutation(api.tools.update, "Listing updated.");

  return (
    <>
      <PageHeader title="Edit listing" />
      {tool === undefined ? (
        <ListSkeleton rows={1} label="Loading listing" />
      ) : (
        <ToolForm
          initial={{ name: tool.name, category: tool.category, condition: tool.condition, description: tool.description }}
          submitLabel="Save changes"
          pending={pending}
          onSubmit={async (values) => {
            const ok = await execute({ toolId: id, ...values });
            if (ok !== undefined) router.push("/dashboard/listings");
          }}
        />
      )}
    </>
  );
}
