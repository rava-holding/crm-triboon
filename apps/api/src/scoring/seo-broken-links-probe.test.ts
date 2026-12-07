import { describe, expect, it, vi, beforeEach } from "vitest";
import { createRedirectFollowGuard, runBrokenLinkCheck } from "./seo-broken-links-probe";
import { evaluateRobotsForCrawler } from "@triboon/shared";

describe("broken link probe", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("respects robots before fetch and limits concurrency", async () => {
    const safe = await import("../lib/safe-fetch");
    let inflight = 0;
    let maxInflight = 0;
    const calls: string[] = [];
    vi.spyOn(safe, "safeFetch").mockImplementation(async (url: string) => {
      inflight++;
      maxInflight = Math.max(maxInflight, inflight);
      calls.push(String(url));
      await new Promise((r) => setTimeout(r, 5));
      inflight--;
      if (String(url).includes("/product/bad")) return { url, status: 404, contentType: "text/html", text: "", location: null } as never;
      return { url, status: 200, contentType: "text/html", text: "ok", location: null } as never;
    });
    const html = `<a href="/product/bad">a</a><a href="/product/2">b</a><a href="/service/x">c</a><a href="/about">d</a><a href="/contact">e</a>`;
    const robotsEval = evaluateRobotsForCrawler("User-agent: *\nAllow: /\nDisallow: /secret\n");
    const report = await runBrokenLinkCheck({
      domain: "t.ir",
      pageUrl: "https://t.ir/",
      html: `<html><body>${html}</body></html>`,
      robotsUnavailable: false,
      robotsEval,
      loadRobotsForHost: async () => robotsEval,
    });
    expect(report.value?.checkedCount).toBeLessThanOrEqual(5);
    expect(calls.length).toBe(report.value?.checkedCount);
    expect(maxInflight).toBeLessThanOrEqual(2);
    expect(report.value?.confirmedBrokenCount).toBe(1);
  });

  it("standalone guard dedupes concurrent runs", async () => {
    const { runBrokenLinkCheckStandalone, resetBrokenLinkStandaloneGuards } = await import("./seo-broken-links-probe");
    resetBrokenLinkStandaloneGuards();
    let n = 0;
    const p1 = runBrokenLinkCheckStandalone("x.ir", async () => {
      n++;
      await new Promise((r) => setTimeout(r, 20));
      return { value: null, kind: "unavailable" as const };
    });
    const p2 = runBrokenLinkCheckStandalone("x.ir", async () => {
      n++;
      return { value: null, kind: "unavailable" as const };
    });
    await Promise.all([p1, p2]);
    expect(n).toBe(1);
  });

  it("redirect guard stops cross-origin without robots", async () => {
    const guard = createRedirectFollowGuard(async () => "failed");
    const ok = await guard(new URL("https://other.ir/path"), new URL("https://a.ir/"));
    expect(ok).toBe(false);
  });

  it("blocks SSRF unsafe urls as unknown not broken", async () => {
    const safe = await import("../lib/safe-fetch");
    vi.spyOn(safe, "safeFetch").mockRejectedValue(new safe.UnsafeUrlError("x"));
    const html = `<html><body><a href="/product/x">x</a></body></html>`;
    const report = await runBrokenLinkCheck({
      domain: "t.ir",
      pageUrl: "https://t.ir/",
      html,
      robotsUnavailable: false,
      robotsEval: evaluateRobotsForCrawler("User-agent: *\nAllow: /\n"),
      loadRobotsForHost: async () => evaluateRobotsForCrawler("User-agent: *\nAllow: /\n"),
    });
    const probe = report.value?.probes[0];
    expect(probe?.outcome).not.toBe("broken");
  });
});