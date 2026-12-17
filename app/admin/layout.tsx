import type { ReactNode } from "react";
import { RequireMember } from "@/components/AuthGates";
import { AdminNav } from "@/components/admin/AdminNav";

/** Cosmetic gate: every admin query and mutation calls requireAdmin on the server. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <RequireMember adminOnly>
      <AdminNav />
      {children}
    </RequireMember>
  );
}
