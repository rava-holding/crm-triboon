import { describe, expect, it } from "vitest";
import { defaultScoringConfig, scoreCandidate, SETTINGS } from "@triboon/shared";
import { rankAll, type RawCandidate } from "../scoring/rank";

describe("seo insights flag off behavior", () => {
  it("defaults keep phase flags off", () => {
    expect(SETTINGS.find((s) => s.key === "discovery.seoInsightsPhase1")?.default).toBe(false);
    expect(SETTINGS.find((s) => s.key === "discovery.seoInsightsPhase2")?.default).toBe(false);
    expect(SETTINGS.find((s) => s.key === "discovery.seoInsightsPhase3")?.default).toBe(false);
  });

  it("ranking unchanged when seoAnalysis present", () => {
    const cfg = defaultScoringConfig();
    const raw: RawCandidate = { name: "فروشگاه", domain: "shop.ir", sources: ["web"], rank: 3, evidence: [] };
    const raw2: RawCandidate = { ...raw, seoAnalysis: { status: "ok" } as RawCandidate["seoAnalysis"] };
    const facts = [{ name: raw.name, domain: raw.domain, sources: raw.sources, rank: raw.rank, evidence: raw.evidence }];
    const facts2 = [{ ...facts[0], seoAnalysis: raw2.seoAnalysis }];
    const a = rankAll(cfg, [raw], facts)[0].score;
    const b = rankAll(cfg, [raw2], facts2)[0].score;
    expect(b).toBe(a);
    expect(scoreCandidate(cfg, facts[0]).score).toBe(scoreCandidate(cfg, facts2[0]).score);
  });

  it("runner gate: phase1 default is off", () => {
    expect(SETTINGS.find((s) => s.key === "discovery.seoInsightsPhase1")?.default).toBe(false);
  });
});