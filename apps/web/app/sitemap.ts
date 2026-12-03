import type { MetadataRoute } from "next";
import { APP_URL, isLandingRequest, LANDING_URL } from "@/lib/site";

// Only canonical, indexable, 200-status URLs. Login and signup are noindex; app, report and
// audit routes are private or side-effecting.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (await isLandingRequest()) return [{ url: LANDING_URL, changeFrequency: "monthly", priority: 1 }];
  return [{ url: APP_URL, changeFrequency: "weekly", priority: 1 }];
}
