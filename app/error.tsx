"use client";

import { ErrorPanel } from "@/components/ErrorPanel";

/** Root error boundary; dashboard and admin re-export it so their nav stays visible. */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorPanel error={error} reset={reset} />;
}
