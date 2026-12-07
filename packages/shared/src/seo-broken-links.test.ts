import { describe, expect, it } from "vitest";
import {
  classifyBrokenLinkHttp,
  pickBrokenLinkCandidates,
  shouldSkipBrokenLinkTarget,
  brokenLinkResultPersistable,
  payloadToBrokenLinkCheckField,
  sanitizeBrokenLinkProbeUrl,
} from "./seo-broken-links";

const page = (links: string[]) => `<html><body>${links.map((h) => `<a href="${h}">x</a>`).join("")}</body></html>`;

describe("broken link selection", () => {
  it("prioritizes product and dedupes", () => {
    const html = page(["/about", "/product/a", "/product/b", "/product/a"]);
    const urls = pickBrokenLinkCandidates(html, "https://shop.ir/", "shop.ir", 3);
    expect(urls.length).toBe(3);
    expect(urls[0]).toContain("/product/");
    expect(urls[1]).toContain("/product/");
  });

  it("skips sensitive paths and query", () => {
    expect(shouldSkipBrokenLinkTarget("/cart/checkout", "https://a.ir/")).toBe(true);
    expect(shouldSkipBrokenLinkTarget("/ok?token=abc", "https://a.ir/")).toBe(true);
    expect(shouldSkipBrokenLinkTarget("/ok", "https://a.ir/")).toBe(false);
  });
});

describe("classification", () => {
  it("marks 404/410 broken and 429 temporary", () => {
    expect(classifyBrokenLinkHttp({ status: 404, followedRedirect: false, redirectStopped: false, unsafeUrl: false, robotsBlocked: false, timedOut: false, networkError: false })).toBe("broken");
    expect(classifyBrokenLinkHttp({ status: 410, followedRedirect: false, redirectStopped: false, unsafeUrl: false, robotsBlocked: false, timedOut: false, networkError: false })).toBe("broken");
    expect(classifyBrokenLinkHttp({ status: 429, followedRedirect: false, redirectStopped: false, unsafeUrl: false, robotsBlocked: false, timedOut: false, networkError: false })).toBe("temporary_failure");
    expect(classifyBrokenLinkHttp({ status: 503, followedRedirect: false, redirectStopped: false, unsafeUrl: false, robotsBlocked: false, timedOut: false, networkError: false })).toBe("temporary_failure");
  });

  it("does not treat restricted/temp as persistable broken SEO", () => {
    expect(brokenLinkResultPersistable([{ url: "x", outcome: "temporary_failure", httpStatus: 503, observedAt: new Date().toISOString() }])).toBe(false);
    expect(brokenLinkResultPersistable([{ url: "x", outcome: "healthy", httpStatus: 200, observedAt: new Date().toISOString() }])).toBe(true);
  });
});

describe("payloadToBrokenLinkCheckField", () => {
  it("notes 7d cache when fresh", () => {
    const f = payloadToBrokenLinkCheckField({
      sampledAt: new Date().toISOString(),
      checkedCount: 1,
      confirmedBrokenCount: 0,
      probes: [],
      confirmedBroken: [],
      sampleNote: "n",
    }, { fromCache: true });
    expect(f.note).toContain("۷ روزه");
  });
});

describe("sanitize", () => {
  it("redacts sensitive query in probe url", () => {
    const u = sanitizeBrokenLinkProbeUrl("https://a.ir/p?api_key=1");
    expect(u).not.toContain("api_key=1");
  });
});