import type { ReactNode } from "react";
import { RequireMember } from "@/components/AuthGates";
import { NavLinks, type NavItem } from "@/components/NavLinks";

const DASHBOARD_NAV: readonly NavItem[] = [
  { href: "/dashboard", label: "All tools", exact: true },
  { href: "/dashboard/listings", label: "My listings" },
  { href: "/dashboard/requests", label: "My requests" },
  { href: "/dashboard/incoming", label: "Incoming requests" },
];

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <RequireMember>
      <NavLinks items={DASHBOARD_NAV} label="Dashboard sections" />
      {children}
    </RequireMember>
  );
}
