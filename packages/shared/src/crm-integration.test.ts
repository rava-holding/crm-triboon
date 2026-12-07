import { describe, expect, it } from "vitest";
import {
  CRM_PURCHASE_STALE_MS_DEFAULT,
  disabledLookup,
  httpStatusToIntegrationStatus,
  isCrmEvidenceStale,
  matchCrmCustomer,
  tribunePurchasesFromLookup,
  type CrmCustomerSnapshot,
  type CrmLookupResult,
} from "./crm-integration";
import { computeScoreFamiliesV3 } from "./scoring-engine-v3";
import { defaultScoringConfig } from "./scoring";
import type { SeoAnalysisReport } from "./seo-analysis";
import { buildTechnicalSection, emptyGoogleSection, parseInternalSeo } from "./seo-analysis";

const cfg = defaultScoringConfig();

const customer = (over: Partial<CrmCustomerSnapshot> = {}): CrmCustomerSnapshot => ({
  externalId: "ext-1",
  businessName: "فروشگاه",
  domain: "shop.ir",
  customerStatus: "active",
  lastActivityAt: "2025-01-01T00:00:00.000Z",
  purchaseHistory: [],
  purchaseCount: 2,
  serviceTypes: ["رپورتاژ"],
  lastPurchaseAt: "2024-12-01T00:00:00.000Z",
  totalAmount: 5_000_000,
  currency: "IRR",
  fetchedAt: new Date().toISOString(),
  source: "crm-triboon",
  trust: "documented",
  cooperationHistory: null,
  ...over,
});

const okReport = (): SeoAnalysisReport => ({
  status: "ok",
  analyzedAt: new Date().toISOString(),
  internal: parseInternalSeo("<html><head><title>t</title></head><body><p>x</p></body></html>", "https://s.ir/"),
  technical: buildTechnicalSection({ httpStatus: 200, htmlFetchMs: 50, robots: null, sitemapReachable: true, sitemapUrl: null, canonical: null, schemaTypes: [], mobileViewport: true, pageSpeedEnabledSetting: false }),
  google: { keywords: [{ keyword: "k", observedPosition: 3, kind: "documented", outcome: "ranked", note: "" }], organicTraffic: emptyGoogleSection().organicTraffic },
  external: { referringHosts: { value: 2, kind: "documented" }, reportageHosts: { value: 0, kind: "documented" }, followedHosts: { value: 1, kind: "documented" }, documented: [], inferred: [], brandMention: { value: null, kind: "unavailable" } },
  technologies: { value: [{ name: "WooCommerce", category: "cms", kind: "documented" }], kind: "documented" },
});

describe("crm integration contract", () => {
  it("integration disabled and not configured", () => {
    const a = tribunePurchasesFromLookup(disabledLookup("integration_disabled"));
    const b = tribunePurchasesFromLookup(disabledLookup("not_configured"));
    expect(a.status).toBe("unknown");
    expect(b.integrationStatus).toBe("not_configured");
  });

  it("customer not found does not mean no purchases", () => {
    const p = tribunePurchasesFromLookup({
      status: "not_found",
      customer: null,
      match: { kind: "none", note: "" },
    });
    expect(p.status).toBe("unknown");
    expect(p.purchaseCount).toBeNull();
  });

  it("ambiguous match stays unknown", () => {
    const p = tribunePurchasesFromLookup({
      status: "ambiguous",
      customer: null,
      match: { kind: "ambiguous", candidateExternalIds: ["a", "b"], note: "" },
    });
    expect(p.status).toBe("unknown");
    expect(p.integrationStatus).toBe("ambiguous");
  });

  it("confirmed no purchases", () => {
    const p = tribunePurchasesFromLookup({
      status: "no_purchases_confirmed",
      customer: customer({ purchaseCount: 0, purchaseHistory: [] }),
      match: { kind: "by_domain", note: "" },
    });
    expect(p.status).toBe("none");
    expect(p.purchaseCount).toBe(0);
  });

  it("purchases found and purchase history unknown", () => {
    const known = tribunePurchasesFromLookup({
      status: "purchases_found",
      customer: customer(),
      match: { kind: "by_domain", note: "" },
    });
    expect(known.status).toBe("known");
    const unk = tribunePurchasesFromLookup({
      status: "purchase_history_unknown",
      customer: customer({ purchaseCount: null, purchaseHistory: [] }),
      match: { kind: "by_domain", note: "" },
    });
    expect(unk.status).toBe("unknown");
  });

  it("HTTP errors map to service/auth without zero purchase score", () => {
    expect(httpStatusToIntegrationStatus(401)).toBe("authentication_failed");
    expect(httpStatusToIntegrationStatus(429)).toBe("service_unavailable");
    for (const status of [401, 429, 500] as const) {
      const p = tribunePurchasesFromLookup({
        status: httpStatusToIntegrationStatus(status),
        customer: null,
        match: { kind: "none", note: "" },
      });
      expect(p.status).toBe("unknown");
      expect(p.purchaseCount).toBeNull();
    }
  });

  it("stale evidence", () => {
    const old = new Date(Date.now() - CRM_PURCHASE_STALE_MS_DEFAULT - 1000).toISOString();
    const p = tribunePurchasesFromLookup({
      status: "purchases_found",
      customer: customer({ fetchedAt: old }),
      match: { kind: "by_domain", note: "" },
    });
    expect(p.integrationStatus).toBe("stale");
    expect(isCrmEvidenceStale(old, CRM_PURCHASE_STALE_MS_DEFAULT)).toBe(true);
  });

  it("customer matching: external id, domain, conflict, ambiguous", () => {
    const candidates = [
      { externalId: "1", domain: "a.ir" },
      { externalId: "2", domain: "a.ir" },
      { externalId: "3", domain: "b.ir" },
    ];
    expect(matchCrmCustomer({ domain: "b.ir", businessName: "x", supplierExternalId: "3" }, candidates).kind).toBe("by_external_id");
    expect(matchCrmCustomer({ domain: "b.ir", businessName: "x" }, candidates).kind).toBe("by_domain");
    expect(matchCrmCustomer({ domain: "a.ir", businessName: "x" }, candidates).kind).toBe("ambiguous");
    expect(matchCrmCustomer({ domain: "c.ir", businessName: "نام شبیه" }, candidates).kind).toBe("none");
    expect(matchCrmCustomer({ domain: "b.ir", businessName: "x", supplierExternalId: "1" }, candidates).kind).toBe("none");
  });

  it("scoring v3: unknown purchase vs confirmed none", () => {
    const base = {
      cfg,
      facts: { name: "s", domain: "s.ir", textMatch: 0.7, external: { ai_relevance: { value: 0.8 } } },
      report: okReport(),
      deals: 0,
      partner: false,
    };
    const unk = computeScoreFamiliesV3({
      ...base,
      purchases: tribunePurchasesFromLookup(disabledLookup("not_checked")),
    });
    const none = computeScoreFamiliesV3({
      ...base,
      purchases: tribunePurchasesFromLookup({
        status: "no_purchases_confirmed",
        customer: customer({ purchaseCount: 0, purchaseHistory: [], domain: "s.ir" }),
        match: { kind: "by_domain", note: "" },
      }),
    });
    const purU = unk.salesOpportunity.criteriaBreakdown.find((x) => x.key === "purchaseContext");
    const purN = none.salesOpportunity.criteriaBreakdown.find((x) => x.key === "purchaseContext");
    expect(purU?.state).toBe("unavailable");
    expect(purN?.state).toBe("measured");
  });

  it("scoring v3: stale purchase context", () => {
    const old = new Date(Date.now() - CRM_PURCHASE_STALE_MS_DEFAULT - 1000).toISOString();
    const lookup: CrmLookupResult = {
      status: "purchases_found",
      customer: customer({ fetchedAt: old, domain: "s.ir" }),
      match: { kind: "by_domain", note: "" },
    };
    const purchases = tribunePurchasesFromLookup(lookup);
    const f = computeScoreFamiliesV3({
      cfg,
      facts: { name: "s", domain: "s.ir", textMatch: 0.7 },
      report: okReport(),
      purchases,
      deals: 1,
      partner: false,
    });
    const pur = f.salesOpportunity.criteriaBreakdown.find((x) => x.key === "purchaseContext");
    expect(pur?.state).toBe("stale");
    expect(pur?.value).not.toBeNull();
  });
});