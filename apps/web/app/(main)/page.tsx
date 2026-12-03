import type { Metadata } from "next";
import Link from "next/link";
import { Messages } from "@/components/messages";
import { AuditForm } from "@/components/audit-form";
import { APP_URL, BRAND, DESCRIPTION, LANDING_URL } from "@/lib/site";

const TITLE = "Mentionful: be found by people and by AI";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  alternates: { canonical: `${APP_URL}/` },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: `${APP_URL}/`,
    siteName: BRAND,
    type: "website",
    images: [{ url: `${APP_URL}/og.jpg`, width: 1200, height: 630, alt: "Mentionful: be found by people and by AI." }],
  },
};

// Organization + WebSite + SoftwareApplication, linked by @id.
const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${APP_URL}/#organization`,
      name: BRAND,
      url: `${APP_URL}/`,
      logo: { "@type": "ImageObject", url: `${APP_URL}/icon-512.png`, width: 512, height: 512 },
      sameAs: [LANDING_URL],
    },
    {
      "@type": "WebSite",
      "@id": `${APP_URL}/#website`,
      name: BRAND,
      url: `${APP_URL}/`,
      description: DESCRIPTION,
      inLanguage: "en",
      publisher: { "@id": `${APP_URL}/#organization` },
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${APP_URL}/#app`,
      name: BRAND,
      alternateName: "Better SEO Builder",
      url: `${APP_URL}/`,
      description: DESCRIPTION,
      applicationCategory: "BusinessApplication",
      applicationSubCategory: "SEO and AI visibility audit",
      operatingSystem: "Web",
      image: `${APP_URL}/og.jpg`,
      publisher: { "@id": `${APP_URL}/#organization` },
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD", description: "Free SEO + AI visibility audit and free account" },
      featureList: [
        "Technical SEO health audit: broken links, titles, headings, redirects, sitemap and page speed",
        "AI visibility check for ChatGPT, Claude, Gemini and Perplexity",
        "Ranked, plain-English action plan with drafted fixes",
        "Weekly re-crawls, competitor comparison and AI answer tracking",
      ],
    },
  ],
};

export default async function Home({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <div className="space-y-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <section className="space-y-4">
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Be found by people and by AI.</h1>
        <p className="max-w-2xl text-lg text-slate-600">
          Paste your website and get a free audit in a minute or two: how healthy your site is for Google, how ready it is for ChatGPT, Claude,
          Perplexity and Gemini, and the ten fixes that matter most, in plain English.
        </p>
        <Messages error={error} />
        <AuditForm />
      </section>
      <section className="grid gap-4 sm:grid-cols-3">
        {[
          ["Technical Health", "Broken links, titles, headings, redirects, sitemap and page speed."],
          ["AI Visibility", "Whether AI crawlers can read you, and whether AI answers mention and cite you."],
          ["One action plan", "Every finding becomes a task with why it matters, how to fix it, and a drafted fix where possible."],
        ].map(([t, d]) => (
          <div key={t} className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold">{t}</h2>
            <p className="mt-1 text-sm text-slate-600">{d}</p>
          </div>
        ))}
      </section>
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="text-xl font-bold">Track it every week, free</h2>
        <p className="mt-2 max-w-2xl text-slate-600">
          Create an account to save your site. We re-crawl weekly, show what changed, re-check your fixes when you mark them done, compare you with
          competitors, and track what AI assistants say about you for the questions your customers ask.
        </p>
        <Link href="/signup" className="mt-4 inline-block rounded-lg bg-ink px-5 py-2.5 font-semibold text-white hover:bg-ink/90">
          Create a free account
        </Link>
      </section>
    </div>
  );
}
