import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("../routes/settings", () => ({
  readSetting: vi.fn(async (_db, key: string) => {
    if (key === "seo.brokenLinkCheck") return true;
    if (key === "discovery.webSearchProvider") return "none";
    return false;
  }),
  readSecret: vi.fn(async () => null),
}));

describe("broken link check vs discovery seo", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("analyzeSeoInsights never calls refreshBrokenLinkCheckForDomain", async () => {
    const svc = await import("./seo-broken-links-service");
    const spy = vi.spyOn(svc, "refreshBrokenLinkCheckForDomain");
    vi.spyOn(await import("./site"), "getCachedHomeHtml").mockReturnValue(null as never);
    const { analyzeSeoInsights, clearSeoInsightsCache } = await import("./seo-insights");
    clearSeoInsightsCache();
    await analyzeSeoInsights(
      { db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }), insert: () => ({ values: () => ({ onConflictDoUpdate: async () => {} }) }) } } as never,
      { domain: "z.ir", name: "z", siteText: null, seo: null },
    );
    expect(spy).not.toHaveBeenCalled();
  });
});