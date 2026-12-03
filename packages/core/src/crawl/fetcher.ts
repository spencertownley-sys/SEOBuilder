import { lookup as dnsLookup } from "node:dns";
import { lookup } from "node:dns/promises";
import { isIP, type LookupFunction } from "node:net";
import { Agent, EnvHttpProxyAgent, fetch, type Dispatcher } from "undici";

export const USER_AGENT = "SEOBuilderBot/0.1 (+https://github.com/spencertownley-sys/SEOBuilder)";

export interface FetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  /** Refuse to connect to loopback, private and link-local addresses (SSRF guard). Default true. */
  blockPrivateNetworks?: boolean;
  method?: "GET" | "HEAD";
}

export interface FetchResult {
  url: string;
  finalUrl: string;
  status: number;
  redirectChain: string[];
  contentType: string;
  body: string;
  error?: string;
}

/** Expand an IPv6 address (any textual form, including a dotted IPv4 tail) to eight 16-bit groups. */
function ipv6Groups(ip: string): number[] | null {
  let s = ip.toLowerCase().split("%")[0]!;
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (v4) {
    const o = v4[1]!.split(".").map(Number);
    s = s.slice(0, -v4[1]!.length) + `${((o[0]! << 8) | o[1]!).toString(16)}:${((o[2]! << 8) | o[3]!).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  const parts = [...head, ...Array<string>(Math.max(fill, 0)).fill("0"), ...tail];
  if (parts.length !== 8) return null;
  const groups = parts.map((p) => parseInt(p, 16));
  return groups.some((g) => Number.isNaN(g) || g < 0 || g > 0xffff) ? null : groups;
}

const v4FromGroups = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b, c] = ip.split(".").map(Number) as [number, number, number];
    return (
      a === 0 || // "this network"
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
      (a === 169 && b === 254) || // link-local, cloud metadata
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) || // IETF protocol assignments, TEST-NET-1
      (a === 198 && (b === 18 || b === 19)) || // benchmarking
      (a === 198 && b === 51 && c === 100) || // TEST-NET-2
      (a === 203 && b === 0 && c === 113) || // TEST-NET-3
      a >= 224 // multicast, reserved, broadcast
    );
  }
  const g = ipv6Groups(ip);
  if (!g) return true; // unparseable: refuse
  const [g0, g1, g2, g3, g4, g5, g6, g7] = g as [number, number, number, number, number, number, number, number];
  // ::, ::1 and IPv4-compatible ::a.b.c.d (deprecated, embeds an IPv4 address).
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    if (g6 === 0) return true; // :: and ::1 (and ::0.0.x.x)
    return isPrivateAddress(v4FromGroups(g6, g7));
  }
  // IPv4-mapped ::ffff:a.b.c.d
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) return isPrivateAddress(v4FromGroups(g6, g7));
  // Prefixes that tunnel to or translate into IPv4, or are otherwise non-global: refuse outright.
  if (g0 === 0x64 && g1 === 0xff9b) return true; // NAT64 64:ff9b::/96 and 64:ff9b:1::/48
  if (g0 === 0x2002) return true; // 6to4 2002::/16
  if (g0 === 0x2001 && g1 === 0) return true; // Teredo 2001::/32
  if (g0 === 0x2001 && g1 === 0xdb8) return true; // documentation 2001:db8::/32
  if (g0 === 0x100 && g1 === 0 && g2 === 0 && g3 === 0) return true; // discard-only 100::/64
  if ((g0 & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
  if ((g0 & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
  if ((g0 & 0xffc0) === 0xfec0) return true; // site-local fec0::/10 (deprecated)
  if ((g0 & 0xff00) === 0xff00) return true; // multicast ff00::/8
  return false;
}

export async function assertPublicHost(url: URL): Promise<void> {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(`Unsupported protocol ${url.protocol}`);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) {
    throw new Error(`Refusing to fetch private host ${host}`);
  }
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  for (const { address } of addrs) {
    if (isPrivateAddress(address)) throw new Error(`Refusing to fetch private address ${address}`);
  }
}

/**
 * DNS lookup that refuses private addresses at connection time. Because the socket connects to
 * the address this function returns, a hostname can't pass the check with a public IP and then
 * connect to a private one (DNS rebinding).
 */
export const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 0);
    const list = addresses as unknown as { address: string; family: number }[];
    const bad = list.find((a) => isPrivateAddress(a.address));
    if (bad || !list.length) return callback(new Error(`Refusing to connect to private address ${bad?.address ?? hostname}`), "", 0);
    if ((options as { all?: boolean }).all) return (callback as unknown as (e: null, a: typeof list) => void)(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
};

let pinned: Dispatcher | undefined;
let open: Dispatcher | undefined;

/**
 * Where an egress proxy is configured (local sandboxes), connections go through it and the proxy
 * resolves names, so only the pre-flight check applies. In production there is no proxy and every
 * connection goes through the pinned lookup.
 */
function dispatcherFor(blockPrivate: boolean): Dispatcher {
  if (process.env.HTTPS_PROXY || process.env.https_proxy) return (open ??= new EnvHttpProxyAgent());
  if (!blockPrivate) return (open ??= new Agent());
  return (pinned ??= new Agent({ connect: { lookup: guardedLookup } }));
}

/** Fetch with manual redirects (so every hop is checked), a timeout and a size cap. */
export async function politeFetch(url: string, opts: FetchOptions = {}): Promise<FetchResult> {
  const { timeoutMs = 15000, maxBytes = 3_000_000, maxRedirects = 5, blockPrivateNetworks = true, method = "GET" } = opts;
  const chain: string[] = [];
  let current = url;
  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const u = new URL(current);
      if (blockPrivateNetworks) await assertPublicHost(u);
      const res = await fetch(u, {
        dispatcher: dispatcherFor(blockPrivateNetworks),
        method,
        redirect: "manual",
        headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml,text/plain,application/xml;q=0.9,*/*;q=0.5" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location) {
        chain.push(current);
        current = new URL(location, current).toString();
        await res.body?.cancel();
        continue;
      }
      const contentType = res.headers.get("content-type") ?? "";
      const body = method === "HEAD" ? "" : await readCapped(res, maxBytes);
      return { url, finalUrl: current, status: res.status, redirectChain: chain, contentType, body };
    }
    return { url, finalUrl: current, status: 0, redirectChain: chain, contentType: "", body: "", error: "Too many redirects" };
  } catch (e) {
    return { url, finalUrl: current, status: 0, redirectChain: chain, contentType: "", body: "", error: (e as Error).message };
  }
}

async function readCapped(res: Awaited<ReturnType<typeof fetch>>, maxBytes: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}
