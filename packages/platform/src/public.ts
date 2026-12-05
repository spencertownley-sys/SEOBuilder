import { createHash } from "node:crypto";
import type { PublicAuditResult } from "./audits.js";
import { one, tx } from "./db.js";
import { enqueue, getJob } from "./jobs.js";
import { RateLimitError } from "./rate-limit.js";
import { InputError, normalizeSiteUrl } from "./sites.js";

// Free audit limits: each request is up to 50 page fetches plus a PageSpeed call.
export const PUBLIC_AUDITS_PER_HOUR = Number(process.env.PUBLIC_AUDITS_PER_HOUR ?? 6);
export const MAX_QUEUED_PUBLIC_AUDITS = Number(process.env.MAX_QUEUED_PUBLIC_AUDITS ?? 25);
// Queued + running free audits one requester may have at once, so a single IP can't fill the
// global queue and lock everyone else out of the free audit.
export const MAX_ACTIVE_PUBLIC_AUDITS_PER_REQUESTER = Number(process.env.MAX_ACTIVE_PUBLIC_AUDITS_PER_REQUESTER ?? 2);

export function hashRequester(ip: string): string {
  return createHash("sha256")
    .update(`${process.env.REQUESTER_SALT ?? "seobuilder"}|${ip}`)
    .digest("hex")
    .slice(0, 32);
}

/** `ip` is the client's rate-limit bucket (ipBucket(clientIpFromHeaders(...))); only its salted hash is stored. */
export async function requestPublicAudit(rawUrl: string, ip: string): Promise<string> {
  const url = normalizeSiteUrl(rawUrl).toString();
  const requester = hashRequester(ip);
  // The checks below count rows and then insert one. Hold a per-requester transaction lock so
  // parallel requests from one visitor run them one at a time and can't all pass the per-visitor
  // caps (other visitors don't wait on it).
  return tx(async (c) => {
    await c.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`public_audit:${requester}`]);
    const recent = await one<{ n: number }>(
      "select count(*)::int as n from jobs where kind = 'public_audit' and requester_hash = $1 and created_at > now() - interval '1 hour'",
      [requester],
      c,
    );
    if ((recent?.n ?? 0) >= PUBLIC_AUDITS_PER_HOUR) throw new RateLimitError(`You've run ${PUBLIC_AUDITS_PER_HOUR} free audits in the last hour. Try again later, or sign up to save sites.`);
    const active = await one<{ n: number }>(
      "select count(*)::int as n from jobs where kind = 'public_audit' and requester_hash = $1 and status in ('queued','running')",
      [requester],
      c,
    );
    if ((active?.n ?? 0) >= MAX_ACTIVE_PUBLIC_AUDITS_PER_REQUESTER) {
      throw new RateLimitError(`You already have ${MAX_ACTIVE_PUBLIC_AUDITS_PER_REQUESTER} free audits running. Wait for one to finish, then try again.`);
    }
    const queued = await one<{ n: number }>("select count(*)::int as n from jobs where kind = 'public_audit' and status in ('queued','running')", [], c);
    if ((queued?.n ?? 0) >= MAX_QUEUED_PUBLIC_AUDITS) throw new RateLimitError("We're running a lot of audits right now. Please try again in a few minutes.");
    // Reuse a fresh report of the same URL rather than crawling it again.
    const existing = await one<{ id: string }>(
      "select id from jobs where kind = 'public_audit' and payload->>'url' = $1 and status <> 'failed' and created_at > now() - interval '10 minutes' order by created_at desc limit 1",
      [url],
      c,
    );
    if (existing) return existing.id;
    return enqueue("public_audit", { url }, { requesterHash: requester }, c);
  });
}

export type PublicReport =
  | { state: "queued" | "running"; url: string; progress: string | null; position?: number }
  | { state: "failed"; url: string; error: string }
  | { state: "done"; url: string; result: PublicAuditResult; createdAt: Date };

export async function getPublicReport(id: string): Promise<PublicReport | null> {
  const job = await getJob(id);
  if (!job || job.kind !== "public_audit") return null;
  const url = job.payload.url ?? "";
  if (job.status === "done") return { state: "done", url, result: job.result as PublicAuditResult, createdAt: job.finished_at ?? job.created_at };
  if (job.status === "failed") return { state: "failed", url, error: job.error ?? "The audit failed." };
  let position: number | undefined;
  if (job.status === "queued") {
    const ahead = await one<{ n: number }>("select count(*)::int as n from jobs where status = 'queued' and kind = 'public_audit' and created_at < $1", [job.created_at]);
    position = (ahead?.n ?? 0) + 1;
  }
  return { state: job.status, url, progress: job.progress, position };
}
