import type { MetadataRoute } from "next";
import { APP_URL, isLandingRequest, LANDING_URL } from "@/lib/site";

// Same rules for both hosts: everything public is crawlable, AI crawlers included (an AI
// visibility product should be as visible to AI assistants as possible). Private and
// side-effecting routes stay out: /audit?url= starts a crawl, /report/ is per-visitor.
const DISALLOW = ["/app/", "/api/", "/report/", "/audit"];
const AI_BOTS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "PerplexityBot",
  "Google-Extended",
  "Applebot-Extended",
  "CCBot",
  "Bytespider",
  "meta-externalagent",
];

export const dynamic = "force-dynamic";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const origin = (await isLandingRequest()) ? LANDING_URL : APP_URL;
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: DISALLOW },
      { userAgent: AI_BOTS, allow: "/", disallow: DISALLOW },
    ],
    sitemap: `${origin}/sitemap.xml`,
  };
}
