import { scoresForSupplierCard } from "./supplier-intelligence-display";
import { describe, expect, it } from "vitest";
import {
  applyOverrides,
  defaultScoringConfig,
  evalProductMatch,
  scoreCandidate,
} from "./scoring";
import { computeSeoDiscoveryScores } from "./seo-discovery-scores";
import {
  applyV3ToDiscoveryScores,
  computeSalesOpportunityFamilyV3,
  computeScoreFamiliesV3,
  type ScoreFamilyResult,
} from "./scoring-engine-v3";
import { DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS } from "./seo-discovery-score-config";
import { resolveEffectiveV3Thresholds } from "./scoring-engine-v3-config";
import { classifyCriterionEvidence } from "./evidence-state";
import { previewScoreDelta, validateSeoDiscoveryWeights } from "./discovery-scoring-preview";
import { DEFAULT_V3_THRESHOLDS } from "./scoring-engine-v3-config";
import { formatDiscoverySubscoreDisplay } from "./discovery-score-display";
import { compareDiscoveryBySalesOpportunity } from "./seo-discovery-scores";
import {
  emptyGoogleSection,
  parseInternalSeo,
  buildTechnicalSection,
  type SeoAnalysisReport,
} from "./seo-analysis";
import { passesProductRelevanceGate } from "./product-relevance-gate";

const purchasesUnknown = () => ({
  status: "unknown" as const,
  purchaseCount: null,
  totalAmountRials: null,
  lastPurchaseAt: null,
  serviceTypes: [],
  purchaseContinuity: null,
  customerStatus: null,
  cooperationHistory: null,
});

const okReport = (): SeoAnalysisReport => ({
  status: "ok",
  analyzedAt: new Date().toISOString(),
  internal: parseInternalSeo(
    "<html><head><title>فروشگاه بزرگ</title><meta name='description' content='توضیح کافی برای فروش روغن و لوازم خودرو در سراسر کشور'></head><body><h1>روغن</h1></body></html>",
    "https://shop.ir/",
  ),
  technical: buildTechnicalSection({
    httpStatus: 200,
    htmlFetchMs: 100,
    robots: null,
    sitemapReachable: true,
    sitemapUrl: "https://shop.ir/s",
    canonical: "https://shop.ir/",
    schemaTypes: ["Organization"],
    mobileViewport: true,
    pageSpeedEnabledSetting: false,
  }),
  google: {
    keywords: [{ keyword: "k", observedPosition: 2, kind: "documented", outcome: "ranked", note: "" }],
    organicTraffic: emptyGoogleSection().organicTraffic,
  },
  external: {
    referringHosts: { value: 3, kind: "documented" },
    reportageHosts: { value: 1, kind: "documented" },
    followedHosts: { value: 2, kind: "documented" },
    documented: [],
    inferred: [],
    brandMention: { value: null, kind: "unavailable" },
  },
  technologies: { value: [{ name: "WooCommerce", category: "cms", kind: "documented" }], kind: "documented" },
});

describe("scoring engine v3", () => {
  const cfg = defaultScoringConfig();

  it("pirhadi-like: single sales criterion → displayScore null (نه ۱۰۰)", () => {
    const pirhadi = {
      name: "پیرهادی",
      domain: "pirhadicenter.com",
      sources: ["google"],
      searchedSources: 2,
      textMatch: 1,
      external: { ai_relevance: { value: 0.96 } },
    };
    const legacy = computeSeoDiscoveryScores({
      report: null,
      textMatch: 1,
      purchases: purchasesUnknown(),
      barterRules: [],
    });
    const f = computeScoreFamiliesV3({
      cfg,
      facts: pirhadi,
      report: null,
      purchases: purchasesUnknown(),
    });
    expect(legacy.salesOpportunityScore).toBe(100);
    expect(f.salesOpportunity.displayScore).toBeNull();
    expect(f.salesOpportunity.status).toBe("insufficient_evidence");
    expect(f.salesOpportunity.rawScore).not.toBeNull();
  });

  it("high fit low coverage: provisional / null display on need", () => {
    const f = computeScoreFamiliesV3({
      cfg,
      facts: {
        name: "a",
        domain: "a.ir",
        sources: ["google"],
        searchedSources: 2,
        textMatch: 1,
        external: { ai_relevance: { value: 0.95 } },
      },
      purchases: purchasesUnknown(),
    });
    expect(f.needFit.rawScore).toBeGreaterThan(80);
    expect(f.legacyNeedMatchScore).toBeLessThanOrEqual(f.needFit.rawScore! + 5);
  });

  it("medium fit with internal history: display ok when coverage sufficient", () => {
    const facts = {
      name: "x",
      domain: "x.ir",
      exactProduct: true,
      sameCategory: true,
      calls: 4,
      answered: 3,
      deals: 2,
      partner: true,
      sources: ["torob", "google"],
      searchedSources: 3,
      rank: 2,
      textMatch: 0.55,
      external: { ai_relevance: { value: 0.7 } },
    };
    const f = computeScoreFamiliesV3({ cfg, facts, purchases: purchasesUnknown() });
    expect(f.needFit.displayScore).toBeGreaterThan(50);
    expect(f.needFit.status).toBe("ok");
  });

  it("all missing web candidate", () => {
    const f = computeScoreFamiliesV3({
      cfg,
      facts: { name: "z", domain: "z.ir", sources: [] },
      purchases: purchasesUnknown(),
    });
    expect(f.needFit.displayScore).toBeNull();
    expect(f.needFit.rawScore).toBeNull();
  });

  it("real zero value: measured zero not confused with missing", () => {
    const c = cfg.criteria.find((x) => x.id === "product_match")!;
    const row = classifyCriterionEvidence(c, {
      name: "x",
      domain: "x.ir",
      exactProduct: false,
      sameCategory: false,
      sameGroup: false,
      textMatch: 0,
      external: { ai_relevance: { value: 0.1 } },
    });
    expect(row.state).toBe("measured");
    expect(row.value).toBe(0);
  });

  it("unavailable vs not_applicable for CRM", () => {
    const crm = cfg.criteria.find((x) => x.kind === "crm_history")!;
    const unavail = classifyCriterionEvidence(crm, { name: "w", domain: "w.ir" });
    expect(unavail.state).toBe("unavailable");
    const na = classifyCriterionEvidence(crm, {
      name: "w",
      domain: "w.ir",
      calls: null,
      deals: null,
      partner: null,
      crmCustomer: false,
    });
    expect(na.state).not.toBe("not_applicable");
  });

  it("CRM unknown purchase vs confirmed none in sales", () => {
    const base = {
      cfg,
      facts: { name: "s", domain: "s.ir", textMatch: 0.7, external: { ai_relevance: { value: 0.8 } } },
      report: okReport(),
      deals: 0,
      partner: false,
    };
    const unk = computeScoreFamiliesV3({ ...base, purchases: purchasesUnknown() });
    const none = computeScoreFamiliesV3({
      ...base,
      purchases: { ...purchasesUnknown(), status: "none", purchaseCount: 0, totalAmountRials: 0 },
    });
    const purU = unk.salesOpportunity.criteriaBreakdown.find((x) => x.key === "purchaseContext");
    const purN = none.salesOpportunity.criteriaBreakdown.find((x) => x.key === "purchaseContext");
    expect(purU?.state).toBe("unavailable");
    expect(purN?.state).toBe("measured");
  });

  it("new supplier: history criteria not_applicable, not zero penalty", () => {
    const facts = {
      name: "جدید",
      domain: "new.ir",
      sources: ["google"],
      searchedSources: 2,
      rank: 5,
      textMatch: 0.7,
      external: { ai_relevance: { value: 0.75 } },
    };
    const legacy = scoreCandidate(cfg, facts);
    const deal = legacy.breakdown.find((b) => b.id === "deal_history");
    expect(deal?.skipped).toBe(true);
    expect(legacy.score).toBeGreaterThan(40);
  });

  it("SEO unchecked google: not weak rank", () => {
    const rep: SeoAnalysisReport = {
      ...okReport(),
      google: {
        keywords: [{ keyword: "k", observedPosition: null, kind: "unavailable", outcome: "unchecked", note: "" }],
        organicTraffic: emptyGoogleSection().organicTraffic,
      },
    };
    const f = computeScoreFamiliesV3({ cfg, facts: { name: "a", domain: "a.ir" }, report: rep, purchases: purchasesUnknown() });
    const g = f.seoHealth.criteriaBreakdown.find((x) => x.key === "google");
    expect(g?.state).toBe("not_checked");
    expect(g?.value).toBeNull();
    expect(f.seoHealth.criteriaBreakdown.filter((x) => x.state === "measured").length).toBeGreaterThanOrEqual(2);
  });

  it("SEO incomplete: fewer than 2 pillars", () => {
    const f = computeScoreFamiliesV3({
      cfg,
      facts: { name: "a", domain: "a.ir" },
      report: null,
      purchases: purchasesUnknown(),
    });
    expect(f.seoHealth.status).toBe("insufficient_evidence");
    expect(f.seoHealth.displayScore).toBeNull();
  });

  it("uses backlink seoFacts for external pillar when report missing", () => {
    const f = computeScoreFamiliesV3({
      cfg,
      facts: { name: "a", domain: "a.ir" },
      report: null,
      seoFacts: { referringHosts: 2, reportageHosts: 1, samples: [] },
      purchases: purchasesUnknown(),
    });
    const ext = f.seoHealth.criteriaBreakdown.find((x) => x.key === "external");
    expect(ext?.state).toBe("measured");
    expect(ext?.value).not.toBeNull();
    expect(["provisional", "insufficient_evidence"]).toContain(f.seoHealth.status);
  });

  it("weak seo strong commercial still needs sales gates", () => {
    const weak: SeoAnalysisReport = {
      ...okReport(),
      internal: parseInternalSeo("<html><body><p>x</p></body></html>", "https://a.ir/"),
    };
    const f = computeScoreFamiliesV3({
      cfg,
      facts: { name: "a", domain: "a.ir", textMatch: 0.9, external: { ai_relevance: { value: 0.9 } } },
      report: weak,
      purchases: { ...purchasesUnknown(), status: "none", purchaseCount: 0, totalAmountRials: 0 },
    });
    if (f.salesOpportunity.displayScore != null) {
      expect(f.salesOpportunity.displayScore).toBeLessThan(100);
    }
  });

  it("invalid custom weights rejected", () => {
    const issues = validateSeoDiscoveryWeights({
      seoHealth: { internal: -1, technical: 0, external: 0, google: 0 },
      salesOpportunity: { needFit: NaN, commercial: 0, tribuneServiceGap: 0, purchaseContext: 0 },
    });
    expect(issues.length).toBeGreaterThan(2);
  });

  it("snapshot isolation: two overrides do not bleed", () => {
    const a = applyOverrides(cfg, { discoveryRun: { goal: "balanced", scoringEngineVersion: "v3" } });
    const b = applyOverrides(cfg, { discoveryRun: { goal: "sales_opportunity", scoringEngineVersion: "legacy" } });
    expect(a.discoveryRun?.goal).toBe("balanced");
    expect(b.discoveryRun?.scoringEngineVersion).toBe("legacy");
  });

  it("historical legacy scores unchanged when v3 wrapped", () => {
    const legacy = computeSeoDiscoveryScores({
      report: okReport(),
      textMatch: 0.5,
      purchases: purchasesUnknown(),
      barterRules: [],
    });
    const fam = computeScoreFamiliesV3({
      cfg,
      facts: { name: "a", domain: "a.ir", textMatch: 0.5 },
      report: okReport(),
      purchases: purchasesUnknown(),
    });
    const merged = applyV3ToDiscoveryScores(legacy, fam);
    expect(merged.barterEligibility).toBe(legacy.barterEligibility);
    expect(merged.breakdown).toEqual(legacy.breakdown);
  });

  it("legacy ranking score stable with v3 families", () => {
    const facts = {
      name: "a",
      domain: "a.ir",
      sources: ["google"],
      searchedSources: 2,
      textMatch: 0.8,
      external: { ai_relevance: { value: 0.85 } },
    };
    const before = scoreCandidate(cfg, facts).score;
    computeScoreFamiliesV3({ cfg, facts, purchases: purchasesUnknown() });
    expect(scoreCandidate(cfg, facts).score).toBe(before);
  });

  it("phase 1B gate regression", () => {
    const cfg2 = defaultScoringConfig();
    const f = {
      name: "x",
      domain: "x.ir",
      exactProduct: false,
      sameCategory: false,
      sameGroup: false,
      textMatch: 0,
      external: { ai_relevance: { value: 0.2 } },
    };
    expect(passesProductRelevanceGate(cfg2, f)).toBe(false);
  });

  it("previewScoreDelta pure without side effects", () => {
    const facts = { name: "a", domain: "a.ir", exactProduct: true, calls: 2, answered: 2, deals: 1 };
    const d = previewScoreDelta(cfg, facts, { weights: { deal_history: 90 } }, { purchases: purchasesUnknown() });
    expect(d.legacyNeedScore).not.toBe(d.legacyNeedScoreAfter);
  });

  it("sales ignores insufficient need fit", () => {
    const needBad: ScoreFamilyResult = {
      rawScore: 90,
      displayScore: null,
      weightedCoverage: 0.2,
      validWeightedCoverage: 0.2,
      measuredCount: 1,
      applicableCount: 4,
      confidence: 0.3,
      status: "insufficient_evidence",
      criteriaBreakdown: [],
      evidenceSources: [],
      computedAt: "2026-01-01T00:00:00.000Z",
      engineVersion: "v3",
    };
    const runAt = "2026-06-01T12:00:00.000Z";
    const sales = computeSalesOpportunityFamilyV3(
      needBad,
      okReport(),
      null,
      purchasesUnknown(),
      5,
      true,
      DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS,
      new Set(),
      resolveEffectiveV3Thresholds(),
      runAt,
      { runAt, seoAnalysisAt: okReport().analyzedAt },
    );
    expect(sales.criteriaBreakdown.find((x) => x.key === "needFit")?.state).not.toBe("measured");
    expect(sales.displayScore).toBeNull();
    expect(sales.status).toBe("insufficient_evidence");
  });

  it("gap does not count as independent commercial evidence", () => {
    const needBad: ScoreFamilyResult = {
      rawScore: null,
      displayScore: null,
      weightedCoverage: 0,
      validWeightedCoverage: 0,
      measuredCount: 0,
      applicableCount: 0,
      confidence: 0,
      status: "insufficient_evidence",
      criteriaBreakdown: [],
      evidenceSources: [],
      computedAt: "2026-01-01T00:00:00.000Z",
      engineVersion: "v3",
    };
    const runAt = "2026-06-01T12:00:00.000Z";
    const sales = computeSalesOpportunityFamilyV3(
      needBad,
      okReport(),
      null,
      purchasesUnknown(),
      5,
      true,
      DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS,
      new Set(),
      resolveEffectiveV3Thresholds(),
      runAt,
      { runAt, seoAnalysisAt: okReport().analyzedAt },
    );
    const measured = sales.criteriaBreakdown.filter((x) => x.state === "measured").map((x) => x.key);
    expect(measured).toContain("commercial");
    expect(measured).not.toContain("needFit");
    expect(sales.measuredCount).toBeLessThan(2);
    expect(sales.displayScore).toBeNull();
  });

  it("override cannot lower minimum sales evidence thresholds", () => {
    const t = resolveEffectiveV3Thresholds({ salesMinWeightedCoverage: 0.1, salesMinMeasuredCriteria: 1 });
    expect(t.salesMinWeightedCoverage).toBeGreaterThanOrEqual(DEFAULT_V3_THRESHOLDS.salesMinWeightedCoverage);
    expect(t.salesMinMeasuredCriteria).toBeGreaterThanOrEqual(2);
  });

  it("display helper avoids legacy fallback on null", () => {
    expect(formatDiscoverySubscoreDisplay(null, "unknown", "insufficient_evidence")).toBe("شواهد ناکافی");
    expect(formatDiscoverySubscoreDisplay(100, "ok", "insufficient_evidence", { engineV3: true })).toBe("شواهد ناکافی");
  });

  it("sales sort ranks null display after scored", () => {
    const a = { score: 50, discoveryScores: { salesOpportunityScore: 80, scoreFamilies: { salesOpportunity: { displayScore: 80 } } } };
    const b = { score: 90, discoveryScores: { salesOpportunityScore: null, scoreFamilies: { salesOpportunity: { displayScore: null } } } };
    expect(compareDiscoveryBySalesOpportunity(a as never, b as never)).toBeLessThan(0);
  });

  it("exports numeric comparison table (fixture)", () => {
    const pirhadi = {
      name: "پیرهادی",
      domain: "pirhadicenter.com",
      sources: ["google"],
      searchedSources: 2,
      textMatch: 1,
      external: { ai_relevance: { value: 0.96 } },
    };
    const legacySales = computeSeoDiscoveryScores({ report: null, textMatch: 1, purchases: purchasesUnknown(), barterRules: [] }).salesOpportunityScore;
    const v3 = computeScoreFamiliesV3({ cfg, facts: pirhadi, purchases: purchasesUnknown() });
    const row = {
      sample: "pirhadi_fixture",
      productMatch: Math.round((evalProductMatch(pirhadi).value ?? 0) * 100),
      legacyNeed: scoreCandidate(cfg, pirhadi).score,
      needDisplay: v3.needFit.displayScore,
      legacySales,
      salesDisplay: v3.salesOpportunity.displayScore,
      note: "شبیه‌سازی — داده UI واقعی ممکن است غنی‌تر باشد",
    };
    expect(row.legacySales).toBe(100);
    expect(row.salesDisplay).toBeNull();
    expect(row.productMatch).toBeGreaterThan(85);
  });
});
describe("sales evidence without paid analysis", () => {
  function run(hosts: number | null, disabled: string[] = [], siteText = "ثبت سفارش آنلاین و وبلاگ") {
    return computeScoreFamiliesV3({
      cfg: defaultScoringConfig(),
      facts: { name: "چاپ", domain: "print.example", siteText, textMatch: 1, sources: ["google"],
        searchedSources: 2, exactProduct: true, productNameMatch: true, external: { ai_relevance: { value: 0.96 } } },
      report: null, seoFacts: { reportageHosts: hosts, referringHosts: 5 },
      purchases: { ...purchasesUnknown(), integrationStatus: "integration_disabled" },
      disabledSeoDiscovery: disabled,
    }).salesOpportunity;
  }

  it("normalizes available weights with CRM disconnected", () => {
    const score = run(3);
    expect(score.displayScore).not.toBeNull();
    expect(score.validWeightedCoverage).toBe(1);
    const rows = score.criteriaBreakdown;
    expect(rows.find(r => r.key === "purchaseContext")?.value).toBeNull();
    expect(score.displayScore).toBe(Math.round(rows.reduce((s,r) => s + r.weight * (r.value ?? 0), 0) / 0.8));
  });

  it("rewards documented advertising without counting ordinary links as ads", () => {
    expect(run(4).rawScore!).toBeGreaterThan(run(1).rawScore!);
    expect(run(0).criteriaBreakdown.find(r => r.key === "advertising")?.value).toBeNull();
    expect(run(4, ["advertising"]).rawScore).toBe(run(1, ["advertising"]).rawScore);
  });

  it("does not assign a sales priority on product match and links alone", () => {
    expect(run(3, [], "").displayScore).toBeNull();
  });
});

it("uses updated sales and SEO while retaining the original discovery fit", () => {
  const purchases = purchasesUnknown();
  const legacy = computeSeoDiscoveryScores({ report: null, purchases, barterRules: [] });
  const families = computeScoreFamiliesV3({
    cfg: defaultScoringConfig(), facts: { name: "چاپ", domain: "print.example" }, report: null, purchases,
  });
  const original = applyV3ToDiscoveryScores(legacy, families);
  const updated = applyV3ToDiscoveryScores(legacy, {
    ...families, needFit: { ...families.needFit, displayScore: 33 },
    salesOpportunity: { ...families.salesOpportunity, displayScore: 71 },
    seoHealth: { ...families.seoHealth, displayScore: 60 },
  });
  const card = scoresForSupplierCard(original, { sections: {}, enrichmentScores: updated });
  expect(card?.scoreFamilies?.needFit).toEqual(families.needFit);
  expect(card?.salesOpportunityScore).toBe(71);
  expect(card?.seoHealthScore).toBe(60);
  expect(original.salesOpportunityScore).toBeNull();
});

it("scores a historical title-only report without fabricating missing pillars", () => {
  const report = {
    status: "ok", analyzedAt: new Date().toISOString(),
    internal: { title: { kind: "documented", value: "فروشگاه قدیمی" } },
  } as SeoAnalysisReport;
  const purchases = purchasesUnknown();
  const input = { report, purchases, seoFacts: { reportageHosts: 2, referringHosts: 4 } };
  expect(computeSeoDiscoveryScores({ ...input, barterRules: [] }).seoHealthScore).not.toBe(0);
  const score = computeScoreFamiliesV3({
    ...input, cfg: defaultScoringConfig(), facts: { name: "فروشگاه", domain: "store.example" },
  });
  expect(score.salesOpportunity.criteriaBreakdown.find(r => r.key === "advertising")?.value).toBe(75);
  expect(score.seoHealth.criteriaBreakdown.find(r => r.key === "technical")?.value).toBeNull();
});
