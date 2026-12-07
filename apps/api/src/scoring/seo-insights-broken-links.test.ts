import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("../routes/settings", () => ({
  readSetting: vi.fn(async (_db: unknown, key: string) => {
    if (key === "discovery.webSearchProvider") return "none";
    if (key === "seo.pageSpeedReady") return false;
    if (key === "seo.technicalEnhance") return false;
    if (key === "seo.brokenLinkCheck") return false;
    return null;
  }),
  readSecret: vi.fn(async () => null),
}));

describe("discovery seo path vs broken-link probe", () => {
  beforeEach(async () => {
    const { clearSeoInsightsCache } = await import("./seo-insights");
    clearSeoInsightsCache();
    vi.restoreAllMocks();
  });

  it("analyzeSeoInsights never calls runBrokenLinkCheck even when flag on", async () => {
    const settings = await import("../routes/settings");
    vi.spyOn(settings, "readSetting").mockImplementation(async (_db, key) => {
      if (key === "seo.brokenLinkCheck") return true;
      if (key === "discovery.webSearchProvider") return "none";
      return false;
    });
    const probe = await import("./seo-broken-links-probe");
    const spy = vi.spyOn(probe, "runBrokenLinkCheck");
    vi.spyOn(await import("./site"), "getCachedHomeHtml").mockReturnValue(null as never);
    const safe = await import("../lib/safe-fetch");
    vi.spyOn(safe, "safeFetch").mockImplementation(async (url: string) => {
      if (String(url).includes("robots")) return { url, status: 200, contentType: "text/plain", text: "User-agent: *\nAllow: /\n" } as never;
      if (String(url).includes("sitemap")) return { url, status: 404, contentType: "text/plain", text: "" } as never;
      return { url, status: 200, contentType: "text/html", text: "<html><body><a href='/product/x'>x</a></body></html>", location: null } as never;
    });
    const { analyzeSeoInsights } = await import("./seo-insights");
    const report = await analyzeSeoInsights(
      { db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }), insert: () => ({ values: () => ({ onConflictDoUpdate: async () => {} }) }) } } as never,
      { domain: "z.ir", name: "z", siteText: null, seo: null },
    );
    expect(report.status).toBe("ok");
    expect(report.technical.brokenLinkCheck).toBeUndefined();
    expect(spy).not.toHaveBeenCalled();
  });

  it("attachSeoInsights delegates to analyzeSeoInsights without broken-link probe", async () => {
    const settings = await import("../routes/settings");
    vi.spyOn(settings, "readSetting").mockImplementation(async (_db, key) => {
      if (key === "seo.brokenLinkCheck") return true;
      if (key === "discovery.webSearchProvider") return "none";
      if (key === "seo.insightsTop") return 1;
      if (key === "seo.insightsBudgetSec") return 60;
      return false;
    });
    const probe = await import("./seo-broken-links-probe");
    const spy = vi.spyOn(probe, "runBrokenLinkCheck");
    vi.spyOn(await import("./site"), "getCachedHomeHtml").mockReturnValue({
      url: "https://d.ir/",
      html: "<html><body><a href='/p'>p</a></body></html>",
      status: 200,
      fetchMs: 1,
    });
    const safe = await import("../lib/safe-fetch");
    vi.spyOn(safe, "safeFetch").mockImplementation(async (url: string) => {
      if (String(url).includes("robots")) return { url, status: 200, contentType: "text/plain", text: "User-agent: *\nAllow: /\n" } as never;
      if (String(url).includes("sitemap")) return { url, status: 404, contentType: "text/plain", text: "" } as never;
      throw new Error(String(url));
    });
    const { attachSeoInsights } = await import("./seo-insights");
    await attachSeoInsights(deps(), [{ domain: "d.ir", name: "d", set: () => {}, fail: () => {} }]);
    expect(spy).not.toHaveBeenCalled();
  });
});

function deps() {
  return {
    db: {
      select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }),
      insert: () => ({ values: () => ({ onConflictDoUpdate: async () => {} }) }),
    },
  } as never;
}

describe("discovery main path", () => {
  it("attachSiteText module does not import broken link probe", async () => {
    const rankSrc = await import("node:fs/promises").then((fs) => fs.readFile(new URL("../scoring/rank.ts", import.meta.url), "utf8"));
    expect(rankSrc).not.toContain("seo-broken-links");
    expect(rankSrc).not.toContain("runBrokenLinkCheck");
  });

  it("post-rank SEO supplement wires insights only (broken-link not in runner)", async () => {
    const runnerSrc = await import("node:fs/promises").then((fs) => fs.readFile(new URL("../discovery/runner.ts", import.meta.url), "utf8"));
    const postRankSrc = await import("node:fs/promises").then((fs) => fs.readFile(new URL("../discovery/seo-post-rank.ts", import.meta.url), "utf8"));
    expect(runnerSrc).toContain("runPostRankSeoSupplement");
    expect(runnerSrc).not.toContain("attachSeoInsights");
    expect(runnerSrc).not.toContain("runBrokenLinkCheck");
    expect(postRankSrc).toContain("attachSeoInsights");
    expect(postRankSrc).not.toContain("runBrokenLinkCheck");
  });
});