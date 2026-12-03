import { describe, expect, it } from "vitest";
import { isPrivateAddress, politeFetch } from "../src/crawl/fetcher.js";

describe("SSRF guard", () => {
  it("classifies private addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe", "0.0.0.0"])
      expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ["8.8.8.8", "172.32.0.1", "1.1.1.1", "2606:4700::1111"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });

  it("classifies reserved IPv4 ranges and IPv6 forms that embed or tunnel to IPv4", () => {
    for (const ip of [
      // reserved / special-purpose IPv4
      "198.18.0.1",
      "198.19.255.255",
      "192.0.0.8",
      "192.0.2.1",
      "198.51.100.7",
      "203.0.113.9",
      "255.255.255.255",
      // IPv4-compatible (deprecated) forms of loopback and metadata
      "::7f00:1",
      "::127.0.0.1",
      "::a9fe:a9fe",
      "::169.254.169.254",
      // NAT64, 6to4, Teredo
      "64:ff9b::a9fe:a9fe",
      "64:ff9b::169.254.169.254",
      "64:ff9b:1::1",
      "2002:7f00:1::",
      "2002:a9fe:a9fe::1",
      "2001:0:4136:e378::1",
      // site-local, documentation, multicast, unique local, link-local in long form
      "fec0::1",
      "feff::1",
      "2001:db8::1",
      "ff02::1",
      "fc00::1",
      "fe80:0:0:0:0:0:0:1",
      "0:0:0:0:0:0:0:1",
      // not an IP at all
      "not-an-ip",
    ])
      expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ["198.17.255.255", "198.20.0.1", "192.0.1.1", "203.0.114.1", "2001:4860:4860::8888", "2a00:1450:4001::200e", "::8.8.8.8"])
      expect(isPrivateAddress(ip), ip).toBe(false);
  });

  it("refuses localhost and metadata endpoints by default", async () => {
    expect((await politeFetch("http://127.0.0.1:1/")).error).toMatch(/private/);
    expect((await politeFetch("http://localhost/")).error).toMatch(/private/);
    expect((await politeFetch("http://169.254.169.254/latest/meta-data")).error).toMatch(/private/);
    expect((await politeFetch("file:///etc/passwd")).error).toMatch(/protocol/);
  });
});

describe("connection-time DNS guard", () => {
  it("refuses names that resolve to private addresses", async () => {
    const { guardedLookup } = await import("../src/crawl/fetcher.js");
    const err = await new Promise<Error | null>((resolve) => guardedLookup("localhost", {}, (e) => resolve(e)));
    expect(err?.message).toMatch(/private address/);
  });
});
