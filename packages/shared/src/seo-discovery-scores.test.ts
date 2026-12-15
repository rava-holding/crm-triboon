import { describe, expect, it } from "vitest";
import { emptyGoogleSection, parseInternalSeo, type SeoAnalysisReport } from "./seo-analysis";
import { buildTechnicalSection } from "./seo-analysis";
import { manualSeoGrades, computeSeoDiscoveryScores, evaluateBarterEligibility } from "./seo-discovery-scores";

const okReport = (patch: Partial<SeoAnalysisReport> = {}): SeoAnalysisReport => ({
  status: "ok",
  analyzedAt: new Date().toISOString(),
  internal: parseInternalSeo("<html><head><title>فروشگاه بزرگ روغن موتور</title><meta name='description' content='توضیح کافی برای فروش روغن و لوازم خودرو در سراسر کشور'></head><body><h1>روغن</h1><p>محصول</p></body></html>", "https://shop.ir/"),
  technical: buildTechnicalSection({ httpStatus: 200, htmlFetchMs: 100, robots: null, sitemapReachable: true, sitemapUrl: "https://shop.ir/sitemap.xml", canonical: "https://shop.ir/", schemaTypes: ["Organization"], mobileViewport: true, pageSpeedEnabledSetting: false }),
  google: { keywords: [{ keyword: "روغن", observedPosition: 2, kind: "documented", outcome: "ranked", note: "mock" }], organicTraffic: emptyGoogleSection().organicTraffic },
  external: { referringHosts: { value: 3, kind: "documented" }, reportageHosts: { value: 1, kind: "documented" }, followedHosts: { value: 2, kind: "documented" }, documented: [], inferred: [], brandMention: { value: null, kind: "unavailable" } },
  technologies: { value: [{ name: "WooCommerce", category: "cms", kind: "documented" }], kind: "documented" },
  ...patch,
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

describe("computeSeoDiscoveryScores", () => {
  it("high seo health but low sales when need fit is weak", () => {
    const r = computeSeoDiscoveryScores({ report: okReport(), textMatch: 0.15, purchases: purchasesUnknown(), barterRules: [] });
    expect((r.seoHealthScore ?? 0) > 60).toBe(true);
    expect((r.salesOpportunityScore ?? 100) < 45).toBe(true);
  });

  it("low seo health but decent sales when need and commercial signals strong", () => {
    const weak = okReport({
      internal: parseInternalSeo("<html><body><p>x</p></body></html>", "https://shop.ir/"),
      google: { keywords: [{ keyword: "k", observedPosition: null, kind: "documented", outcome: "not_in_serp", note: "" }], organicTraffic: emptyGoogleSection().organicTraffic },
    });
    const r = computeSeoDiscoveryScores({ report: weak, textMatch: 0.85, purchases: { ...purchasesUnknown(), status: "none", purchaseCount: 0, totalAmountRials: 0 }, barterRules: [] });
    expect((r.seoHealthScore ?? 100) < 55).toBe(true);
    expect((r.salesOpportunityScore ?? 0) > 50).toBe(true);
  });

  it("high scores but barter disallowed when DNC", () => {
    const r = computeSeoDiscoveryScores({ report: okReport(), textMatch: 0.9, purchases: purchasesUnknown(), barterRules: [{ id: "a", label: "مجاز", status: "allowed" }], doNotContact: true });
    expect(r.barterEligibility).toBe("disallowed");
    expect(r.salesOpportunityScore).toBeGreaterThan(50);
  });

  it("incomplete seo marks provisional health", () => {
    const r = computeSeoDiscoveryScores({
      report: { ...okReport(), status: "error", reason: "fail", google: emptyGoogleSection(), external: okReport().external },
      purchases: purchasesUnknown(),
      barterRules: [],
    });
    expect(r.seoHealthStatus).not.toBe("ok");
  });

  it("unknown purchases vs confirmed none", () => {
    const unknown = computeSeoDiscoveryScores({ report: okReport(), textMatch: 0.5, purchases: purchasesUnknown(), barterRules: [] });
    const none = computeSeoDiscoveryScores({
      report: okReport(),
      textMatch: 0.5,
      purchases: { ...purchasesUnknown(), status: "none", purchaseCount: 0, totalAmountRials: 0 },
      barterRules: [],
    });
    expect(unknown.tribunePurchases.status).toBe("unknown");
    expect(none.tribunePurchases.status).toBe("none");
    expect((none.salesOpportunityScore ?? 0) >= (unknown.salesOpportunityScore ?? 0)).toBe(true);
  });

  it("barter unknown without rules", () => {
    expect(evaluateBarterEligibility({ rules: [], purchases: purchasesUnknown() }).status).toBe("unknown");
  });
});
it("withholds overall SEO until every requested check is finished", () => {
  const done = { status: "done" };
  const partial = { on_page_seo: done, technical_seo: done, broken_links: done, open_page_score: done };
  expect(manualSeoGrades(okReport(), null, partial).total).toBeNull();
  const all = manualSeoGrades(okReport(), null, { ...partial, backlink_evidence: done });
  expect(all.total).toBe(Math.round(all.on_page! * .3 + all.off_page! * .4 + all.technical! * .3));
});

it("counts measured discovery links as external SEO, including zero, without fabricating authority", () => {
  for (const n of [0, 1, 25]) {
    const facts = { referringHosts: n, reportageHosts: 0 };
    const external = manualSeoGrades(null, facts);
    expect(external.off_page).toBeGreaterThan(0);
    expect(external.total).toBeNull();
    const done = { status: "done" };
    expect(manualSeoGrades(okReport(), facts, { on_page_seo: done, technical_seo: done, broken_links: done }).total).toBeGreaterThan(0);
  }
  expect(manualSeoGrades(null, { opr: 8 }).off_page).toBeNull();
  expect(manualSeoGrades(null, { referringHosts: null, reportageHosts: null }).off_page).toBeNull();
});
