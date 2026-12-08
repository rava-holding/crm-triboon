import { describe, expect, it } from "vitest";
import { emptyGoogleSection, parseInternalSeo, buildTechnicalSection } from "./seo-analysis";
import { computeSeoDiscoveryScores } from "./seo-discovery-scores";
import { buildProfessionalSalesBrief, professionalSalesBriefAllowed } from "./professional-sales-brief";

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

const sampleScores = () => computeSeoDiscoveryScores({
  report: {
    status: "ok",
    analyzedAt: new Date().toISOString(),
    internal: parseInternalSeo("<html><head><title>T</title></head><body><h1>x</h1><p>y</p></body></html>", "https://a.ir/"),
    technical: buildTechnicalSection({ httpStatus: 200, htmlFetchMs: 1, robots: { allowsAll: true, disallowRoot: false, sitemapUrls: [] }, sitemapReachable: true, sitemapUrl: "https://a.ir/sitemap.xml", canonical: "https://a.ir/", schemaTypes: [], mobileViewport: true, pageSpeedEnabledSetting: false }),
    google: emptyGoogleSection(),
    external: { referringHosts: { value: 0, kind: "documented" }, reportageHosts: { value: 0, kind: "documented" }, followedHosts: { value: 0, kind: "documented" }, documented: [], inferred: [], brandMention: { value: null, kind: "unavailable" } },
    technologies: { value: [], kind: "documented" },
  },
  textMatch: 0.7,
  purchases: purchasesUnknown(),
  barterRules: [{ id: "1", label: "مجاز", status: "allowed" }],
  seoFacts: { referringHosts: 0, reportageHosts: 0 },
});

describe("professional sales brief", () => {
  it("does not allow pitch without coverage", () => {
    expect(professionalSalesBriefAllowed({ supplierName: "x", discoveryScores: null })).toBe(false);
  });

  it("builds structured brief with limitations", () => {
    const scores = sampleScores();
    const brief = buildProfessionalSalesBrief({ supplierName: "تست", domain: "test.ir", discoveryScores: scores, seoFacts: { referringHosts: 0, reportageHosts: 0 } });
    expect(brief.aiMock.used).toBe(false);
    expect(brief.limitations.some((l) => /ساختگی/.test(l))).toBe(true);
    expect(professionalSalesBriefAllowed({ supplierName: "تست", discoveryScores: scores })).toBe(true);
  });
});