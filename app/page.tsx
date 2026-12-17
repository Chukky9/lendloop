"use client";

import Link from "next/link";
import { SignInButton } from "@clerk/nextjs";
import { Authenticated, Unauthenticated } from "convex/react";
import { Button } from "@/components/ui/button";
import { PublicToolGrid } from "@/components/tools/PublicToolGrid";
import { APP } from "@/shared/constants";

export default function HomePage() {
  return (
    <div className="flex flex-col gap-12">
      <section aria-labelledby="hero-title" className="flex flex-col items-start gap-4 py-8 sm:py-12">
        <h1 id="hero-title" className="text-4xl font-semibold tracking-tight sm:text-5xl">
          {APP.name}
        </h1>
        <p className="max-w-xl text-lg text-muted-foreground">{APP.tagline}</p>
        <Unauthenticated>
          <SignInButton mode="modal">
            <Button size="lg">Sign in to lend or borrow</Button>
          </SignInButton>
        </Unauthenticated>
        <Authenticated>
          <Button size="lg" asChild>
            <Link href="/dashboard">Go to dashboard</Link>
          </Button>
        </Authenticated>
      </section>
      <section aria-labelledby="available-title" className="flex flex-col gap-4">
        <h2 id="available-title" className="text-xl font-semibold">
          Available to borrow
        </h2>
        <PublicToolGrid />
      </section>
    </div>
  );
}
