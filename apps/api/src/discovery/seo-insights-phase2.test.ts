import { describe, expect, it } from "vitest";
import { defaultScoringConfig, scoreCandidate, SETTINGS } from "@triboon/shared";
import { rankAll, type RawCandidate } from "../scoring/rank";
import { computeSeoDiscoveryScores, emptyGoogleSection, parseInternalSeo, buildTechnicalSection } from "@triboon/shared";

describe("seo insights phase2", () => {
  it("discovery.seoInsightsPhase2 defaults off", () => {
    expect(SETTINGS.find((s) => s.key === "discovery.seoInsightsPhase2")?.default).toBe(false);
  });

  it("discoveryScores do not change match score", () => {
    const cfg = defaultScoringConfig();
    const raw: RawCandidate = { name: "فروشگاه", domain: "shop.ir", sources: ["web"], rank: 3, evidence: [] };
    const ds = computeSeoDiscoveryScores({
      report: {
        status: "ok",
        analyzedAt: new Date().toISOString(),
        internal: parseInternalSeo("<html><body><h1>a</h1></body></html>", "https://shop.ir/"),
        technical: buildTechnicalSection({ httpStatus: 200, htmlFetchMs: 1, robots: null, sitemapReachable: null, sitemapUrl: null, canonical: null, schemaTypes: [], mobileViewport: null, pageSpeedEnabledSetting: false }),
        google: emptyGoogleSection(),
        external: { referringHosts: { value: null, kind: "unavailable" }, reportageHosts: { value: null, kind: "unavailable" }, followedHosts: { value: null, kind: "unavailable" }, documented: [], inferred: [], brandMention: { value: null, kind: "unavailable" } },
        technologies: { value: [], kind: "unavailable" },
      },
      textMatch: 0.5,
      purchases: { status: "unknown", purchaseCount: null, totalAmountRials: null, lastPurchaseAt: null, serviceTypes: [], purchaseContinuity: null, customerStatus: null, cooperationHistory: null },
      barterRules: [],
    });
    const raw2 = { ...raw, discoveryScores: ds };
    const facts = [{ name: raw.name, domain: raw.domain, sources: raw.sources, rank: raw.rank, evidence: raw.evidence }];
    const facts2 = [{ ...facts[0], discoveryScores: ds }];
    const a = rankAll(cfg, [raw], facts)[0].score;
    const b = rankAll(cfg, [raw2], facts2)[0].score;
    expect(b).toBe(a);
    expect(scoreCandidate(cfg, facts[0]).score).toBe(scoreCandidate(cfg, facts2[0]).score);
  });

  it("stores weights snapshot for explain", () => {
    const ds = computeSeoDiscoveryScores({
      report: null,
      textMatch: 0.4,
      purchases: { status: "unknown", purchaseCount: null, totalAmountRials: null, lastPurchaseAt: null, serviceTypes: [], purchaseContinuity: null, customerStatus: null, cooperationHistory: null },
      barterRules: [],
      weights: { seoHealth: { internal: 0.4, technical: 0.2, external: 0.2, google: 0.2 }, salesOpportunity: { needFit: 0.4, commercial: 0.3, tribuneServiceGap: 0.2, purchaseContext: 0.1 } },
    });
    expect(ds.weightsSnapshot?.seoHealth.internal).toBe(0.4);
    expect(ds.breakdown.salesOpportunity.weightsUsed.needFit).toBeGreaterThan(0);
  });

  it("barter eligibility change does not imply different pipeline score", () => {
    const cfg = defaultScoringConfig();
    const base = { name: "x", domain: "x.ir", sources: ["web"], rank: 1, evidence: [] } satisfies RawCandidate;
    const allowed = computeSeoDiscoveryScores({ report: null, purchases: { status: "unknown", purchaseCount: null, totalAmountRials: null, lastPurchaseAt: null, serviceTypes: [], purchaseContinuity: null, customerStatus: null, cooperationHistory: null }, barterRules: [], textMatch: 0.4 });
    const disallowed = { ...allowed, barterEligibility: "disallowed" as const, barterReason: "DNC" };
    const s1 = rankAll(cfg, [base], [{ ...base, discoveryScores: allowed }])[0].score;
    const s2 = rankAll(cfg, [{ ...base, discoveryScores: disallowed }], [{ ...base, discoveryScores: disallowed }])[0].score;
    expect(s2).toBe(s1);
  });
});