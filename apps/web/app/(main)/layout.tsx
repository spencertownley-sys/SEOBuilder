import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { logOutAction } from "@/app/actions";
import { currentUser } from "@/lib/session";
import { BRAND, DESCRIPTION, THEME_COLOR } from "@/lib/site";

const OG_IMAGE = { url: "/og.jpg", width: 1200, height: 630, alt: "Mentionful: be found by people and by AI." };

export const metadata: Metadata = {
  title: { default: "Mentionful: be found by people and by AI", template: "%s · Mentionful" },
  description: DESCRIPTION,
  applicationName: BRAND,
  openGraph: { siteName: BRAND, type: "website", images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", images: [OG_IMAGE.url] },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "32x32" },
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    apple: { url: "/apple-touch-icon.png", sizes: "180x180" },
  },
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = { themeColor: THEME_COLOR };

export default async function MainLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser().catch(() => null);
  return (
    <>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4">
          <Link href={user ? "/app" : "/"} className="text-lg font-semibold tracking-tight">
            Mentionful<span className="text-accent">.</span>
          </Link>
          <nav className="flex items-center gap-4 text-sm">
            {user ? (
              <>
                <Link href="/app" className="font-medium text-slate-700 hover:text-ink">
                  Sites
                </Link>
                <span className="hidden text-slate-400 sm:inline">{user.email}</span>
                <form action={logOutAction}>
                  <button type="submit" className="text-slate-600 hover:text-ink">
                    Log out
                  </button>
                </form>
              </>
            ) : (
              <>
                <Link href="/login" className="text-slate-700 hover:text-ink">
                  Log in
                </Link>
                <Link href="/signup" className="rounded-lg bg-ink px-3 py-1.5 font-semibold text-white hover:bg-ink/90">
                  Sign up free
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-10">{children}</main>
      <footer className="mx-auto max-w-5xl px-4 pb-10 text-xs text-slate-400">
        Mentionful · Scores and impact are estimates, not guarantees of rankings or AI citations. Our crawler identifies as SEOBuilderBot and obeys robots.txt.
      </footer>
    </>
  );
}
