// Runs once when the Node server starts: apply migrations, then start the background worker
// (crawls, AI prompt runs, competitor audits, weekly scheduling).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NODE_ENV === "production") {
    // Either of these weakens the crawler's SSRF guard (see packages/core/src/crawl/fetcher.ts).
    if (process.env.ALLOW_PRIVATE_NETWORKS === "1")
      console.warn("[security] WARNING: ALLOW_PRIVATE_NETWORKS=1 disables the crawler's SSRF guard. Unset it in production.");
    if (process.env.HTTPS_PROXY || process.env.https_proxy)
      console.warn("[security] WARNING: HTTPS_PROXY is set, so the crawler skips its connection-time DNS pinning. Unset it in production.");
  }
  if (!process.env.DATABASE_URL) return;
  const { migrate, startBackgroundWorker } = await import("@seobuilder/platform");
  const applied = await migrate();
  if (applied.length) console.log(`[db] applied migrations: ${applied.join(", ")}`);
  if (process.env.DISABLE_WORKER !== "1") startBackgroundWorker();
}
