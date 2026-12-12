import { describe, expect, it } from "vitest";
import { resolveDiscoveryAnalysisExecution } from "./discovery-analysis-mode";
import { buildEnrichmentCompletionPlan, enrichmentDedupeKey, parseEnrichmentSectionIds } from "./candidate-enrichment";
import { emptyGoogleSection, parseInternalSeo, buildTechnicalSection } from "./seo-analysis";

describe("candidate enrichment plan", () => {
  const now = Date.now();

  it("marks complete sections and skips them in totals", () => {
    const plan = buildEnrichmentCompletionPlan({
      domain: "a.ir",
      facts: { hasPhone: true },
      profile: {
        domain: "a.ir",
        status: "done",
        name: "A",
        summary: "شرکت فعال",
        activity: null,
        foundedYear: null,
        phones: ["02111111111"],
        emails: [],
        socials: [],
        addresses: [],
        sources: [],
        error: null,
        updatedAt: new Date(now).toISOString(),
      },
      seoAnalysis: {
        status: "ok",
        analyzedAt: new Date(now).toISOString(),
        internal: parseInternalSeo("<html><head><title>t</title></head><body><h1>x</h1></body></html>", "https://a.ir/"),
        technical: buildTechnicalSection({ httpStatus: 200, htmlFetchMs: 1, robots: null, sitemapReachable: false, sitemapUrl: null, canonical: null, schemaTypes: [], mobileViewport: true, pageSpeedEnabledSetting: false }),
        google: { keywords: [{ keyword: "k", observedPosition: 1, kind: "documented", outcome: "ranked", note: "" }], organicTraffic: emptyGoogleSection().organicTraffic },
        external: { referringHosts: { value: 1, kind: "documented" }, reportageHosts: { value: 0, kind: "documented" }, followedHosts: { value: 0, kind: "documented" }, documented: [], inferred: [], brandMention: { value: null, kind: "unavailable" } },
        technologies: { value: [], kind: "unavailable" },
      },
      seoFacts: { referringHosts: 2, reportageHosts: 0, samples: [] },
      seoCheckCachedAt: new Date(now).toISOString(),
      now,
      flags: { openPageScoreEnabled: true, brokenLinkCheckEnabled: true, webSearchConfigured: true, aiProfileEnabled: true },
    });
    expect(plan.totals.sectionsComplete).toBeGreaterThan(3);
    expect(plan.totals.paidOperations).toBe(0);
  });

  it("backlink incomplete not not_checked when discovery job ran seo pass", () => {
    const plan = buildEnrichmentCompletionPlan({
      domain: "b.ir",
      facts: {
        discoverySeoPass: { at: new Date(now).toISOString(), ok: 1, total: 10, budgetSkipped: 6, failedCount: 3 },
        seoNote: "بودجهٔ زمانی مرحله تمام شد",
      },
      now,
      flags: { webSearchConfigured: true },
    });
    const bl = plan.sections.find((s) => s.id === "backlink_evidence")!;
    expect(bl.completeness).toBe("incomplete");
  });

  it("requires paid approval for backlink when cache missing (legacy billing)", () => {
    const plan = buildEnrichmentCompletionPlan({
      domain: "b.ir",
      facts: {},
      now,
      flags: { webSearchConfigured: true, reachEnabled: false },
    });
    const bl = plan.sections.find((s) => s.id === "backlink_evidence")!;
    expect(bl.requiresPaidApproval).toBe(true);
    expect(bl.estimatedUsd).toBeNull();
    expect(plan.totals.unknownCostOperations).toBeGreaterThan(0);
  });

  it("shows only fast-mode sections and AI cost badges", () => {
    const exec = resolveDiscoveryAnalysisExecution("fast", 10);
    const plan = buildEnrichmentCompletionPlan({
      domain: "c.ir",
      facts: {},
      now,
      flags: { aiProfileEnabled: true, discoveryExecution: exec, discoveryAlignedBilling: true },
    });
    const ids = plan.sections.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(["company_info", "contact_info", "on_page_seo"]));
    expect(ids).not.toContain("backlink_evidence");
    expect(ids).not.toContain("technical_seo");
    expect(plan.discoveryModeLabel).toBe("سریع");
    const onPage = plan.sections.find((s) => s.id === "on_page_seo")!;
    expect(onPage.requiresPaidApproval).toBe(false);
    expect(onPage.estimatedUsd).toBeGreaterThan(0);
  });

  it("dedupe key is stable", () => {
    expect(enrichmentDedupeKey(5, ["broken_links", "company_info"])).toBe("5:broken_links,company_info");
  });

  it("parseEnrichmentSectionIds rejects unknown", () => {
    expect(parseEnrichmentSectionIds(["company_info"])).toEqual(["company_info"]);
    expect(parseEnrichmentSectionIds(["nope"])).toBeNull();
  });
});