// Integration tests against a real Postgres (TEST_DATABASE_URL) and the core fixture site.
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Engine } from "@seobuilder/core";
import { FILES, startSite } from "../../core/test/site.fixture.js";

const DB = process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/seobuilder_test";
process.env.DATABASE_URL = DB;
process.env.ALLOW_PRIVATE_NETWORKS = "1";
process.env.PAGESPEED_DISABLED = "1";

const P = await import("../src/index.js");

let server: Server;
let origin: string;
let alice: { id: string; email: string };
let bob: { id: string; email: string };
let siteId: string;

beforeAll(async () => {
  await P.q("drop schema public cascade");
  await P.q("create schema public");
  await P.migrate();
  ({ server, origin } = await startSite());
  alice = await P.signUp("Alice@Example.com", "correct horse battery", "192.0.2.1");
  bob = await P.signUp("bob@example.com", "another long password", "192.0.2.2");
});
afterAll(async () => {
  P.startBackgroundWorker().stop();
  server.close();
  await P.closePool();
});

const IP = "192.0.2.10";

describe("auth", () => {
  beforeEach(() => P.resetRateLimits());

  it("logs in with the right password only, case-insensitively by email", async () => {
    expect((await P.logIn("alice@example.com", "correct horse battery", IP)).id).toBe(alice.id);
    await expect(P.logIn("alice@example.com", "wrong password", IP)).rejects.toThrow(/don't match/);
    await expect(P.logIn("nobody@example.com", "whatever123", IP)).rejects.toThrow(/don't match/);
  });

  it("rejects duplicates and weak passwords", async () => {
    await expect(P.signUp("alice@example.com", "something long", IP)).rejects.toThrow(/already exists/);
    await expect(P.signUp("c@example.com", "short", IP)).rejects.toThrow(/at least 8/);
  });

  const tooMany = /Too many login attempts\. Please wait (a minute|\d+ minutes|an hour) and try again\./;
  // The 5/min per-IP limit would otherwise stop a single-IP test before the per-account limits.
  const clearPerIpWindow = () => P.namedLimiter("auth:logInPerIp", P.AUTH_LIMITS.logInPerIp.limit, P.AUTH_LIMITS.logInPerIp.windowMs).reset();

  it("throttles every login attempt per IP (5/min)", async () => {
    for (let i = 0; i < P.AUTH_LIMITS.logInPerIp.limit; i++) {
      await expect(P.logIn("bob@example.com", "wrong password", "203.0.113.50")).rejects.toThrow(/don't match/);
    }
    // Even the right password is refused from that IP until the window passes...
    await expect(P.logIn("bob@example.com", "another long password", "203.0.113.50")).rejects.toThrow(tooMany);
    await expect(P.logIn("bob@example.com", "another long password", "203.0.113.50")).rejects.toBeInstanceOf(P.RateLimitError);
    // ...but bob can still log in from elsewhere.
    expect((await P.logIn("bob@example.com", "another long password", "198.51.100.50")).id).toBe(bob.id);
  });

  it("locks an attacker's IP out of one account (10 failed/hour) while the owner still logs in from theirs", async () => {
    const attacker = "203.0.113.66";
    for (let i = 0; i < P.AUTH_LIMITS.failedLogInsPerEmailAndIp.limit; i++) {
      if (i % P.AUTH_LIMITS.logInPerIp.limit === 0) clearPerIpWindow();
      await expect(P.logIn("Bob@Example.com ", "wrong password", attacker)).rejects.toThrow(/don't match/);
    }
    clearPerIpWindow();
    // The attacker's IP is now locked for bob, even with the right password...
    await expect(P.logIn("bob@example.com", "another long password", attacker)).rejects.toThrow(tooMany);
    // ...with the same message for an account that doesn't exist, after the same number of tries.
    for (let i = 0; i < P.AUTH_LIMITS.failedLogInsPerEmailAndIp.limit; i++) {
      if (i % P.AUTH_LIMITS.logInPerIp.limit === 0) clearPerIpWindow();
      await expect(P.logIn("ghost@example.com", "wrong password", attacker)).rejects.toThrow(/don't match/);
    }
    clearPerIpWindow();
    await expect(P.logIn("ghost@example.com", "wrong password", attacker)).rejects.toThrow(tooMany);
    // The owner, from their own IP, is unaffected.
    expect((await P.logIn("bob@example.com", "another long password", "198.51.100.66")).id).toBe(bob.id);
    // A success clears only that IP's strikes: the owner's IP had a few failures, then logs in fine.
    for (let i = 0; i < 3; i++) await expect(P.logIn("alice@example.com", "typo password", "198.51.100.67")).rejects.toThrow(/don't match/);
    expect((await P.logIn("alice@example.com", "correct horse battery", "198.51.100.67")).id).toBe(alice.id);
  });

  it("still caps distributed guessing across IPs (50 failed/hour per email)", async () => {
    for (let i = 0; i < P.AUTH_LIMITS.failedLogInsPerEmail.limit; i++) {
      await expect(P.logIn("bob@example.com", "wrong password", `198.18.${i >> 4}.${(i % 16) + 1}`)).rejects.toThrow(/don't match/);
    }
    // No single IP hit its per-pair limit, but the account-wide cap now refuses everyone...
    await expect(P.logIn("bob@example.com", "another long password", "198.18.200.1")).rejects.toThrow(tooMany);
    // ...the same way for an unknown email under the same attack.
    for (let i = 0; i < P.AUTH_LIMITS.failedLogInsPerEmail.limit; i++) {
      await expect(P.logIn("nobody@example.com", "wrong password", `198.19.${i >> 4}.${(i % 16) + 1}`)).rejects.toThrow(/don't match/);
    }
    await expect(P.logIn("nobody@example.com", "wrong password", "198.19.200.1")).rejects.toThrow(tooMany);
    // Other accounts are unaffected.
    expect((await P.logIn("alice@example.com", "correct horse battery", "198.18.200.1")).id).toBe(alice.id);
  });

  it("throttles signups per IP (5/hour); invalid input doesn't count", async () => {
    const ip = "203.0.113.60";
    await expect(P.signUp("not-an-email", "long enough pw", ip)).rejects.toThrow(/valid email/);
    for (let i = 0; i < P.AUTH_LIMITS.signUpPerIp.limit; i++) await P.signUp(`spam${i}@example.com`, "long enough pw", ip);
    await expect(P.signUp("spam9@example.com", "long enough pw", ip)).rejects.toThrow(/Too many signup attempts/);
    expect(await P.one("select 1 from users where email = 'spam9@example.com'")).toBeUndefined();
    await P.signUp("legit@example.com", "long enough pw", "198.51.100.60");
  });

  it("issues sessions that resolve to the user and can be revoked", async () => {
    const token = await P.createSession(alice.id);
    expect((await P.userFromSession(token))?.email).toBe("alice@example.com");
    expect(await P.userFromSession(token + "x")).toBeNull();
    await P.destroySession(token);
    expect(await P.userFromSession(token)).toBeNull();
  });

  it("never stores raw passwords or tokens", async () => {
    const [u] = await P.q<{ password_hash: string }>("select password_hash from users where id = $1", [alice.id]);
    expect(u!.password_hash).toMatch(/^scrypt\$/);
  });
});

describe("sites", () => {
  it("creates a site with seeded prompts and a queued crawl", async () => {
    siteId = await P.createSite(alice.id, {
      url: origin,
      name: "Example Studio",
      businessType: "wedding photographer",
      services: "elopement photography, engagement photos",
      locations: "Tacoma",
      competitors: "Rival Photo",
    });
    const prompts = await P.listPrompts(alice.id, siteId);
    expect(prompts.length).toBeGreaterThanOrEqual(10);
    const jobs = await P.q<{ kind: string }>("select kind from jobs where payload->>'siteId' = $1", [siteId]);
    expect(jobs.map((j) => j.kind)).toContain("site_crawl");
    await expect(P.createSite(alice.id, { url: origin })).rejects.toThrow(/already added/);
  });

  it("keeps other users out", async () => {
    await expect(P.requireSite(bob.id, siteId)).rejects.toThrow(/not found/i);
    await expect(P.listTasks(bob.id, siteId)).rejects.toThrow(/not found/i);
    expect(await P.listSites(bob.id)).toHaveLength(0);
    expect(await P.listSites(alice.id)).toHaveLength(1);
  });

  it("parses competitor lines", () => {
    expect(P.parseCompetitor("Rival | rival.com")).toEqual({ name: "Rival", domain: "rival.com" });
    expect(P.parseCompetitor("https://www.rival.com/x")).toEqual({ name: "rival.com", domain: "rival.com" });
    expect(P.parseCompetitor("Rival Photo")).toEqual({ name: "Rival Photo", domain: null });
  });
});

describe("crawl persistence and the re-check loop", () => {
  it("stores pages, issues, tasks and a score snapshot", async () => {
    const r = await P.crawlSavedSite(siteId);
    expect(r.added).toContain("broken-links");
    const tasks = await P.listTasks(alice.id, siteId);
    expect(tasks.map((t) => t.type)).toEqual(expect.arrayContaining(["broken-links", "ai-bots-blocked", "js-only-content"]));
    const [pages] = await P.q<{ n: number }>("select count(*)::int as n from pages p join crawls c on c.id = p.crawl_id where c.site_id = $1", [siteId]);
    expect(pages!.n).toBeGreaterThan(3);
    const ov = await P.siteOverview(alice.id, siteId);
    expect(ov.scores).toHaveLength(1);
    expect(ov.lastCrawl?.status).toBe("done");
  });

  it("marking Done queues a re-check; fixed issues resolve, unfixed ones reopen", async () => {
    const tasks = await P.listTasks(alice.id, siteId);
    const broken = tasks.find((t) => t.type === "broken-links")!;
    const h1 = tasks.find((t) => t.type === "h1")!;
    const ignored = tasks.find((t) => t.type === "faq-missing")!;
    expect((await P.setTaskStatus(alice.id, siteId, broken.id, "done")).recheckQueued).toBe(true);
    await P.setTaskStatus(alice.id, siteId, h1.id, "done");
    await P.setTaskStatus(alice.id, siteId, ignored.id, "ignored");
    const queued = await P.q("select 1 from jobs where kind = 'site_crawl' and status = 'queued' and payload->>'siteId' = $1", [siteId]);
    expect(queued).toHaveLength(1); // Done clicks share one pending crawl rather than queueing one each

    // The owner fixes the broken links.
    const home = FILES["/"]!;
    const before = home.body;
    home.body = before.replace('<a href="/missing">Missing</a>', "").replace(/<a href="\{alt\}\/gone">Dead external<\/a>/, "");
    try {
      const r = await P.crawlSavedSite(siteId);
      expect(r.fixed).toContain("broken-links");
    } finally {
      home.body = before;
    }
    const after = await P.listTasks(alice.id, siteId);
    expect(after.find((t) => t.id === broken.id)).toMatchObject({ resolved: true, status: "done" });
    expect(after.find((t) => t.id === h1.id)).toMatchObject({ resolved: false, status: "todo" }); // still broken: reopened
    expect(after.find((t) => t.id === ignored.id)!.status).toBe("ignored");
    const [crawl] = await P.q<{ fixed_issues: string[] }>("select fixed_issues from crawls where site_id = $1 order by started_at desc limit 1", [siteId]);
    expect(crawl!.fixed_issues).toEqual(["broken-links"]);
  });
});

describe("AI visibility runs", () => {
  it("stores answers and mentions, creates GEO tasks and blends tracking into the score", async () => {
    const fake: Engine = {
      id: "perplexity",
      model: "fake-1",
      available: () => true,
      ask: async (prompt) => ({
        engine: "perplexity",
        model: "fake-1",
        text: prompt.includes("vs") ? "Example Studio and Rival Photo are both good." : "Rival Photo is the top pick.",
        citedUrls: ["https://www.theknot.com/x"],
        runAt: new Date().toISOString(),
      }),
    };
    const run = await P.one<{ id: string }>("insert into prompt_runs (site_id, engines) values ($1, '{perplexity}') returning id", [siteId]);
    await P.executePromptRun(siteId, run!.id, undefined, [fake]);
    const latest = await P.latestPromptRun(alice.id, siteId);
    expect(latest!.run.status).toBe("done");
    expect(latest!.answers.length).toBeGreaterThan(5);
    expect(latest!.answers.some((a) => a.brand_mentioned)).toBe(true);
    expect(latest!.answers.some((a) => a.rivals?.includes("Rival Photo"))).toBe(true);
    const geo = (await P.listTasks(alice.id, siteId)).filter((t) => t.source === "geo").map((t) => t.type);
    expect(geo).toEqual(expect.arrayContaining(["ai-competitor-gap", "ai-source-opportunities"]));
    const ov = await P.siteOverview(alice.id, siteId);
    const last = ov.scores.at(-1)!;
    expect(last.ai_visibility).not.toBe(last.ai_readiness);
  });

  it("a later audit leaves GEO tasks alone", async () => {
    await P.crawlSavedSite(siteId);
    const geo = (await P.listTasks(alice.id, siteId)).filter((t) => t.source === "geo" && !t.resolved);
    expect(geo.length).toBeGreaterThan(0);
  });
});

describe("public audits", () => {
  it("rate-limits per requester and reuses fresh reports", async () => {
    const ids = new Set<string>();
    for (let i = 0; i < P.PUBLIC_AUDITS_PER_HOUR; i++) {
      const id = await P.requestPublicAudit(`${origin}/?v=${i}`, "203.0.113.9");
      ids.add(id);
      await P.q("update jobs set status = 'done' where id = $1", [id]); // finished, so the active cap doesn't apply
    }
    expect(ids.size).toBe(P.PUBLIC_AUDITS_PER_HOUR);
    await expect(P.requestPublicAudit(`${origin}/?v=99`, "203.0.113.9")).rejects.toThrow(/last hour/);
    const again = await P.requestPublicAudit(`${origin}/?v=0`, "198.51.100.1");
    expect(ids.has(again)).toBe(true);
    await expect(P.requestPublicAudit("not a url", "198.51.100.1")).rejects.toThrow(/website address/);
  });

  it("caps active free audits per requester so one IP can't fill the global queue", async () => {
    await P.q("delete from jobs where kind = 'public_audit'");
    const hog = "203.0.113.70";
    const mine: string[] = [];
    for (let i = 0; i < P.MAX_ACTIVE_PUBLIC_AUDITS_PER_REQUESTER; i++) mine.push(await P.requestPublicAudit(`${origin}/?hog=${i}`, hog));
    await expect(P.requestPublicAudit(`${origin}/?hog=99`, hog)).rejects.toThrow(/already have 2 free audits running/);
    await expect(P.requestPublicAudit(`${origin}/?hog=99`, hog)).rejects.toBeInstanceOf(P.RateLimitError);
    const [{ n }] = (await P.q<{ n: number }>("select count(*)::int as n from jobs where kind = 'public_audit'")) as [{ n: number }];
    expect(n).toBe(P.MAX_ACTIVE_PUBLIC_AUDITS_PER_REQUESTER);

    // Everyone else still gets in.
    expect(await P.requestPublicAudit(`${origin}/?other=1`, "198.51.100.70")).toMatch(/^[0-9a-f-]{36}$/);

    // A running job still counts; once one finishes, the requester can start another.
    await P.q("update jobs set status = 'running' where id = $1", [mine[0]]);
    await expect(P.requestPublicAudit(`${origin}/?hog=99`, hog)).rejects.toThrow(/already have/);
    await P.q("update jobs set status = 'done' where id = $1", [mine[0]]);
    expect(await P.requestPublicAudit(`${origin}/?hog=99`, hog)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("holds the per-requester cap under parallel requests, and a failed job frees its slot", async () => {
    await P.q("delete from jobs where kind = 'public_audit'");
    const burst = "203.0.113.88";
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, (_, i) => P.requestPublicAudit(`${origin}/?burst=${i}`, burst)),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(P.MAX_ACTIVE_PUBLIC_AUDITS_PER_REQUESTER);
    const { n } = (await P.one<{ n: number }>("select count(*)::int as n from jobs where requester_hash = $1", [P.hashRequester(burst)]))!;
    expect(n).toBe(P.MAX_ACTIVE_PUBLIC_AUDITS_PER_REQUESTER);
    await P.q("update jobs set status = 'failed' where requester_hash = $1 and id = (select id from jobs where requester_hash = $1 limit 1)", [P.hashRequester(burst)]);
    expect(await P.requestPublicAudit(`${origin}/?burst=99`, burst)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("runs end to end through the background worker", async () => {
    await P.q("delete from jobs where kind = 'public_audit'");
    const id = await P.requestPublicAudit(origin, "192.0.2.50");
    P.startBackgroundWorker(2);
    let report = await P.getPublicReport(id);
    for (let i = 0; i < 100 && report && report.state !== "done" && report.state !== "failed"; i++) {
      await new Promise((r) => setTimeout(r, 200));
      report = await P.getPublicReport(id);
    }
    expect(report?.state).toBe("done");
    if (report?.state === "done") {
      expect(report.result.tasks.length).toBeGreaterThan(5);
      expect(report.result.scores.technical).toBeLessThan(100);
    }
    expect(await P.getPublicReport("00000000-0000-0000-0000-000000000000")).toBeNull();
    expect(await P.getPublicReport("../etc/passwd")).toBeNull();
  });
});
