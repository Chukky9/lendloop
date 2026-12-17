import { NavLinks, type NavItem } from "@/components/NavLinks";

const ADMIN_NAV: readonly NavItem[] = [
  { href: "/admin/loans", label: "Loans" },
  { href: "/admin/listings", label: "Listings" },
  { href: "/admin/users", label: "Users" },
];

export function AdminNav() {
  return <NavLinks items={ADMIN_NAV} label="Admin sections" />;
}
