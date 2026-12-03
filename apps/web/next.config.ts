import type { NextConfig } from "next";

// Baseline security headers for both hosts (mentionful.com and betterseobuilder.com).
// A Content-Security-Policy is a separate, tested step.
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "X-Frame-Options", value: "DENY" },
];

const config: NextConfig = {
  // Engine and data packages use Node APIs (dns, crypto, pg) and run only on the server.
  serverExternalPackages: ["@seobuilder/core", "@seobuilder/platform", "cheerio", "pg", "undici"],
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default config;
