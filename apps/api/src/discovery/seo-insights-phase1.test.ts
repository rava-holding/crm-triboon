import { describe, expect, it } from "vitest";
import { SETTINGS, scoreCandidate, defaultScoringConfig } from "@triboon/shared";

describe("seo insights phase1 default-off", () => {
  it("discovery.seoInsightsPhase1 defaults to false", () => {
    expect(SETTINGS.find((s) => s.key === "discovery.seoInsightsPhase1")?.default).toBe(false);
  });

  it("seo.insightsTop defaults to 5", () => {
    const def = SETTINGS.find((s) => s.key === "seo.insightsTop");
    expect(def?.default).toBe(5);
  });

  it("seoAnalysis on facts does not change score", () => {
    const cfg = defaultScoringConfig();
    const base = scoreCandidate(cfg, { name: "فروشگاه", domain: "shop.ir", rank: 5 });
    const withAnalysis = scoreCandidate(cfg, {
      name: "فروشگاه", domain: "shop.ir", rank: 5,
      seoAnalysis: {
        status: "ok",
        analyzedAt: new Date().toISOString(),
        internal: {} as never,
        technical: {} as never,
        google: { keywords: [], organicTraffic: { value: null, kind: "unavailable" } },
        external: { documented: [], inferred: [], referringHosts: { value: 1, kind: "documented" }, reportageHosts: { value: 0, kind: "documented" }, followedHosts: { value: 1, kind: "documented" }, brandMention: { value: null, kind: "unavailable" } },
        technologies: { value: [], kind: "documented" },
      },
    });
    expect(withAnalysis.score).toBe(base.score);
  });
});