import { describe, expect, it } from "vitest";
import {
  applyOverrides,
  defaultScoringConfig,
  scoreCandidate,
  sanitizeConfig,
  type CandidateFacts,
} from "./scoring";
import {
  compareDiscoveryByRunRank,
  discoveryGoalOverrides,
  effectiveSeoDiscoveryWeights,
  prioritizeForSupplementalAnalysis,
} from "./discovery-scoring-goals";
import { computeSeoDiscoveryScores } from "./seo-discovery-scores";
import { buildSeoDiscoveryScoreExplanation } from "./seo-discovery-score-config";
import { emptyGoogleSection, parseInternalSeo, buildTechnicalSection, type SeoAnalysisReport } from "./seo-analysis";

const okReport = (): SeoAnalysisReport => ({
  status: "ok",
  analyzedAt: new Date().toISOString(),
  internal: parseInternalSeo("<html><head><title>فروشگاه بزرگ</title><meta name='description' content='توضیح کافی برای فروش روغن و لوازم خودرو در سراسر کشور'></head><body><h1>روغن</h1></body></html>", "https://a.ir/"),
  technical: buildTechnicalSection({ httpStatus: 200, htmlFetchMs: 100, robots: null, sitemapReachable: true, sitemapUrl: "https://a.ir/s", canonical: "https://a.ir/", schemaTypes: ["Organization"], mobileViewport: true, pageSpeedEnabledSetting: false }),
  google: { keywords: [{ keyword: "روغن", observedPosition: 2, kind: "documented", outcome: "ranked", note: "" }], organicTraffic: emptyGoogleSection().organicTraffic },
  external: { referringHosts: { value: 3, kind: "documented" }, reportageHosts: { value: 0, kind: "documented" }, followedHosts: { value: 2, kind: "documented" }, documented: [], inferred: [], brandMention: { value: null, kind: "unavailable" } },
  technologies: { value: [{ name: "WooCommerce", category: "cms", kind: "documented" }], kind: "documented" },
});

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

const factsA: CandidateFacts = { name: "الف", domain: "a.ir", exactProduct: true, calls: 10, answered: 9, deals: 2, partner: true };
const factsB: CandidateFacts = { name: "ب", domain: "b.ir", exactProduct: true, calls: 2, answered: 1, deals: 0, partner: false };
const factsC: CandidateFacts = { name: "ج", domain: "c.ir", exactProduct: false, calls: 0, answered: 0, deals: 0, partner: false };

describe("discovery scoring customization", () => {
  it("weight change shifts need-match score predictably", () => {
    const base = defaultScoringConfig();
    const low = scoreCandidate(base, factsB).score;
    const ov = applyOverrides(base, { weights: { deal_history: 90, answer_rate: 5 } });
    const high = scoreCandidate(ov, factsB).score;
    const ov2 = applyOverrides(base, { weights: { deal_history: 5, answer_rate: 90 } });
    const high2 = scoreCandidate(ov2, factsB).score;
    expect(high).toBeLessThan(high2);
    expect(low).toBeLessThan(high2);
  });

  it("disabling criterion removes it from breakdown average", () => {
    const base = defaultScoringConfig();
    const full = scoreCandidate(base, factsA);
    const off = scoreCandidate(applyOverrides(base, { disable: ["deal_history"] }), factsA);
    const fullDeal = full.breakdown.find((b) => b.id === "deal_history");
    const offDeal = off.breakdown.find((b) => b.id === "deal_history");
    expect(fullDeal && !fullDeal.skipped).toBe(true);
    expect(offDeal?.skipped || offDeal === undefined).toBe(true);
    expect(off.score).not.toBe(full.score);
  });

  it("sales goal reorder beats supplier goal on commercial-heavy sample", () => {
    const report = okReport();
    const buildDs = (textMatch: number) =>
      computeSeoDiscoveryScores({ report, textMatch, purchases: { ...purchasesUnknown(), status: "none", purchaseCount: 0, totalAmountRials: 0 }, barterRules: [] });
    const supplier = { kind: "web" as const, score: 82, discoveryScores: buildDs(0.35) };
    const sales = { kind: "web" as const, score: 58, discoveryScores: buildDs(0.88) };
    const byNeed = compareDiscoveryByRunRank(supplier, sales, "need_match");
    const bySales = compareDiscoveryByRunRank(supplier, sales, "sales_opportunity");
    expect(byNeed).toBeLessThan(0);
    expect(bySales).toBeGreaterThan(0);
  });

  it("parallel job snapshots do not bleed settings", () => {
    const base = defaultScoringConfig();
    const j1 = sanitizeConfig(applyOverrides(base, discoveryGoalOverrides("best_supplier", base)));
    const j2 = sanitizeConfig(applyOverrides(base, discoveryGoalOverrides("sales_opportunity", base)));
    expect(j1.discoveryRun?.goal).toBe("best_supplier");
    expect(j2.discoveryRun?.goal).toBe("sales_opportunity");
    expect(j1.criteria.find((c) => c.id === "product_match")?.weight).toBeGreaterThan(
      j2.criteria.find((c) => c.id === "product_match")!.weight,
    );
  });

  it("explanation uses stored weights snapshot not live settings", () => {
    const r = computeSeoDiscoveryScores({
      report: okReport(),
      textMatch: 0.5,
      purchases: purchasesUnknown(),
      barterRules: [],
      weights: { seoHealth: { internal: 0.5, technical: 0.1, external: 0.2, google: 0.2 }, salesOpportunity: { needFit: 0.4, commercial: 0.3, tribuneServiceGap: 0.2, purchaseContext: 0.1 } },
    });
    const ex = buildSeoDiscoveryScoreExplanation(r);
    const internal = ex.seoHealthRows.find((row) => row.key === "internal");
    expect(internal?.sharePercent).toBeGreaterThan(35);
    expect(r.weightsSnapshot?.seoHealth.internal).toBe(0.5);
  });

  it("sales goal reorders supplemental proxy without changing list size", () => {
    const base = defaultScoringConfig();
    const salesCfg = applyOverrides(base, discoveryGoalOverrides("sales_opportunity", base));
    const strongNeed = {
      score: 78,
      breakdown: [
        { id: "pm", kind: "product_match" as const, label: "", mode: "bonus" as const, weight: 10, value: 1, points: 38, note: "" },
        { id: "dh", kind: "deal_history" as const, label: "", mode: "bonus" as const, weight: 10, value: 1, points: 20, note: "" },
        { id: "seo", kind: "seo_activity" as const, label: "", mode: "bonus" as const, weight: 10, value: 0.2, points: 4, note: "" },
      ],
    };
    const seoOnly = {
      score: 62,
      breakdown: [{ id: "b", kind: "seo_activity" as const, label: "", mode: "bonus" as const, weight: 10, value: 1, points: 58, note: "" }],
    };
    const ordered = prioritizeForSupplementalAnalysis(salesCfg, [seoOnly, strongNeed]);
    expect(ordered[0]).toBe(strongNeed);
    expect(ordered.length).toBe(2);
  });

  it("disabled seo pillar excluded from weighted health", () => {
    const w = effectiveSeoDiscoveryWeights({ disableSeoDiscovery: ["google"] }, {
      seoHealth: { internal: 0.25, technical: 0.25, external: 0.25, google: 0.25 },
      salesOpportunity: { needFit: 0.25, commercial: 0.25, tribuneServiceGap: 0.25, purchaseContext: 0.25 },
    });
    expect(w.weights.seoHealth.google).toBe(0);
    const scores = computeSeoDiscoveryScores({
      report: okReport(),
      textMatch: 0.4,
      purchases: purchasesUnknown(),
      barterRules: [],
      weights: w.weights,
      disabledSeoDiscovery: ["google"],
    });
    expect(scores.breakdown.seoHealth.weightsUsed.google ?? 0).toBe(0);
  });
});

describe("proof table — three candidates", () => {
  it("documents before/after goal and weight effects", () => {
    const base = defaultScoringConfig();
    const supplierCfg = applyOverrides(base, discoveryGoalOverrides("best_supplier", base));
    const salesCfg = applyOverrides(base, discoveryGoalOverrides("sales_opportunity", base));
    const rows = [
      { label: "الف (سابقه قوی)", facts: factsA },
      { label: "ب (میانه)", facts: factsB },
      { label: "ج (ضعیف)", facts: factsC },
    ];
    const table = rows.map((r) => ({
      name: r.label,
      balanced: scoreCandidate(base, r.facts).score,
      bestSupplier: scoreCandidate(supplierCfg, r.facts).score,
      salesGoal: scoreCandidate(salesCfg, r.facts).score,
    }));
    expect(table[0]!.bestSupplier).toBeGreaterThan(table[1]!.bestSupplier);
    expect(table[2]!.salesGoal).toBeLessThan(table[0]!.salesGoal);
    // eslint-disable-next-line no-console
    console.table(table);
  });
});