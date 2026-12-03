import { headers } from "next/headers";

// Shared facts for metadata, robots, sitemap and structured data.
export const APP_URL = (process.env.APP_URL ?? "https://mentionful.com").replace(/\/$/, "");
export const LANDING_URL = "https://betterseobuilder.com";
export const BRAND = "Mentionful";
export const TAGLINE = "Be found by people and by AI.";
export const DESCRIPTION =
  "A free SEO + AI visibility audit with a ranked, plain-English fix list, plus weekly tracking of how ChatGPT, Claude, Gemini and Perplexity talk about you.";
export const THEME_COLOR = "#14213d";

/** True when this request is for the betterseobuilder.com landing service (mirrors proxy.ts). */
export async function isLandingRequest(): Promise<boolean> {
  if (process.env.SITE_MODE === "landing") return true;
  const h = await headers();
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0]!.trim().split(":")[0]!.toLowerCase().replace(/^www\./, "");
  return host === "betterseobuilder.com";
}
