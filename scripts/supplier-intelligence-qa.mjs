#!/usr/bin/env node
/** QA بصری پرونده هوشمند تأمین‌کننده — Mock API، بدون فراخوانی خارجی */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ME, REQUEST_DETAIL, REQUEST_ITEM, SCORING_PROFILE, CATALOG } from "./discovery-panel-fixtures.mjs";

const base = process.env.AUDIT_BASE ?? "http://localhost:5175";
const outDir = process.env.AUDIT_OUT ?? join(process.cwd(), "ux-audit-out", "shots", "supplier-intelligence-6a");
mkdirSync(outDir, { recursive: true });

const enrichmentPlan = {
  enrichment: { sections: {}, discoveryScoreSnapshot: null },
  plan: {
    sections: [
      { id: "open_page_score", label: "OpenPageScore", completeness: "not_checked", source: "none", costClass: "free_allowed", recoverableFromCache: false, requiresPaidApproval: false, estimatedRequests: 1, estimatedUsd: 0 },
      { id: "google_visibility", label: "دید گوگل", completeness: "unavailable", source: "none", costClass: "paid_api", recoverableFromCache: false, requiresPaidApproval: true, estimatedRequests: 2, estimatedUsd: null },
    ],
    totals: { sectionsComplete: 0, sectionsActionable: 1, freeOperations: 1, paidOperations: 0, unknownCostOperations: 1, estimatedUsd: null, maxRequests: 1 },
  },
  activeRunId: null,
};

const discoveryPayload = {
  mode: "builtin",
  features: { seoInsightsPhase2: true, seoInsightsPhase3: true, scoringEngineV3: true, openPageScoreEnabled: true, brokenLinkCheckEnabled: true },
  defaultQueryModel: null,
  searchQueries: REQUEST_DETAIL.searchQueries,
  effectiveQueries: REQUEST_DETAIL.searchQueries.slice(0, 3),
  job: null,
  rejected: [],
  added: [],
  candidates: [
    {
      id: 9001,
      jobId: 1,
      origin: "this_run_web",
      name: "پارسی کاغذ",
      domain: "pars-kaghaz.ir",
      city: "تهران",
      source: "google",
      score: 78,
      aiReason: "یادداشت مدل — نباید به‌عنوان دلیل اصلی نمایش داده شود",
      breakdown: [
        { id: "pm", kind: "product_match", label: "تطابق محصول", mode: "bonus", weight: 40, value: 0.85, points: 34, note: "محصول دقیق در کاتالوگ", skipped: false },
      ],
      discoveryScores: {
        seoHealthScore: 62,
        seoHealthStatus: "ok",
        salesOpportunityScore: 55,
        salesOpportunityStatus: "provisional",
        analysisCoverage: 0.72,
        analysisConfidence: 0.68,
        barterEligibility: "unknown",
        barterReason: "اتصال CRM غیرفعال",
        breakdown: { seoHealth: { internal: 70, technical: 60, external: null, google: null, weighted: 62, weightsUsed: {} }, salesOpportunity: { needFit: 70, commercial: 50, tribuneServiceGap: 40, purchaseContext: null, weighted: 55, weightsUsed: {} }, coverageNotes: [] },
        tribunePurchases: { status: "unknown", purchaseCount: null, totalAmountRials: null, lastPurchaseAt: null, serviceTypes: [], purchaseContinuity: null, customerStatus: null, cooperationHistory: null, integrationStatus: "integration_disabled" },
        scoreFamilies: {
          scoringEngineVersion: "v3",
          needFit: { displayScore: 81, rawScore: 81, confidence: 0.74, status: "ok", weightedCoverage: 0.8, validWeightedCoverage: 0.75, measuredCount: 3, applicableCount: 4, criteriaBreakdown: [], evidenceSources: [], computedAt: "2026-06-01T12:00:00Z", engineVersion: "v3" },
          seoHealth: { displayScore: 62, rawScore: 62, confidence: 0.65, status: "ok", weightedCoverage: 0.7, validWeightedCoverage: 0.65, measuredCount: 2, applicableCount: 4, criteriaBreakdown: [], evidenceSources: [], computedAt: "2026-06-01T12:00:00Z", engineVersion: "v3" },
          salesOpportunity: { displayScore: 55, rawScore: 52, confidence: 0.6, status: "provisional", weightedCoverage: 0.5, validWeightedCoverage: 0.45, measuredCount: 2, applicableCount: 4, criteriaBreakdown: [], evidenceSources: [], computedAt: "2026-06-01T12:00:00Z", engineVersion: "v3" },
          legacyNeedMatchScore: 78,
          legacyConfidence: 0.9,
          excluded: false,
          excludedReason: null,
          snapshot: { scoringEngineVersion: "v3", needFitEngineVersion: "v3", seoHealthEngineVersion: "v3", salesOpportunityEngineVersion: "v3", thresholds: {}, seoWeights: {}, disabledSeoDiscovery: [] },
        },
      },
      profile: { domain: "pars-kaghaz.ir", status: "done", summary: "عمده‌فروش لوازم تحریر", activity: "پخش کاغذ", phones: ["02188776655"], emails: [], socials: [], addresses: [], sources: [], updatedAt: new Date().toISOString(), foundedYear: null },
      existing: false,
      barterWith: [],
      openPageScore: null,
      brokenLinkCheck: null,
    },
  ],
};

function json(body, status = 200) {
  return { status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) };
}

async function installMocks(page) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api/, "");
    const method = route.request().method();
    if (path === "/auth/me") return route.fulfill(json(ME));
    if (path === "/requests" && !url.search.includes("252")) return route.fulfill(json([REQUEST_ITEM]));
    if (path === "/requests/252") return route.fulfill(json(REQUEST_DETAIL));
    if (path === "/discovery/252") return route.fulfill(json(discoveryPayload));
    if (path.match(/\/discovery\/252\/candidates\/9001\/enrichment$/)) return route.fulfill(json(enrichmentPlan));
    if (path === "/scoring/profiles") return route.fulfill(json([SCORING_PROFILE]));
    if (path === "/scoring/catalog") return route.fulfill(json(CATALOG));
    if (path === "/calls/queue") return route.fulfill(json({ due: [], later: [], fresh: [] }));
    if (path === "/avatars") return route.fulfill(json([{ id: ME.id, name: ME.name, at: 1, photo: false, pick: 1 }]));
    if (path === "/dev/status") return route.fulfill(json({ enabled: false }));
    return route.fulfill(json({}, method === "GET" ? 404 : 204));
  });
}

const browser = await chromium.launch();
for (const [name, viewport, dark] of [
  ["desktop-light", { width: 1440, height: 900 }, false],
  ["mobile-light", { width: 390, height: 844 }, false],
  ["desktop-dark", { width: 1440, height: 900 }, true],
]) {
  const ctx = await browser.newContext({ viewport, colorScheme: dark ? "dark" : "light" });
  const page = await ctx.newPage();
  await installMocks(page);
  await page.goto(`${base}/discovery?request=252`);
  await page.waitForSelector("text=pars-kaghaz.ir", { timeout: 25_000 });
  await page.getByText("pars-kaghaz.ir").first().click();
  await page.waitForSelector("role=tab[name='خلاصه']", { timeout: 10_000 });
  if (dark) {
    const btn = page.getByRole("button", { name: "حالت تیره" });
    if (await btn.count()) await btn.first().click();
  }
  await page.screenshot({ path: join(outDir, `${name}-drawer.png`), fullPage: true });
  await ctx.close();
}
await browser.close();
console.log("Screenshots:", outDir);