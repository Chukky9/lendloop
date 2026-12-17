"use client";

import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/errors";

/** Shared body for the route error boundaries (error.tsx files). */
export function ErrorPanel({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-lg border px-6 py-12 text-center">
      <p className="font-medium">We couldn&apos;t load this page.</p>
      <p className="text-sm text-muted-foreground">{errorMessage(error)}</p>
      <Button variant="outline" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
