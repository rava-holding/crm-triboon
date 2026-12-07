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

describe("seo broken link flag", () => {
  beforeEach(async () => {
    const { clearSeoInsightsCache } = await import("./seo-insights");
    clearSeoInsightsCache();
    vi.restoreAllMocks();
  });

  it("flag off: no brokenLinkCheck and no extra safeFetch beyond robots/sitemap/home", async () => {
    vi.spyOn(await import("./site"), "getCachedHomeHtml").mockReturnValue(null as never);
    const safe = await import("../lib/safe-fetch");
    let fetches = 0;
    vi.spyOn(safe, "safeFetch").mockImplementation(async (url: string) => {
      fetches++;
      if (String(url).includes("robots")) return { url, status: 200, contentType: "text/plain", text: "User-agent: *\nAllow: /\n" } as never;
      if (String(url).includes("sitemap")) return { url, status: 404, contentType: "text/plain", text: "" } as never;
      return { url, status: 200, contentType: "text/html", text: "<html><body><a href='/p'>p</a></body></html>", location: null } as never;
    });
    const { analyzeSeoInsights } = await import("./seo-insights");
    const report = await analyzeSeoInsights({ db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }), insert: () => ({ values: () => ({ onConflictDoUpdate: async () => {} }) }) } } as never,
      { domain: "z.ir", name: "z", siteText: null, seo: null });
    expect(report.status).toBe("ok");
    expect(report.technical.brokenLinkCheck).toBeUndefined();
    expect(fetches).toBeLessThanOrEqual(4);
    expect(fetches).toBeGreaterThanOrEqual(3);
  });

  it("flag on: probes up to 5 internal links", async () => {
    const settings = await import("../routes/settings");
    vi.spyOn(settings, "readSetting").mockImplementation(async (_db, key) => {
      if (key === "seo.brokenLinkCheck") return true;
      if (key === "discovery.webSearchProvider") return "none";
      return false;
    });
    vi.spyOn(await import("./site"), "getCachedHomeHtml").mockReturnValue(null as never);
    const safe = await import("../lib/safe-fetch");
    let fetches = 0;
    vi.spyOn(safe, "safeFetch").mockImplementation(async (url: string) => {
      fetches++;
      if (String(url).includes("robots")) return { url, status: 200, contentType: "text/plain", text: "User-agent: *\nAllow: /\n" } as never;
      if (String(url).includes("sitemap")) return { url, status: 404, contentType: "text/plain", text: "" } as never;
      if (String(url).includes("z.ir")) {
        if (String(url).includes("/broken")) return { url, status: 404, contentType: "text/html", text: "", location: null } as never;
        return { url, status: 200, contentType: "text/html", text: "<html><body><a href='/product/broken'>b</a></body></html>", location: null } as never;
      }
      throw new Error(url);
    });
    const { analyzeSeoInsights } = await import("./seo-insights");
    const report = await analyzeSeoInsights({ db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }), insert: () => ({ values: () => ({ onConflictDoUpdate: async () => {} }) }) } } as never,
      { domain: "z.ir", name: "z", siteText: null, seo: null });
    expect(report.technical.brokenLinkCheck?.value?.confirmedBrokenCount).toBe(1);
    expect(fetches).toBeGreaterThan(3);
    expect(fetches).toBeLessThanOrEqual(8);
  });
});

describe("discovery main path", () => {
  it("attachSiteText module does not import broken link probe (no sync discovery coupling)", async () => {
    const rankSrc = await import("node:fs/promises").then((fs) => fs.readFile(new URL("../scoring/rank.ts", import.meta.url), "utf8"));
    expect(rankSrc).not.toContain("seo-broken-links");
    expect(rankSrc).not.toContain("brokenLinkCheck");
  });
});