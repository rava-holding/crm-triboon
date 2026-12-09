import { describe, expect, it, vi, beforeEach } from "vitest";
import { SEO_INSIGHTS_ISOLATION_HOME, seoInsightsIsolationDeps } from "./seo-insights-isolation-fixture";

vi.mock("../routes/settings", () => ({
  readSetting: vi.fn(async (_db, key: string) => {
    if (key === "seo.brokenLinkCheck") return true;
    if (key === "discovery.webSearchProvider") return "none";
    return false;
  }),
  readSecret: vi.fn(async () => null),
}));

vi.mock("../lib/safe-fetch", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/safe-fetch")>();
  return {
    ...actual,
    safeFetch: vi.fn(async (raw: string) => ({
      status: 200,
      text: SEO_INSIGHTS_ISOLATION_HOME.html,
      url: raw.startsWith("http") ? raw : SEO_INSIGHTS_ISOLATION_HOME.url,
      contentType: "text/html",
    })),
  };
});

describe("broken link check vs discovery seo", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    const site = await import("./site");
    vi.spyOn(site, "getCachedHomeHtml").mockReturnValue({ ...SEO_INSIGHTS_ISOLATION_HOME });
  });

  it("analyzeSeoInsights never calls refreshBrokenLinkCheckForDomain", async () => {
    const svc = await import("./seo-broken-links-service");
    const spy = vi.spyOn(svc, "refreshBrokenLinkCheckForDomain");
    const { analyzeSeoInsights, clearSeoInsightsCache } = await import("./seo-insights");
    clearSeoInsightsCache();
    await analyzeSeoInsights(
      seoInsightsIsolationDeps(),
      { domain: "z.ir", name: "z", siteText: null, seo: null },
    );
    expect(spy).not.toHaveBeenCalled();
  });
});