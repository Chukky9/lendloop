"use client";

import { useRouter } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { PageHeader } from "@/components/states";
import { ToolForm } from "@/components/tools/ToolForm";
import { useAppMutation } from "@/lib/useAppMutation";

export default function NewListingPage() {
  const router = useRouter();
  const { execute, pending } = useAppMutation(api.tools.create, "Tool listed.");
  return (
    <>
      <PageHeader title="List a tool" description="Name, category, condition and a short description." />
      <ToolForm
        submitLabel="List tool"
        pending={pending}
        onSubmit={async (values) => {
          const id = await execute(values);
          if (id !== undefined) router.push("/dashboard/listings");
        }}
      />
    </>
  );
}
