"use client";

import Link from "next/link";
import { SignInButton, UserButton } from "@clerk/nextjs";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { APP, ROLE } from "@/shared/constants";

function AdminLink() {
  const me = useQuery(api.users.me);
  // Cosmetic only: admin pages and functions enforce the role on the server.
  if (me?.role !== ROLE.admin) return null;
  return (
    <Link href="/admin/loans" className="text-sm text-muted-foreground hover:text-foreground">
      Admin
    </Link>
  );
}

export function SiteHeader() {
  return (
    <header className="border-b">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4">
        <Link href="/" className="text-lg font-semibold tracking-tight">
          {APP.name}
        </Link>
        <div className="flex items-center gap-4">
          <AuthLoading>
            <span className="sr-only">Checking sign-in…</span>
          </AuthLoading>
          <Authenticated>
            <Link href="/dashboard" className="text-sm text-muted-foreground hover:text-foreground">
              Dashboard
            </Link>
            <AdminLink />
            <UserButton />
          </Authenticated>
          <Unauthenticated>
            <SignInButton mode="modal">
              <Button size="sm">Sign in</Button>
            </SignInButton>
          </Unauthenticated>
        </div>
      </div>
    </header>
  );
}
