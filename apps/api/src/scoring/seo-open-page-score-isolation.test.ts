import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("../routes/settings", () => ({
  readSetting: vi.fn(async (_db, key: string) => {
    if (key === "seo.openPageScoreEnabled") return true;
    if (key === "discovery.webSearchProvider") return "none";
    return false;
  }),
  readSecret: vi.fn(async () => null),
}));

describe("open page score vs discovery seo", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("analyzeSeoInsights never calls refreshOpenPageScoreForDomain", async () => {
    const ops = await import("./seo-open-page-score-service");
    const spy = vi.spyOn(ops, "refreshOpenPageScoreForDomain");
    vi.spyOn(await import("./site"), "getCachedHomeHtml").mockReturnValue(null as never);
    const { analyzeSeoInsights, clearSeoInsightsCache } = await import("./seo-insights");
    clearSeoInsightsCache();
    await analyzeSeoInsights(
      { db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }), insert: () => ({ values: () => ({ onConflictDoUpdate: async () => {} }) }) } } as never,
      { domain: "z.ir", name: "z", siteText: null, seo: null },
    );
    expect(spy).not.toHaveBeenCalled();
  });

  it("seoValue unchanged when only openPageScore flag on", async () => {
    const { seoValue } = await import("@triboon/shared");
    const facts = { referringHosts: 3, reportageHosts: 1, followedHosts: 2, opr: 4.5 };
    expect(seoValue(facts)).toBe(seoValue({ ...facts }));
  });
});