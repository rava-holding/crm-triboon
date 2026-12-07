#!/usr/bin/env node
/** Phase 6C — پوشش بصری کشف، پرونده، مودال سفارشی‌سازی، enrichment (Mock) */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ME, REQUEST_DETAIL, REQUEST_ITEM, SCORING_PROFILE, CATALOG } from "./discovery-panel-fixtures.mjs";

const base = process.env.AUDIT_BASE ?? "http://localhost:5175";
const outDir = join(process.cwd(), "ux-audit-out", "discovery-phase6c");
mkdirSync(outDir, { recursive: true });

function json(body, status = 200) {
  return { status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) };
}

const enrichmentPlan = {
  enrichment: { sections: {}, discoveryScoreSnapshot: null },
  plan: {
    sections: [
      { id: "open_page_score", label: "OPS", completeness: "not_checked", source: "none", costClass: "free_allowed", recoverableFromCache: false, requiresPaidApproval: false, estimatedRequests: 1, estimatedUsd: 0 },
      { id: "google_visibility", label: "گوگل", completeness: "unavailable", source: "none", costClass: "paid_api", recoverableFromCache: false, requiresPaidApproval: true, estimatedRequests: 2, estimatedUsd: null },
    ],
    totals: { sectionsComplete: 0, sectionsActionable: 1, freeOperations: 1, paidOperations: 0, unknownCostOperations: 1, estimatedUsd: null, maxRequests: 1 },
  },
  activeRunId: null,
};

function discoveryPayload(v3Live, v3Snap) {
  return {
    mode: "builtin",
    features: { seoInsightsPhase2: true, seoInsightsPhase3: true, scoringEngineV3: v3Live, openPageScoreEnabled: true, brokenLinkCheckEnabled: true },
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
        origin: "prior_run",
        name: "پارسی کاغذ",
        domain: "pars-kaghaz.ir",
        city: "تهران",
        source: "google",
        score: 78,
        aiReason: "یادداشت مدل — فقط در جزئیات فنی",
        breakdown: [
          { id: "pm", kind: "product_match", label: "تطابق محصول", mode: "bonus", weight: 40, value: 0.85, points: 34, note: "محصول دقیق در کاتالوگ", skipped: false },
          { id: "dh", kind: "deal_history", label: "سابقه", mode: "bonus", weight: 15, value: 0.5, points: 12, note: "۱ توافق", skipped: false },
        ],
        discoveryScores: {
          seoHealthScore: 62,
          seoHealthStatus: "ok",
          salesOpportunityScore: null,
          salesOpportunityStatus: "unknown",
          analysisCoverage: 0.72,
          analysisConfidence: 0.68,
          barterEligibility: "unknown",
          barterReason: "",
          breakdown: { seoHealth: { internal: 70, technical: 60, external: null, google: null, weighted: 62, weightsUsed: {} }, salesOpportunity: { needFit: null, commercial: null, tribuneServiceGap: null, purchaseContext: null, weighted: null, weightsUsed: {} }, coverageNotes: [] },
          tribunePurchases: { status: "unknown", purchaseCount: null, totalAmountRials: null, lastPurchaseAt: null, serviceTypes: [], purchaseContinuity: null, customerStatus: null, cooperationHistory: null, integrationStatus: "integration_disabled" },
          scoreFamilies: v3Snap
            ? {
                scoringEngineVersion: "v3",
                needFit: { displayScore: null, rawScore: 55, confidence: 0.4, status: "insufficient_evidence", weightedCoverage: 0.3, validWeightedCoverage: 0.25, measuredCount: 1, applicableCount: 4, criteriaBreakdown: [], evidenceSources: [], computedAt: "2026-06-01T12:00:00Z", engineVersion: "v3" },
                seoHealth: { displayScore: 62, rawScore: 62, confidence: 0.65, status: "ok", weightedCoverage: 0.7, validWeightedCoverage: 0.65, measuredCount: 2, applicableCount: 4, criteriaBreakdown: [], evidenceSources: [], computedAt: "2026-06-01T12:00:00Z", engineVersion: "v3" },
                salesOpportunity: { displayScore: null, rawScore: null, confidence: 0, status: "insufficient_evidence", weightedCoverage: 0, validWeightedCoverage: 0, measuredCount: 0, applicableCount: 4, criteriaBreakdown: [], evidenceSources: [], computedAt: "2026-06-01T12:00:00Z", engineVersion: "v3" },
                legacyNeedMatchScore: 78,
                legacyConfidence: 0.9,
                excluded: false,
                excludedReason: null,
                snapshot: {},
              }
            : undefined,
        },
        profile: { domain: "pars-kaghaz.ir", status: "done", summary: "عمده‌فروش لوازم تحریر", activity: "پخش کاغذ", phones: ["02188776655"], emails: ["info@pars-kaghaz.ir"], socials: [], addresses: [], sources: [], updatedAt: new Date().toISOString(), foundedYear: null },
        seoFacts: {
          referringHosts: 2,
          reportageHosts: 1,
          samples: [{ host: "news.ir", url: "https://news.ir/a", type: "reportage", rel: "followed", targetUrl: "https://pars-kaghaz.ir/", anchorText: "پارسی کاغذ", publicationDate: "1403-01-01" }],
        },
        existing: false,
        barterWith: [],
        openPageScore: null,
        brokenLinkCheck: null,
      },
    ],
  };
}

async function installMocks(page, payload) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api/, "");
    if (path === "/auth/me") return route.fulfill(json(ME));
    if (path === "/requests" && !url.search.includes("252")) return route.fulfill(json([REQUEST_ITEM]));
    if (path === "/requests/252") return route.fulfill(json(REQUEST_DETAIL));
    if (path === "/discovery/252") return route.fulfill(json(payload));
    if (path.match(/\/discovery\/252\/candidates\/9001\/enrichment$/)) return route.fulfill(json(enrichmentPlan));
    if (path === "/scoring/profiles") return route.fulfill(json([SCORING_PROFILE]));
    if (path === "/scoring/catalog") return route.fulfill(json(CATALOG));
    if (path === "/calls/queue") return route.fulfill(json({ due: [], later: [], fresh: [] }));
    if (path === "/avatars") return route.fulfill(json([]));
    if (path === "/dev/status") return route.fulfill(json({ enabled: false }));
    return route.fulfill(json({}, route.request().method() === "GET" ? 404 : 204));
  });
}

async function assertNoHorizontalScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
  if (overflow) throw new Error("horizontal overflow");
}

async function shot(page, name) {
  await assertNoHorizontalScroll(page);
  await page.screenshot({ path: join(outDir, name) });
}

async function runViewport(browser, vp, suffix, payload) {
  const ctx = await browser.newContext({ viewport: vp, colorScheme: suffix.includes("dark") ? "dark" : "light" });
  const page = await ctx.newPage();
  await installMocks(page, payload);
  await page.goto(`${base}/discovery?request=252`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForSelector("text=کشف از وب", { timeout: 25_000 });
  await shot(page, `list-${suffix}.png`);
  await page.locator("button", { hasText: "pars-kaghaz" }).first().click();
  await page.getByRole("tab", { name: "خلاصه" }).waitFor();
  await shot(page, `drawer-summary-${suffix}.png`);
  await page.getByRole("tab", { name: "تحلیل سئو" }).click();
  await shot(page, `drawer-seo-${suffix}.png`);
  await page.getByRole("tab", { name: "امتیازدهی" }).click();
  await shot(page, `drawer-scoring-${suffix}.png`);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "امتیازدهی این جست‌وجو" }).click();
  await page.getByRole("dialog", { name: "سفارشی‌سازی امتیازدهی" }).waitFor();
  await shot(page, `scoring-modal-${suffix}.png`);
  await ctx.close();
}

async function main() {
  const browser = await chromium.launch();
  const payload = discoveryPayload(true, true);
  await runViewport(browser, { width: 1440, height: 900 }, "1440-light", payload);
  await runViewport(browser, { width: 1280, height: 900 }, "1280-light", payload);
  await runViewport(browser, { width: 390, height: 844 }, "390-light", payload);
  await runViewport(browser, { width: 360, height: 780 }, "360-light", payload);
  await runViewport(browser, { width: 1280, height: 900 }, "1280-dark", discoveryPayload(false, true));
  await browser.close();
  console.log("Phase 6C QA OK —", outDir);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});