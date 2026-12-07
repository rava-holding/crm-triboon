import { afterEach, describe, expect, it, vi } from "vitest";
import { UnsafeUrlError, parsePublicUrl, safeFetch, useFetchTransportForTests } from "./safe-fetch";

describe("safeFetch redirect trace", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    useFetchTransportForTests();
  });

  it("records a normal redirect chain without extra requests", async () => {
    const calls: string[] = [];
    useFetchTransportForTests({ trustHost: () => true });
    vi.stubGlobal("fetch", async (input: string | URL) => {
      const u = String(input);
      calls.push(u);
      if (u === "https://shop.ir/") {
        return new Response("", { status: 301, headers: { location: "https://shop.ir/new" } });
      }
      return new Response("<html>ok</html>", { status: 200, headers: { "content-type": "text/html" } });
    });
    const res = await safeFetch("https://shop.ir/", { captureRedirects: true, maxRedirects: 4 });
    expect(calls.length).toBeGreaterThanOrEqual(2);
    expect(calls.length).toBeLessThanOrEqual(3);
    expect(res.redirectTrace?.hops.length).toBeGreaterThanOrEqual(2);
    expect(res.redirectTrace?.loopDetected).toBe(false);
  });

  it("detects redirect loop when capturing", async () => {
    useFetchTransportForTests({ trustHost: () => true });
    vi.stubGlobal("fetch", async () => new Response("", { status: 302, headers: { location: "/loop" } }));
    const res = await safeFetch("https://loop.test/", { captureRedirects: true, maxRedirects: 5 });
    expect(res.redirectTrace?.loopDetected).toBe(true);
  });

  it("rejects private IP on redirect target", async () => {
    try {
      parsePublicUrl("http://127.0.0.1/");
      expect.fail("expected throw");
    } catch (e) {
      expect(e).toBeInstanceOf(UnsafeUrlError);
    }
    await expect(safeFetch("http://127.0.0.1/")).rejects.toThrow(UnsafeUrlError);
  });

  it("beforeHttpAttempt caps hops including redirects", async () => {
    useFetchTransportForTests({ trustHost: () => true });
    let hop = 0;
    vi.stubGlobal("fetch", async () => {
      hop++;
      return new Response("", { status: 302, headers: { location: "https://hop.test/next" } });
    });
    const budget = { n: 0, take() { return ++this.n <= 3; } };
    await expect(safeFetch("https://hop.test/start", {
      maxRedirects: 10,
      beforeHttpAttempt: () => budget.take(),
    })).rejects.toThrow(/سقف درخواست HTTP/);
    expect(hop).toBe(3);
  });

  it("beforeFollowRedirect can block following location", async () => {
    useFetchTransportForTests({ trustHost: () => true });
    vi.stubGlobal("fetch", async (input: string | URL) => {
      const u = String(input);
      if (u.includes("/start")) return new Response("", { status: 302, headers: { location: "https://shop.ir/forbidden" } });
      return new Response("ok", { status: 200 });
    });
    const res = await safeFetch("https://shop.ir/start", {
      beforeFollowRedirect: (next) => !next.pathname.includes("forbidden"),
    });
    expect(res.status).toBe(302);
    expect(res.location).toContain("forbidden");
  });

  it("without captureRedirects behaves like before on too many hops", async () => {
    useFetchTransportForTests({ trustHost: () => true });
    vi.stubGlobal("fetch", async () => new Response("", { status: 301, headers: { location: "https://hop.test/next" } }));
    await expect(safeFetch("https://hop.test/", { maxRedirects: 1 })).rejects.toBeInstanceOf(UnsafeUrlError);
  });
});