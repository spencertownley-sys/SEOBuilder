import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-4 px-4 py-16">
      <Link href="/" className="text-lg font-semibold tracking-tight">
        Mentionful<span className="text-accent">.</span>
      </Link>
      <h1 className="text-3xl font-bold tracking-tight">We couldn&apos;t find that page.</h1>
      <p className="text-slate-600">The link may be old, or the page may have moved. You can still run a free SEO + AI visibility audit from the home page.</p>
      <div className="flex gap-3">
        <Link href="/" className="rounded-lg bg-ink px-5 py-2.5 font-semibold text-white hover:bg-ink/90">
          Run a free audit
        </Link>
        <Link href="/login" className="rounded-lg border border-slate-300 px-5 py-2.5 font-semibold text-slate-700 hover:border-slate-400">
          Log in
        </Link>
      </div>
    </main>
  );
}
