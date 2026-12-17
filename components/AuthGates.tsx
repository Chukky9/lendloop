"use client";

import type { ReactNode } from "react";
import { SignInButton } from "@clerk/nextjs";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { ListSkeleton } from "@/components/states";
import { ROLE } from "@/shared/constants";

/**
 * UX gates only. They decide what to render; every Convex function still
 * enforces authentication and roles on the server.
 */

function SignInPrompt() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
      <h1 className="text-xl font-semibold">Sign in to continue</h1>
      <p className="text-sm text-muted-foreground">You need an account to lend or borrow tools.</p>
      <SignInButton mode="modal">
        <Button>Sign in to lend or borrow</Button>
      </SignInButton>
    </div>
  );
}

/** Waits for Convex auth and the caller's user row (created by EnsureUser). */
function MemberReady({ children, adminOnly }: { children: ReactNode; adminOnly: boolean }) {
  const me = useQuery(api.users.me);
  if (me === undefined || me === null) {
    return <ListSkeleton label="Setting up your account" />;
  }
  if (adminOnly && me.role !== ROLE.admin) {
    return (
      <div role="alert" className="mx-auto max-w-md py-16 text-center">
        <h1 className="text-xl font-semibold">Admins only</h1>
        <p className="mt-2 text-sm text-muted-foreground">You don&apos;t have access to this page.</p>
      </div>
    );
  }
  return <>{children}</>;
}

export function RequireMember({ children, adminOnly = false }: { children: ReactNode; adminOnly?: boolean }) {
  return (
    <>
      <AuthLoading>
        <ListSkeleton label="Checking sign-in" />
      </AuthLoading>
      <Unauthenticated>
        <SignInPrompt />
      </Unauthenticated>
      <Authenticated>
        <MemberReady adminOnly={adminOnly}>{children}</MemberReady>
      </Authenticated>
    </>
  );
}
