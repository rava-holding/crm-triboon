import { describe, expect, it } from "vitest";
import { emptyGoogleSection, parseInternalSeo, buildTechnicalSection, type SeoAnalysisReport } from "./seo-analysis";
import { computeSeoDiscoveryScores } from "./seo-discovery-scores";
import { buildSeoDiscoveryScoreExplanation, DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS, parseSeoDiscoveryScoreWeights } from "./seo-discovery-score-config";

const okReport = (): SeoAnalysisReport => ({
  status: "ok",
  analyzedAt: new Date().toISOString(),
  internal: parseInternalSeo("<html><head><title>فروشگاه بزرگ روغن موتور</title><meta name='description' content='توضیح کافی برای فروش روغن و لوازم خودرو در سراسر کشور'></head><body><h1>روغن</h1><p>محصول</p></body></html>", "https://shop.ir/"),
  technical: buildTechnicalSection({ httpStatus: 200, htmlFetchMs: 100, robots: null, sitemapReachable: true, sitemapUrl: "https://shop.ir/sitemap.xml", canonical: "https://shop.ir/", schemaTypes: ["Organization"], mobileViewport: true, pageSpeedEnabledSetting: false }),
  google: { keywords: [{ keyword: "روغن", observedPosition: 2, kind: "documented", outcome: "ranked", note: "mock" }], organicTraffic: emptyGoogleSection().organicTraffic },
  external: { referringHosts: { value: 3, kind: "documented" }, reportageHosts: { value: 1, kind: "documented" }, followedHosts: { value: 2, kind: "documented" }, documented: [], inferred: [], brandMention: { value: null, kind: "unavailable" } },
  technologies: { value: [{ name: "WooCommerce", category: "cms", kind: "documented" }], kind: "documented" },
});

describe("seo discovery score config", () => {
  it("parses weights with defaults", () => {
    const w = parseSeoDiscoveryScoreWeights("");
    expect(w.seoHealth.internal).toBe(DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS.seoHealth.internal);
  });

  it("explanation matches weighted score snapshot", () => {
    const custom = {
      ...DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS,
      salesOpportunity: { ...DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS.salesOpportunity, needFit: 0.5, commercial: 0.1, tribuneServiceGap: 0.2, purchaseContext: 0.2 },
    };
    const scores = computeSeoDiscoveryScores({
      report: okReport(),
      textMatch: 0.8,
      purchases: { status: "none", purchaseCount: 0, totalAmountRials: 0, lastPurchaseAt: null, serviceTypes: [], purchaseContinuity: null, customerStatus: null, cooperationHistory: null },
      barterRules: [],
      weights: custom,
    });
    const ex = buildSeoDiscoveryScoreExplanation(scores);
    const need = ex.salesRows.find((r) => r.key === "needFit");
    expect(need?.inFormula).toBe(true);
    expect(need!.sharePercent).toBeGreaterThan(30);
    const sum = ex.salesRows.filter((r) => r.inFormula).reduce((s, r) => s + r.contribution, 0);
    expect(sum).toBeCloseTo(scores.salesOpportunityScore ?? 0, 0);
  });

  it("changed live weights do not alter stored explanation shares", () => {
    const scores = computeSeoDiscoveryScores({
      report: okReport(),
      textMatch: 0.5,
      purchases: { status: "unknown", purchaseCount: null, totalAmountRials: null, lastPurchaseAt: null, serviceTypes: [], purchaseContinuity: null, customerStatus: null, cooperationHistory: null },
      barterRules: [],
      weights: DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS,
    });
    const ex1 = buildSeoDiscoveryScoreExplanation(scores);
    scores.weightsSnapshot = {
      ...DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS,
      salesOpportunity: { needFit: 0.9, commercial: 0.05, tribuneServiceGap: 0.03, purchaseContext: 0.02 },
    };
    const ex2 = buildSeoDiscoveryScoreExplanation(scores);
    expect(ex1.salesRows.find((r) => r.key === "needFit")?.sharePercent).toBe(ex2.salesRows.find((r) => r.key === "needFit")?.sharePercent);
  });
});