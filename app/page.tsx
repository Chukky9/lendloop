import { APP } from "@/shared/constants";

// Placeholder for the public landing page, which is built in phase C4.
export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col items-center justify-center gap-2 px-4 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">{APP.name}</h1>
      <p className="text-muted-foreground">{APP.tagline}</p>
    </main>
  );
}
