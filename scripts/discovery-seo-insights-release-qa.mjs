#!/usr/bin/env node
/**
 * Release QA — سه فاز کشف سئو (mock API، بدون کشف واقعی).
 * نیاز: pnpm --filter web build && pnpm --filter web preview --port 5177
 */
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  ME,
  REQUEST_ITEM,
  REQUEST_DETAIL,
  SCORING_PROFILE,
  CATALOG,
  doneProgress,
} from "./discovery-panel-fixtures.mjs";

const base = process.env.AUDIT_BASE ?? "http://127.0.0.1:5177";
const outDir = join(process.cwd(), "ux-audit-out", "seo-insights-release-qa");
mkdirSync(outDir, { recursive: true });

const DEFAULT_WEIGHTS = JSON.stringify({
  seoHealth: { internal: 0.25, technical: 0.25, external: 0.25, google: 0.25 },
  salesOpportunity: { needFit: 0.3, commercial: 0.25, tribuneServiceGap: 0.25, purchaseContext: 0.2 },
});

const OLD_WEIGHTS_SNAPSHOT = JSON.stringify({
  seoHealth: { internal: 0.25, technical: 0.25, external: 0.25, google: 0.25 },
  salesOpportunity: { needFit: 0.5, commercial: 0.2, tribuneServiceGap: 0.15, purchaseContext: 0.15 },
});

function discoveryScores({ sales = 72, health = 58, barter = "allowed", weightsSnapshot = OLD_WEIGHTS_SNAPSHOT } = {}) {
  const w = JSON.parse(weightsSnapshot);
  const needFit = 0.82;
  const commercial = 70;
  const internal = 38;
  const external = 78;
  const technical = 72;
  const google = 40;
  const salesWeights = { needFit: 0.42, commercial: 0.28, tribuneServiceGap: 0.18, purchaseContext: 0.12 };
  const healthWeights = { internal: 0.3, technical: 0.25, external: 0.3, google: 0.15 };
  return {
    seoHealthScore: health,
    seoHealthStatus: "ok",
    salesOpportunityScore: sales,
    salesOpportunityStatus: "ok",
    analysisCoverage: 0.75,
    analysisConfidence: 0.5,
    barterEligibility: barter,
    barterReason: barter === "disallowed" ? "تماس نگیرید" : barter === "unknown" ? "قوانین پیکربندی نشده" : "مجاز (قاعدهٔ نمونه)",
    weightsSnapshot: w,
    tribunePurchases: {
      status: "unknown",
      purchaseCount: null,
      totalAmountRials: null,
      lastPurchaseAt: null,
      serviceTypes: [],
      purchaseContinuity: null,
      customerStatus: null,
      cooperationHistory: null,
    },
    breakdown: {
      seoHealth: { internal, technical, external, google, weighted: health, weightsUsed: healthWeights },
      salesOpportunity: {
        needFit: needFit * 100,
        commercial,
        tribuneServiceGap: 42,
        purchaseContext: null,
        weighted: sales,
        weightsUsed: salesWeights,
      },
      coverageNotes: ["صفر بک‌لینک در بررسی انجام‌شده؛ معادل نبود بک‌لینک در کل وب نیست"],
    },
  };
}

function smartSales(barter) {
  return {
    ruleVersion: 1,
    primaryNeed: "نیاز به بهبود سئوی داخلی",
    detectedNeeds: ["onpage_seo", "content_internal_links"],
    primaryService: "بهبود سئوی داخلی صفحات (عنوان، متا، ساختار)",
    complementaryServices: ["تولید محتوا و لینک‌سازی داخلی"],
    rationale: "فعالیت خارجی قوی‌تر از on-page؛ تمرکز روی صفحات.",
    deprioritized: barter === "disallowed" ? ["رپورتاژ و لینک‌سازی خارجی (تهاتر رسانه‌ای تریبون)"] : [],
    nextAction: "تأیید کارشناس",
    confidence: "medium",
    limitations: [
      "سوابق خرید از تریبون نامشخص است",
      ...(barter === "disallowed" ? ["صلاحیت تهاتر فعلاً غیرمجاز است"] : []),
    ],
    pitch: {
      opening: "سلام",
      valueProposition: "بهبود on-page",
      focus: "سئوی داخلی",
      shortText: "بر اساس بررسی اولیه، بهبود سئوی داخلی اولویت دارد.",
      discoveryQuestion: "اولویت شما چیست؟",
    },
  };
}

function payloadPhasesOn() {
  const progress = doneProgress();
  const dsAllowed = discoveryScores({ barter: "allowed", sales: 68 });
  const dsDisallowed = discoveryScores({ barter: "disallowed", sales: 88, health: 70 });
  return {
    mode: "builtin",
    features: { seoInsightsPhase2: true, seoInsightsPhase3: true },
    defaultQueryModel: null,
    searchQueries: REQUEST_DETAIL.searchQueries,
    effectiveQueries: REQUEST_DETAIL.searchQueries,
    groupCounts: { thisRun: 2, priorRun: 0, internal: 1, allPending: 3 },
    job: {
      id: 9002,
      kind: "builtin",
      status: "done",
      query: "کاغذ A4",
      log: ["کشف تمام"],
      aiScored: true,
      profileName: "پیش‌فرض",
      startedAt: new Date(Date.now() - 300_000).toISOString(),
      finishedAt: new Date().toISOString(),
      partialRun: false,
      progress,
      costUsd: 0.02,
    },
    rejected: [],
    added: [
      {
        id: "a1",
        name: "تحریر قدیمی",
        domain: "added-old.ir",
        city: null,
        score: 77,
        supplierId: "sup-added",
        leadId: null,
        leadStage: null,
      },
    ],
    candidates: [
      {
        id: 501,
        jobId: 9002,
        origin: "this_run_web",
        name: "خارجی‌قوی داخلی‌ضعیف",
        domain: "weak-onpage.ir",
        city: null,
        source: "google",
        evidence: "نمونه",
        score: 81,
        aiReason: null,
        agentLog: null,
        existing: false,
        barterWith: [],
        breakdown: [{ id: "product_match", label: "تطابق", mode: "bonus", weight: 40, value: 0.8, points: 32, note: "mock", skipped: false }],
        profile: null,
        discoveryScores: dsAllowed,
        smartSalesRecommendation: smartSales("allowed"),
        seoAnalysis: null,
        seoAnalysisNote: "تحلیل سئو در mock کامل نشده؛ فقط امتیاز فاز ۲/۳ تست می‌شود",
        seoFacts: { referringHosts: 12, reportageHosts: 4, samples: [] },
        seoNote: "بررسی محدود؛ صفر ≠ کل وب",
      },
      {
        id: 502,
        jobId: 9002,
        origin: "this_run_web",
        name: "فرصت‌بالا تهاتر‌ممنوع",
        domain: "high-no-barter.ir",
        city: null,
        source: "web",
        evidence: null,
        score: 76,
        aiReason: null,
        agentLog: null,
        existing: false,
        barterWith: [],
        breakdown: [{ id: "product_match", label: "تطابق", mode: "bonus", weight: 40, value: 0.7, points: 28, note: "mock", skipped: false }],
        profile: null,
        discoveryScores: dsDisallowed,
        smartSalesRecommendation: smartSales("disallowed"),
        seoAnalysis: null,
        seoAnalysisNote: null,
        seoFacts: null,
      },
    ],
  };
}

function payloadFlagsOff() {
  return {
    ...payloadPhasesOn(),
    features: { seoInsightsPhase2: false, seoInsightsPhase3: false },
    candidates: payloadPhasesOn().candidates.map((c) => ({
      ...c,
      discoveryScores: undefined,
      smartSalesRecommendation: undefined,
    })),
  };
}

const SETTINGS_MOCK = [
  {
    def: { key: "discovery.seoDiscoveryScoreWeights", section: "discovery", label: "وزن", type: "string", default: DEFAULT_WEIGHTS },
    value: DEFAULT_WEIGHTS,
    isSet: true,
  },
  { def: { key: "discovery.seoInsightsPhase2", section: "discovery", label: "ف۲", type: "boolean", default: false }, value: true },
  { def: { key: "discovery.seoInsightsPhase3", section: "discovery", label: "ف۳", type: "boolean", default: false }, value: true },
];

function json(body, status = 200) {
  return { status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) };
}

async function installApiMocks(page, discoveryPayload) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api/, "");
    const method = route.request().method();
    if (path === "/auth/me") return route.fulfill(json(ME));
    if (path === "/requests/counts") return route.fulfill(json({ open: 1, unassigned: 0, mine: 1 }));
    if (path === "/requests" && !path.match(/\d/)) return route.fulfill(json([REQUEST_ITEM]));
    if (path === "/avatars") return route.fulfill(json([{ id: ME.id, name: ME.name, at: 1, photo: false, pick: 1 }]));
    if (path === "/requests/252") return route.fulfill(json(REQUEST_DETAIL));
    if (path === "/discovery/252") return route.fulfill(json(discoveryPayload));
    if (path === "/discovery/landing") return route.fulfill(json({ requests: [REQUEST_ITEM] }));
    if (path === "/scoring/profiles") return route.fulfill(json([SCORING_PROFILE]));
    if (path === "/scoring/catalog") return route.fulfill(json(CATALOG));
    if (path === "/scoring/preview" && method === "POST") {
      return route.fulfill(json([
        { supplierId: "int-1", name: "تأمین‌کنندهٔ داخلی", domain: "internal-supplier.ir", score: 79, calls: 0, answered: 0, deals: 1, inList: false, products: [], scoreBreakdown: [{ id: "x", label: "داخلی", mode: "bonus", weight: 1, value: 0.7, points: 70, note: "", skipped: false }] },
      ]));
    }
    if (path === "/settings") return route.fulfill(json(SETTINGS_MOCK));
    if (path === "/calls/queue") return route.fulfill(json({ due: [], later: [], fresh: [] }));
    if (path === "/dev/status") return route.fulfill(json({ enabled: false }));
    return route.fulfill(json({}, method === "GET" ? 404 : 204));
  });
}

const failures = [];

function fail(msg) {
  failures.push(msg);
  console.error(`FAIL: ${msg}`);
}

const browser = await chromium.launch();

async function runCase(name, opts, fn) {
  const ctx = await browser.newContext({
    viewport: { width: opts.w ?? 1280, height: opts.h ?? 900 },
    isMobile: !!opts.mobile,
  });
  const page = await ctx.newPage();
  try {
    await fn(page);
    await page.screenshot({ path: join(outDir, `${name}.png`), fullPage: true });
  } catch (e) {
    fail(`${name}: ${e.message}`);
  }
  await ctx.close();
}

await runCase("discovery-phases-desktop", { w: 1280 }, async (page) => {
  await installApiMocks(page, payloadPhasesOn());
  await page.goto(`${base}/discovery?request=252`);
  await page.waitForSelector("text=کشف از وب", { timeout: 30_000 });
  if (!(await page.getByText("فرصت فروش").first().isVisible())) fail("desktop: chip فرصت فروش");
  await page.getByRole("button", { name: "مرتب‌سازی پیش‌فرض" }).click();
  await page.waitForTimeout(200);
  if (!(await page.getByText("مرتب‌سازی: فرصت فروش").isVisible())) fail("sales sort toggle");
  await page.getByRole("button", { name: "تهاتر: مجاز" }).click();
  await page.waitForTimeout(400);
  const text = await page.locator("body").innerText();
  if (text.includes("high-no-barter")) fail("barter filter allowed: disallowed domain visible");
  if (text.includes("added-old")) fail("barter filter: added row bypasses filter");
  if (text.includes("internal-supplier")) fail("barter filter: internal row bypasses filter");
  await page.getByRole("button", { name: "همهٔ تهاتر" }).click();
  await page.locator("article").filter({ hasText: "weak-onpage" }).getByLabel("جزئیات امتیاز").click();
  await page.waitForSelector("text=چرا این امتیاز؟ (سئو و فرصت فروش)", { timeout: 20_000 });
  if (!(await page.getByText("پیشنهاد هوشمند فروش").isVisible())) fail("smart sales panel");
  if (!(await page.getByText("نامشخص").first().isVisible())) fail("purchase unknown label");
  if (!(await page.getByText("سهم").first().isVisible())) fail("criterion share in explain");
});

await runCase("discovery-phases-mobile", { w: 390, h: 844, mobile: true }, async (page) => {
  await installApiMocks(page, payloadPhasesOn());
  await page.goto(`${base}/discovery?request=252`);
  await page.waitForSelector("text=خارجی‌قوی", { timeout: 30_000 });
  await page.locator("article").filter({ hasText: "weak-onpage" }).getByLabel("جزئیات امتیاز").click();
  await page.waitForSelector("text=چرا این امتیاز؟ (سئو و فرصت فروش)", { timeout: 20_000 });
  const tip = page.locator("span.cursor-help").first();
  await tip.focus();
  await page.keyboard.press("Tab");
});

await runCase("scoring-weights-tooltips", { w: 1280 }, async (page) => {
  await installApiMocks(page, payloadPhasesOn());
  await page.goto(`${base}/settings/scoring`);
  await page.waitForSelector("text=امتیاز سئو و فرصت فروش", { timeout: 25_000 });
  if (!(await page.getByText("سلامت سئو").isVisible())) fail("weights section");
  const criterion = page.getByText("سئوی داخلی (On-page)");
  if (!(await criterion.count())) fail("on-page criterion label");
});

await runCase("flags-off", { w: 1280 }, async (page) => {
  await installApiMocks(page, payloadFlagsOff());
  await page.goto(`${base}/discovery?request=252`);
  await page.waitForSelector("text=weak-onpage", { timeout: 30_000 });
  const body = await page.locator("body").innerText();
  if (body.includes("پیشنهاد هوشمند فروش")) fail("phase3 UI visible when flag off");
  if (body.match(/فرصت فروش\s*\d+/)) fail("phase2 sales chip when flag off");
});

await browser.close();
writeFileSync(join(outDir, "failures.json"), JSON.stringify(failures, null, 2));
if (failures.length) {
  console.error(`QA failed: ${failures.length}`);
  process.exit(1);
}
console.log(`OK: seo insights release QA → ${outDir}`);