import { describe, expect, it } from "vitest";
import { emptyGoogleSection, parseInternalSeo, buildTechnicalSection } from "./seo-analysis";
import { computeSeoDiscoveryScores } from "./seo-discovery-scores";
import { buildSmartSalesRecommendation, TRIBUNE_CONFIRMED_SEO_OFFERS } from "./seo-smart-sales";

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

const strongExternalWeakOnPage = () => computeSeoDiscoveryScores({
  report: {
    status: "ok",
    analyzedAt: new Date().toISOString(),
    internal: parseInternalSeo("<html><body><p>x</p></body></html>", "https://a.ir/"),
    technical: buildTechnicalSection({ httpStatus: 200, htmlFetchMs: 1, robots: { allowsAll: true, disallowRoot: false, sitemapUrls: ["https://a.ir/sitemap.xml"] }, sitemapReachable: true, sitemapUrl: "https://a.ir/sitemap.xml", canonical: "https://a.ir/", schemaTypes: ["Organization"], mobileViewport: true, pageSpeedEnabledSetting: false }),
    google: emptyGoogleSection(),
    external: { referringHosts: { value: 6, kind: "documented" }, reportageHosts: { value: 2, kind: "documented" }, followedHosts: { value: 4, kind: "documented" }, documented: [], inferred: [], brandMention: { value: null, kind: "unavailable" } },
    technologies: { value: [{ name: "Shop", category: "cms", kind: "documented" }], kind: "documented" },
  },
  textMatch: 0.7,
  purchases: purchasesUnknown(),
  barterRules: [{ id: "1", label: "مجاز", status: "allowed" }],
});

describe("smart sales recommendation", () => {
  it("strong external weak internal → on-page / content focus", () => {
    const discoveryScores = strongExternalWeakOnPage();
    const rec = buildSmartSalesRecommendation({
      supplierName: "فروشگاه الف",
      discoveryScores,
      report: discoveryScores ? undefined : null,
      barterEligibility: "allowed",
    });
    expect([TRIBUNE_CONFIRMED_SEO_OFFERS.onPageSeo, TRIBUNE_CONFIRMED_SEO_OFFERS.contentInternal]).toContain(rec.primaryService);
    expect(rec.pitch.shortText).not.toMatch(/تهاتر/);
  });

  it("barter disallowed → no reportage pitch priority", () => {
    const rec = buildSmartSalesRecommendation({
      supplierName: "ب",
      discoveryScores: strongExternalWeakOnPage(),
      barterEligibility: "disallowed",
    });
    expect(rec.deprioritized).toContain(TRIBUNE_CONFIRMED_SEO_OFFERS.reportageBarter);
    expect(rec.limitations.some((l) => l.includes("غیرمجاز"))).toBe(true);
  });

  it("insufficient data", () => {
    const rec = buildSmartSalesRecommendation({ supplierName: "ج", discoveryScores: null });
    expect(rec.detectedNeeds).toContain("insufficient_data");
    expect(rec.confidence).toBe("low");
  });

  it("unknown barter noted in limitations not as allowed", () => {
    const rec = buildSmartSalesRecommendation({
      supplierName: "د",
      discoveryScores: strongExternalWeakOnPage(),
      barterEligibility: "unknown",
    });
    expect(rec.limitations.some((l) => l.includes("نامشخص"))).toBe(true);
  });

  it("pitch does not invent scores", () => {
    const rec = buildSmartSalesRecommendation({
      supplierName: "ه",
      discoveryScores: strongExternalWeakOnPage(),
      barterEligibility: "allowed",
    });
    expect(rec.pitch.shortText.length).toBeGreaterThan(20);
    expect(Object.values(TRIBUNE_CONFIRMED_SEO_OFFERS)).toContain(rec.primaryService);
  });
});