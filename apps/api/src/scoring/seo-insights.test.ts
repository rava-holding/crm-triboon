import { describe, expect, it, vi, beforeEach } from "vitest";
import { parseInternalSeo, type SeoFacts } from "@triboon/shared";

vi.mock("../routes/settings", () => ({
  readSetting: vi.fn(async (_db: unknown, key: string) => {
    if (key === "discovery.webSearchProvider") return "none";
    if (key === "seo.pageSpeedReady") return false;
    return null;
  }),
  readSecret: vi.fn(async () => null),
}));

const page = (body: string, head = "") => `<html><head>${head}</head><body>${body}</body></html>`;

describe("analyzeSeoInsights", () => {
  beforeEach(async () => {
    const { clearSeoInsightsCache } = await import("./seo-insights");
    clearSeoInsightsCache();
    vi.restoreAllMocks();
  });

  it("parses internal and technical from cached HTML without web search", async () => {
    const html = page("<h1>فروشگاه</h1>", '<title>روغن موتور پارس</title><meta name="viewport" content="width=device-width">');
    vi.spyOn(await import("./site"), "getCachedHomeHtml").mockReturnValue({ url: "https://shop.ir/", html, status: 200, fetchMs: 120 });
    const safe = await import("../lib/safe-fetch");
    vi.spyOn(safe, "safeFetch").mockImplementation(async (url: string) => {
      if (String(url).includes("robots")) return { url, status: 200, contentType: "text/plain", text: "User-agent: *\nAllow: /\n" } as never;
      if (String(url).includes("sitemap")) return { url, status: 200, contentType: "application/xml", text: "<?xml version='1.0'?><urlset></urlset>" } as never;
      throw new Error("skip");
    });
    const { analyzeSeoInsights } = await import("./seo-insights");
    const report = await analyzeSeoInsights({ db: {} } as never, { domain: "shop.ir", name: "روغن موتور پارس", siteText: "روغن موتور", seo: null });
    expect(report.status).toBe("partial");
    expect(report.internal.title.value).toContain("روغن");
    expect(report.technical.htmlFetchMs.value).toBe(120);
    expect(report.google.keywords.length).toBeGreaterThan(0);
    expect(report.google.keywords.every((k) => k.outcome === "unchecked" && k.kind === "unavailable")).toBe(true);
  });

  it("web search cache scope includes locale and provider", async () => {
    const { webSearchSeoCacheProvider, webSearchSeoCacheScope } = await import("../discovery/websearch");
    expect(webSearchSeoCacheScope("serper")).toContain("hl=fa");
    expect(webSearchSeoCacheProvider("serper")).toBe("serper|hl=fa|gl=ir|num=10");
    expect(webSearchSeoCacheProvider("serper")).not.toBe("serper");
  });

  it("attachSeoInsights caps domains at seo.insightsTop", async () => {
    const { readSetting } = await import("../routes/settings");
    vi.mocked(readSetting).mockImplementation(async (_db, key: string) => {
      if (key === "discovery.webSearchProvider") return "none";
      if (key === "seo.insightsTop") return 2;
      if (key === "seo.insightsBudgetSec") return 60;
      return null;
    });
    vi.spyOn(await import("./site"), "getCachedHomeHtml").mockImplementation((d: string) => ({
      url: `https://${d}/`, html: page("<h1>x</h1>", "<title>x</title>"), status: 200, fetchMs: 1,
    }));
    const touched: string[] = [];
    const items = Array.from({ length: 5 }, (_, i) => ({
      domain: `cap${i}.ir`, name: `n${i}`, set: () => { touched.push(`cap${i}.ir`); }, fail: () => undefined,
    }));
    const { attachSeoInsights, clearSeoInsightsCache } = await import("./seo-insights");
    clearSeoInsightsCache();
    const r = await attachSeoInsights({ db: {} } as never, items);
    expect(r.total).toBe(2);
    expect(touched.length).toBeLessThanOrEqual(2);
  });

  it("seo samples documented flag", () => {
    const seo: SeoFacts = {
      referringHosts: 1, reportageHosts: 0, followedHosts: 1,
      samples: [{ host: "news.ir", url: "https://news.ir/a", type: "link", activity: "backlink", documented: true }],
    };
    expect(seo.samples?.[0].documented).toBe(true);
    expect(parseInternalSeo(page("<p>x</p>"), "https://x.ir/").title.kind).toBe("documented");
  });
});