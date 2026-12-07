import { describe, expect, it, vi, beforeEach } from "vitest";
import { computeSeoDiscoveryScores, buildTechnicalSection } from "@triboon/shared";

vi.mock("../routes/settings", () => ({
  readSetting: vi.fn(async (_db: unknown, key: string) => {
    if (key === "discovery.webSearchProvider") return "none";
    if (key === "seo.pageSpeedReady") return false;
    if (key === "seo.technicalEnhance") return false;
    return null;
  }),
  readSecret: vi.fn(async () => null),
}));

const page = (body: string, head = "") => `<html><head>${head}</head><body>${body}</body></html>`;

describe("seo technical enhance flag", () => {
  beforeEach(async () => {
    const { clearSeoInsightsCache } = await import("./seo-insights");
    clearSeoInsightsCache();
    vi.restoreAllMocks();
  });

  it("flag off: no technicalEnhance on report", async () => {
    vi.spyOn(await import("./site"), "getCachedHomeHtml").mockReturnValue({ url: "https://x.ir/", html: page("<h1>x</h1>"), status: 200, fetchMs: 10 });
    const safe = await import("../lib/safe-fetch");
    let fetches = 0;
    vi.spyOn(safe, "safeFetch").mockImplementation(async (url: string, opts?: { captureRedirects?: boolean }) => {
      fetches++;
      expect(opts?.captureRedirects).toBeFalsy();
      if (String(url).includes("robots")) return { url, status: 200, contentType: "text/plain", text: "User-agent: *\nAllow: /\n" } as never;
      if (String(url).includes("sitemap")) return { url, status: 200, contentType: "application/xml", text: "<?xml?><urlset></urlset>" } as never;
      throw new Error("skip");
    });
    const { analyzeSeoInsights } = await import("./seo-insights");
    const report = await analyzeSeoInsights({ db: {} } as never, { domain: "x.ir", name: "x", siteText: null, seo: null });
    expect(report.status).toBe("ok");
    expect(report.technical.technicalEnhance).toBeUndefined();
    expect(fetches).toBe(2);
  });

  it("flag on with cached HTML: redirect marked unavailable not broken SEO", async () => {
    const settings = await import("../routes/settings");
    vi.spyOn(settings, "readSetting").mockImplementation(async (_db, key) => {
      if (key === "seo.technicalEnhance") return true;
      if (key === "discovery.webSearchProvider") return "none";
      return false;
    });
    vi.spyOn(await import("./site"), "getCachedHomeHtml").mockReturnValue({ url: "https://c.ir/", html: page("<h1>c</h1>"), status: 200, fetchMs: 9 });
    const safe = await import("../lib/safe-fetch");
    vi.spyOn(safe, "safeFetch").mockImplementation(async (url: string) => {
      if (String(url).includes("robots")) return { url, status: 404, contentType: "text/plain", text: "" } as never;
      if (String(url).includes("sitemap")) return { url, status: 404, contentType: "text/plain", text: "" } as never;
      throw new Error(String(url));
    });
    const { analyzeSeoInsights } = await import("./seo-insights");
    const report = await analyzeSeoInsights({ db: {} } as never, { domain: "c.ir", name: "c", siteText: null, seo: null });
    expect(report.status).toBe("ok");
    expect(report.technical.technicalEnhance?.value?.redirectEvidence).toBe("unavailable");
    expect(report.technical.technicalEnhance?.value?.issues.some((i) => i.id === "redirect_loop")).toBe(false);
  });

  it("flag on: robots 503 uses cache only, skips sitemap fetch, no persist", async () => {
    const settings = await import("../routes/settings");
    vi.spyOn(settings, "readSetting").mockImplementation(async (_db, key) => {
      if (key === "seo.technicalEnhance") return true;
      if (key === "discovery.webSearchProvider") return "none";
      return false;
    });
    vi.spyOn(await import("./site"), "getCachedHomeHtml").mockReturnValue({
      url: "https://r.ir/",
      html: page("<h1>cached</h1>"),
      status: 200,
      fetchMs: 5,
    });
    const safe = await import("../lib/safe-fetch");
    let fetches = 0;
    vi.spyOn(safe, "safeFetch").mockImplementation(async (url: string) => {
      fetches++;
      if (String(url).includes("robots")) {
        return { url, status: 503, contentType: "text/plain", text: "" } as never;
      }
      throw new Error(`unexpected ${url}`);
    });
    let persisted = false;
    const deps = {
      db: {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: async () => [],
            }),
          }),
        }),
        insert: () => ({
          values: () => ({
            onConflictDoUpdate: async () => {
              persisted = true;
            },
          }),
        }),
      },
    } as never;
    const { analyzeSeoInsights } = await import("./seo-insights");
    const report = await analyzeSeoInsights(deps, { domain: "r.ir", name: "r", siteText: null, seo: null });
    expect(report.status).toBe("partial");
    expect(report.technical.technicalEnhance?.value?.robotsStatus).toBe("fetch_failed");
    expect(report.technical.technicalEnhance?.value?.sitemapDetail.kind).toBe("unavailable");
    expect(fetches).toBe(1);
    expect(persisted).toBe(false);
  });

  it("flag on: redirect to disallowed path surfaces issue", async () => {
    const settings = await import("../routes/settings");
    vi.spyOn(settings, "readSetting").mockImplementation(async (_db, key) => {
      if (key === "seo.technicalEnhance") return true;
      if (key === "discovery.webSearchProvider") return "none";
      return false;
    });
    vi.spyOn(await import("./site"), "getCachedHomeHtml").mockReturnValue(null as never);
    const safe = await import("../lib/safe-fetch");
    vi.spyOn(safe, "safeFetch").mockImplementation(async (url: string, opts?: { captureRedirects?: boolean }) => {
      if (String(url).includes("robots")) {
        return {
          url,
          status: 200,
          contentType: "text/plain",
          text: "User-agent: *\nAllow: /\nDisallow: /secret\n",
        } as never;
      }
      if (String(url).includes("sitemap")) {
        return { url, status: 404, contentType: "text/plain", text: "" } as never;
      }
      if (String(url).includes("bypass.ir")) {
        expect(opts?.captureRedirects).toBe(true);
        return {
          url: "https://bypass.ir/secret/page",
          status: 200,
          contentType: "text/html",
          text: page("<h1>nope</h1>"),
          redirectTrace: {
            startedUrl: "https://bypass.ir/",
            hops: [
              { url: "https://bypass.ir/", status: 302 },
              { url: "https://bypass.ir/secret/page", status: 200 },
            ],
            loopDetected: false,
            tooManyRedirects: false,
          },
        } as never;
      }
      throw new Error(String(url));
    });
    const deps = {
      db: {
        select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }),
        insert: () => ({ values: () => ({ onConflictDoUpdate: async () => {} }) }),
      },
    } as never;
    const { analyzeSeoInsights } = await import("./seo-insights");
    const report = await analyzeSeoInsights(deps, { domain: "bypass.ir", name: "b", siteText: null, seo: null });
    expect(report.status).toBe("partial");
    expect(report.technical.technicalEnhance?.value?.issues.some((i) => i.id === "redirect_robots_bypass")).toBe(true);
  });

  it("flag on: robots first then home and sitemap when paths allowed", async () => {
    const settings = await import("../routes/settings");
    vi.spyOn(settings, "readSetting").mockImplementation(async (_db, key) => {
      if (key === "seo.technicalEnhance") return true;
      if (key === "discovery.webSearchProvider") return "none";
      if (key === "seo.pageSpeedReady") return false;
      return null;
    });
    const safe = await import("../lib/safe-fetch");
    let fetches = 0;
    vi.spyOn(safe, "safeFetch").mockImplementation(async (url: string, opts?: { captureRedirects?: boolean }) => {
      fetches++;
      if (String(url).includes("robots")) {
        return { url, status: 200, contentType: "text/plain", text: "User-agent: *\nAllow: /\n" } as never;
      }
      if (String(url).includes("sitemap")) {
        return { url, status: 200, contentType: "application/xml", text: "<?xml version='1.0'?><urlset xmlns='http://www.sitemaps.org/schemas/sitemap/0.9'></urlset>" } as never;
      }
      if (String(url).includes("shop.ir/") && !String(url).includes("robots")) {
        expect(opts?.captureRedirects).toBe(true);
        return {
          url: "https://shop.ir/final",
          status: 200,
          contentType: "text/html",
          text: page("<h1>ok</h1>", '<link rel="canonical" href="https://shop.ir/final">'),
          redirectTrace: {
            startedUrl: "https://shop.ir/",
            hops: [{ url: "https://shop.ir/", status: 301 }, { url: "https://shop.ir/final", status: 200 }],
            loopDetected: false,
            tooManyRedirects: false,
          },
        } as never;
      }
      throw new Error(`unexpected ${url}`);
    });
    vi.spyOn(await import("./site"), "getCachedHomeHtml").mockReturnValue(null as never);
    const { analyzeSeoInsights } = await import("./seo-insights");
    const report = await analyzeSeoInsights({ db: {} } as never, { domain: "shop.ir", name: "shop", siteText: null, seo: null });
    expect(report.technical.technicalEnhance?.value?.finalHttps).toBe(true);
    expect(report.technical.technicalEnhance?.value?.robotsDetail.value?.homePathAllowed).toBe(true);
    expect(fetches).toBe(3);
  });

  it("legacy technical section still scores the same", () => {
    const internal = {
      title: { value: "t", kind: "documented" as const },
      metaDescription: { value: "d", kind: "documented" as const },
      headings: { value: { h1: ["h"], h2: [], h3Count: 0, missingH1: false, multipleH1: false }, kind: "documented" as const },
      wordCount: { value: 10, kind: "documented" as const },
      internalLinks: { value: 1, kind: "documented" as const },
      externalLinks: { value: 0, kind: "documented" as const },
      commercialPaths: { value: [], kind: "documented" as const },
      productPaths: { value: [], kind: "documented" as const },
      servicePaths: { value: [], kind: "documented" as const },
    };
    const tech = buildTechnicalSection({
      httpStatus: 200,
      htmlFetchMs: 100,
      robots: null,
      sitemapReachable: true,
      sitemapUrl: "https://a.ir/sitemap.xml",
      canonical: "https://a.ir/",
      schemaTypes: ["Organization"],
      mobileViewport: true,
      pageSpeedEnabledSetting: false,
    });
    const withEnhance = { ...tech, technicalEnhance: { value: { redirectCount: 9 } as never, kind: "documented" as const } };
    const reportBase = {
      status: "ok" as const,
      analyzedAt: new Date().toISOString(),
      internal,
      external: {
        referringHosts: { value: 1, kind: "documented" as const },
        reportageHosts: { value: 0, kind: "documented" as const },
        followedHosts: { value: 1, kind: "documented" as const },
        documented: [],
        inferred: [],
        brandMention: { value: null, kind: "unavailable" as const },
      },
      technical: tech,
      google: { keywords: [], organicTraffic: { value: null, kind: "unavailable" as const } },
      technologies: { value: [], kind: "documented" as const },
    };
    const reportNew = { ...reportBase, technical: withEnhance };
    const a = computeSeoDiscoveryScores({ report: reportBase, purchases: { status: "unknown", purchaseCount: null, totalAmountRials: null, lastPurchaseAt: null, serviceTypes: [], purchaseContinuity: null, customerStatus: null, cooperationHistory: null }, barterRules: [] });
    const b = computeSeoDiscoveryScores({ report: reportNew, purchases: { status: "unknown", purchaseCount: null, totalAmountRials: null, lastPurchaseAt: null, serviceTypes: [], purchaseContinuity: null, customerStatus: null, cooperationHistory: null }, barterRules: [] });
    expect(a.seoHealthScore).toBe(b.seoHealthScore);
    expect(a.breakdown.seoHealth.technical).toBe(b.breakdown.seoHealth.technical);
  });
});