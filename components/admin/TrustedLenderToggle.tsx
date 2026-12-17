"use client";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Switch } from "@/components/ui/switch";
import { useAppMutation } from "@/lib/useAppMutation";

export function TrustedLenderToggle({ userId, userName, trusted }: { userId: Id<"users">; userName: string; trusted: boolean }) {
  const { execute, pending } = useAppMutation(api.users.adminSetTrustedLender, "Trusted lender updated.");
  return (
    <Switch
      checked={trusted}
      disabled={pending}
      aria-label={`Trusted lender: ${userName}`}
      onCheckedChange={(checked) => void execute({ userId, trusted: checked })}
    />
  );
}
