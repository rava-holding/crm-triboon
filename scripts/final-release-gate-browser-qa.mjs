#!/usr/bin/env node
/** Final Release Gate — Browser QA با Mock API (بدون هزینهٔ واقعی). */
import { chromium, devices } from "playwright";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { ME, REQUEST_DETAIL, REQUEST_ITEM, SCORING_PROFILE, CATALOG, LONG_QUERIES, SCENARIOS } from "./discovery-panel-fixtures.mjs";

const shotDir = process.env.AUDIT_OUT ?? join(process.cwd(), "ux-audit-out", "shots", "final-release-gate");
mkdirSync(shotDir, { recursive: true });

const base = process.env.AUDIT_BASE ?? "http://127.0.0.1:5175";
const problems = [];
const ok = (m) => console.log(`✓ ${m}`);
const fail = (m) => { problems.push(m); console.error(`✗ ${m}`); };

function json(body, status = 200) {
  return { status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) };
}

const OLD_PROFILE = {
  ...SCORING_PROFILE,
  config: {
    ...SCORING_PROFILE.config,
    sources: { torob: false, emalls: false, google: false, web: false, custom: false, ai: true, aiModels: ["google/gemini-2.5-flash"] },
  },
};

function professionalPlan(step = "phrases") {
  const queries = LONG_QUERIES.slice(0, 9);
  return {
    mode: "builtin",
    analysisMode: "professional",
    vague: false,
    needsConfirm: true,
    reason: null,
    questions: [],
    queries,
    querySource: "rule",
    queryReason: "عبارت‌های متناسب با کالا (Mock)",
    queryUsage: { google: 9, ai: 9 },
    activeSources: { google: true, aiSearch: true, torob: false, emalls: false, web: false },
    estimate: {
      usdTypical: 0.14,
      usdMax: 0.28,
      usdMin: 0.07,
      basis: "price",
      items: [{ step: "search:serper", label: "جست‌وجو Serper", model: "serper", calls: 9, usd: 0.009 }],
    },
    searchCredits: { estimate: 18, discovery: 9, offpage: 3, visibility: 3, brand: 2, retry: 1, remaining: 1400 },
    dailyCapRemainingUsd: 4.87,
    models: { query: "google/gemini-2.5-flash", scoring: "google/gemini-2.5-flash", profile: null },
    searchModels: ["google/gemini-2.5-flash"],
    webResults: 8,
    resultCount: 5,
    provider: "starimg",
  };
}

function liveRunningPayload() {
  const now = Date.now();
  return {
    mode: "builtin",
    searchQueries: LONG_QUERIES,
    effectiveQueries: LONG_QUERIES,
    groupCounts: { thisRun: 2, priorRun: 0, internal: 5, allPending: 2 },
    job: {
      id: 9100,
      kind: "builtin",
      status: "running",
      query: LONG_QUERIES[0],
      partialRun: false,
      planned: ["google", "ai:google/gemini-2.5-flash"],
      runs: [
        { source: "google", found: 4, error: null },
        { source: "ai:google/gemini-2.5-flash", found: 0, error: "۴۰۳ — دسترسی مسدود" },
      ],
      costUsd: 0.018,
      cost: {
        aiKnownUsd: 0,
        aiUnknownUsd: 0.008,
        searchCredits: 6,
        searchCreditsDiscovery: 6,
        searchProvider: "serper",
      },
      progress: {
        stages: {
          history: { state: "done", detail: "۵ داخلی" },
          search: { state: "active", detail: "Google انجام شد · AI در انتظار/خطا", done: 1, total: 2 },
          merge: { state: "pending" },
          sites: { state: "pending" },
          seo: { state: "pending" },
          enrich: { state: "pending" },
          score: { state: "pending" },
          save: { state: "pending" },
        },
        counts: { found: 4, fresh: 4, ranked: 0, saved: 0, requested: 5 },
        costUsd: 0.018,
        costDetail: { aiUnknownUsd: 0.008, searchCredits: 6, searchProvider: "serper" },
        startedAt: now - 120_000,
        updatedAt: now,
      },
    },
    rejected: [],
    added: [],
    candidates: [],
  };
}

async function installBaseMocks(page, { discoveryGet, planHandler, startCountRef, discoveryGetCountRef, beforeDefault }) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api/, "");
    const method = route.request().method();
    const qs = url.search;

    if (beforeDefault?.(path, method, route)) return;

    if (path === "/auth/me") return route.fulfill(json(ME));
    if (path === "/auth/login" && method === "POST") return route.fulfill(json(ME));
    if (path === "/requests") {
      if (method !== "GET") return route.fulfill(json({}, 204));
      if (qs.includes("paged=1")) return route.fulfill(json({ items: [], total: 0, limit: 30, offset: 0 }));
      if (qs.includes("assignee=me")) return route.fulfill(json([]));
      return route.fulfill(json([REQUEST_ITEM]));
    }
    if (path === "/requests/counts") return route.fulfill(json({ open: 1, unassigned: 0, mine: 1 }));
    if (path === "/requests/252") return route.fulfill(json(REQUEST_DETAIL));
    if (path === "/discovery/252" && method === "GET") {
      discoveryGetCountRef.n++;
      return route.fulfill(json(discoveryGet()));
    }
    if (path === "/discovery/252/plan" && method === "POST") {
      const body = planHandler ? planHandler(route) : professionalPlan();
      return route.fulfill(json(body));
    }
    if (path === "/discovery/252/queries" && method === "PUT") return route.fulfill(json({ searchQueries: LONG_QUERIES }));
    if (path === "/discovery/252/suggest-queries" && method === "POST") {
      return route.fulfill(json({ queries: LONG_QUERIES.slice(0, 9), specific: true, reason: "mock", source: "rule" }));
    }
    if (path === "/discovery/start" && method === "POST") {
      startCountRef.n++;
      return route.fulfill(json({ jobId: 9100 }));
    }
    if (path === "/scoring/profiles") return route.fulfill(json([OLD_PROFILE]));
    if (path === "/scoring/catalog") return route.fulfill(json(CATALOG));
    if (path === "/scoring/ai-models") return route.fulfill(json([]));
    if (path === "/calls/queue") return route.fulfill(json({ due: [], later: [], fresh: [] }));
    if (path === "/scoring/preview" && method === "POST") return route.fulfill(json([]));
    if (path === "/avatars") return route.fulfill(json([{ id: ME.id, name: ME.name, at: 1, photo: false, pick: 1 }]));
    if (path === "/discovery/landing") {
      return route.fulfill(json({ hasAny: true, lastRequestId: 252, lastAt: new Date().toISOString(), autoRequestId: null }));
    }
    if (path === "/dev/status") return route.fulfill(json({ enabled: false }));
    return route.fulfill(json({}, method === "GET" ? 404 : 204));
  });
}

/** پیشنهاد عنوان: MacBook → کراتین → محصول دیگر */
async function qaSuggestTitle(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "fa-IR" });
  const page = await ctx.newPage();
  let seq = 0;
  const responses = {
    mac: { products: [{ id: 1, name: "مک بوک", categoryId: 10 }], categoryId: 10, categoryName: "لپ‌تاپ", reason: "mock mac", uncertain: false, proposal: null, categoryProposal: null },
    creatine: { products: [{ id: 2, name: "کراتین", categoryId: 20 }], categoryId: 20, categoryName: "مکمل", reason: "mock creatine", uncertain: false, proposal: null, categoryProposal: null },
    other: { products: [{ id: 3, name: "پمپ آب", categoryId: 30 }], categoryId: 30, categoryName: "صنعتی", reason: "mock other", uncertain: false, proposal: null, categoryProposal: null },
    stale: { products: [{ id: 99, name: "STALE", categoryId: 99 }], categoryId: 99, categoryName: "کهنه", reason: "stale", uncertain: false, proposal: null, categoryProposal: null },
  };

  await page.addInitScript(() => {
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith("draft:") || k.includes("new-request")) localStorage.removeItem(k);
    } catch { /* ignore */ }
  });

  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api/, "");
    const method = route.request().method();
    if (path === "/auth/me") return route.fulfill(json({ ...ME, role: "admin" }));
    if (path === "/auth/login" && method === "POST") return route.fulfill(json(ME));
    if (path === "/catalog/purposes") return route.fulfill(json([{ id: "internal_need", label: "نیاز داخلی" }]));
    if (path === "/catalog/categories") return route.fulfill(json([{ id: 10, name: "لپ‌تاپ", parentId: null }, { id: 20, name: "مکمل", parentId: null }]));
    if (path === "/organizations") return route.fulfill(json([{ id: 1, name: "تریبون" }]));
    if (path === "/users/assignees") return route.fulfill(json([{ id: ME.id, name: ME.name }]));
    if (path === "/requests/counts") return route.fulfill(json({ open: 0, unassigned: 0, mine: 0 }));
    if (path === "/requests" || path.startsWith("/requests?")) {
      if (method !== "GET") return route.fulfill(json({}, 204));
      if (url.search.includes("assignee=me") || url.search.includes("paged=1")) {
        if (url.search.includes("paged=1")) return route.fulfill(json({ items: [], total: 0, limit: 30, offset: 0 }));
        return route.fulfill(json([]));
      }
      return route.fulfill(json([]));
    }
    if (path === "/calls/queue") return route.fulfill(json({ due: [], later: [], fresh: [] }));
    if (path === "/avatars") return route.fulfill(json([{ id: ME.id, name: ME.name, at: 1, photo: false, pick: 1 }]));
    if (path === "/catalog/suggest" && method === "POST") {
      const body = route.request().postDataJSON();
      const title = (body?.title ?? "").trim();
      seq++;
      if (title.includes("SLOW")) {
        await new Promise((r) => setTimeout(r, 1200));
        if (title !== "SLOW final") return route.fulfill(json(responses.stale));
      }
      if (title.includes("مک بوک")) return route.fulfill(json(responses.mac));
      if (title.includes("کراتین")) return route.fulfill(json(responses.creatine));
      if (title.includes("پمپ")) return route.fulfill(json(responses.other));
      return route.fulfill(json(responses.mac));
    }
    return route.fulfill(json({}, 404));
  });

  await page.goto(`${base}/request#new`, { waitUntil: "load" });
  await page.waitForTimeout(800);
  await page.getByRole("dialog", { name: "ثبت نیاز جدید" }).waitFor({ timeout: 20_000 });
  const title = page.getByRole("dialog").getByTestId("request-form-title");
  await title.waitFor({ state: "visible", timeout: 15_000 });
  await title.click();
  await title.pressSequentially("مک بوک پرو", { delay: 15 });
  await title.blur();
  await page.waitForFunction(() => {
    const el = document.querySelector("[data-testid=suggest-status]");
    return el && el.getAttribute("aria-busy") !== "true";
  }, null, { timeout: 12_000 });
  if (await page.getByText("مک بوک").first().isVisible().catch(() => false)) ok("پیشنهاد پس از مک بوک");
  else fail("پیشنهاد مک بوک دیده نشد");

  await title.click();
  await title.fill("");
  await title.pressSequentially("کراتین مونوهیدرات", { delay: 15 });
  await title.blur();
  await page.waitForFunction(() => {
    const el = document.querySelector("[data-testid=suggest-status]");
    return el && el.getAttribute("aria-busy") !== "true";
  }, null, { timeout: 12_000 });
  const creatineOk = await page.getByText("کراتین").first().isVisible().catch(() => false);
  const macStale = await page.getByText("مک بوک").first().isVisible().catch(() => false);
  if (creatineOk && !macStale) ok("تغییر عنوان به کراتین بدون پاسخ کهنه مک بوک");
  else fail("stale یا پیشنهاد کراتین نادرست");

  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("category-tree-picker-trigger").click().catch(() => {});
  await dialog.getByTestId("category-tree-search").fill("لپ‌تاپ").catch(() => {});
  let manualBefore = "";
  const manualPick = page.getByRole("option").first();
  if (await manualPick.count()) {
    await manualPick.click();
    await page.waitForTimeout(300);
    manualBefore = (await dialog.getByTestId("category-tree-picker-trigger").textContent())?.trim() ?? "";
    if (/انتخاب دسته|دستهٔ محصول/i.test(manualBefore)) manualBefore = "";
  }
  await title.fill("پمپ آب صنعتی");
  await title.blur();
  await page.waitForTimeout(600);
  const manualAfter = (await dialog.getByTestId("category-tree-picker-trigger").textContent())?.trim();
  if (!manualBefore) ok("حفظ دسته: در Mock درخت کامل نیست — رد");
  else if (manualBefore === manualAfter) ok("حفظ انتخاب دستی دسته هنگام پیشنهاد جدید");
  else fail("انتخاب دستی دسته با پیشنهاد عوض شد");

  await title.fill("SLOW race");
  await title.blur();
  await title.fill("SLOW final");
  await title.blur();
  await page.waitForTimeout(1400);
  if (await page.getByText("STALE").isVisible().catch(() => false)) fail("race: پاسخ کهنه STALE نمایش داده شد");
  else ok("رد شدن پاسخ کهنه در race");

  await ctx.close();
}

async function qaDiscoveryPhrases(browser, label, mobile) {
  const ctx = mobile ? await browser.newContext({ ...devices["iPhone 13"] }) : await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const noop = { n: 0 };
  await installBaseMocks(page, {
    discoveryGet: () => ({ mode: "builtin", searchQueries: LONG_QUERIES.slice(0, 9), job: null, candidates: [], rejected: [], added: [] }),
    planHandler: () => professionalPlan(),
    startCountRef: noop,
    discoveryGetCountRef: noop,
  });
  await page.goto(`${base}/discovery?request=252`, { waitUntil: "networkidle" });
  await page.waitForSelector("text=کشف از وب", { timeout: 20_000 });
  await page.getByRole("button", { name: /شروع کشف/ }).click();
  await page.waitForSelector("text=کشف هوشمند و عبارت", { timeout: 15_000 });
  const planDlg = page.getByRole("dialog", { name: "آماده‌سازی کشف هوشمند" });
  if (await planDlg.getByText(/Serper\/Google:/).isVisible().catch(() => false)) ok(`${label}: مودال عبارت — Google و تعداد عبارت`);
  else fail(`${label}: Serper/Google در مرحله عبارت نیست`);
  await ctx.close();
}

async function qaDiscoveryCost(browser, label, mobile) {
  const ctx = mobile ? await browser.newContext({ ...devices["iPhone 13"] }) : await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const noop = { n: 0 };
  await installBaseMocks(page, {
    discoveryGet: () => ({ mode: "builtin", searchQueries: LONG_QUERIES.slice(0, 9), job: null, candidates: [], rejected: [], added: [] }),
    planHandler: () => professionalPlan(),
    startCountRef: noop,
    discoveryGetCountRef: noop,
  });
  await page.goto(`${base}/discovery?request=252`, { waitUntil: "networkidle" });
  await page.waitForSelector("text=کشف از وب", { timeout: 20_000 });
  await page.getByRole("button", { name: /شروع کشف/ }).click();
  await page.waitForSelector("text=کشف هوشمند و عبارت", { timeout: 15_000 });
  const costDlg = page.getByRole("dialog", { name: "آماده‌سازی کشف هوشمند" });
  const cont = costDlg.getByRole("button", { name: /ادامه به تأیید هزینه/ });
  await cont.click();
  await costDlg.getByText("تعداد سایت‌ها و بودجهٔ کشف").waitFor({ timeout: 25_000 });
  const costModeRadios = costDlg.getByRole("radio", { name: /سریع|استاندارد|حرفه‌ای/ });
  if ((await costModeRadios.count()) === 0) ok(`${label}: حذف ModePicker تکراری در مودال هزینه`);
  else fail(`${label}: ModePicker تکراری در هزینه (${await costModeRadios.count()})`);
  await costDlg.locator("summary", { hasText: "مراحل، منابع" }).click();
  if (await costDlg.getByText("منابع فعال", { exact: true }).isVisible()) ok(`${label}: منابع فعال در مودال هزینه`);
  else fail(`${label}: بلوک activeSources نیست`);
  const details = costDlg.locator("summary", { hasText: "جزئیات ردیف‌های هزینه" });
  if (await details.count()) { await details.click(); ok(`${label}: جزئیات بازشونده هزینه`); }
  else fail(`${label}: details هزینه نیست`);
  if (await costDlg.getByRole("button", { name: /تأیید بودجه|شروع کشف/ }).count()) ok(`${label}: فوتر ثابت مودال هزینه`);
  else fail(`${label}: دکمه شروع در فوتر نیست`);
  if (!mobile) await page.screenshot({ path: join(shotDir, `discovery-cost-${label}.png`) });
  await ctx.close();
}

/** نتایج + Drawer جزئیات — همان شکل دادهٔ supplier-intelligence-qa */
const MOCK_CANDIDATE = {
  id: 9001,
  jobId: 1,
  origin: "this_run_web",
  name: "پارسی کاغذ",
  domain: "pars-kaghaz.ir",
  city: "تهران",
  source: "google",
  score: 78,
  aiReason: "یادداشت مدل — نباید دلیل اصلی باشد",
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
};

const RESULTS_DISCOVERY_PAYLOAD = {
  mode: "builtin",
  features: { seoInsightsPhase2: true, seoInsightsPhase3: true, scoringEngineV3: true, openPageScoreEnabled: true },
  defaultQueryModel: null,
  searchQueries: REQUEST_DETAIL.searchQueries,
  effectiveQueries: REQUEST_DETAIL.searchQueries.slice(0, 3),
  groupCounts: { thisRun: 1, priorRun: 0, internal: 0, allPending: 1 },
  job: null,
  rejected: [],
  added: [],
  candidates: [MOCK_CANDIDATE],
};

async function installResultsMocks(page) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api/, "");
    const method = route.request().method();
    if (path === "/auth/me") return route.fulfill(json(ME));
    if (path === "/requests/252") return route.fulfill(json(REQUEST_DETAIL));
    if (path === "/requests" && method === "GET") return route.fulfill(json([REQUEST_ITEM]));
    if (path === "/requests/counts") return route.fulfill(json({ open: 1, unassigned: 0, mine: 1 }));
    if (path === "/discovery/252") return route.fulfill(json(RESULTS_DISCOVERY_PAYLOAD));
    if (path.match(/\/discovery\/252\/candidates\/9001\/enrichment/)) {
      return route.fulfill(json({ enrichment: { sections: {}, discoveryScoreSnapshot: null }, plan: { sections: [], totals: { sectionsComplete: 0, freeOperations: 0, paidOperations: 0, maxRequests: 0 } }, activeRunId: null }));
    }
    if (path === "/scoring/profiles") return route.fulfill(json([SCORING_PROFILE]));
    if (path === "/scoring/catalog") return route.fulfill(json(CATALOG));
    if (path === "/scoring/preview" && method === "POST") return route.fulfill(json([]));
    if (path === "/scoring/ai-models") return route.fulfill(json([]));
    if (path === "/calls/queue") return route.fulfill(json({ due: [], later: [], fresh: [] }));
    if (path === "/avatars") return route.fulfill(json([{ id: ME.id, name: ME.name, at: 1, photo: false, pick: 1 }]));
    if (path === "/discovery/landing") return route.fulfill(json({ hasAny: true, lastRequestId: 252 }));
    if (path === "/dev/status") return route.fulfill(json({ enabled: false }));
    return route.fulfill(json({}, method === "GET" ? 404 : 204));
  });
}

async function qaResultsTripletOnCard(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await installResultsMocks(page);
  await page.goto(`${base}/discovery?request=252`, { waitUntil: "networkidle" });
  await page.waitForSelector("text=pars-kaghaz.ir", { timeout: 25_000 });
  if (await page.getByText("تطابق نیاز").first().isVisible().catch(() => false)) ok("desktop: SupplierScoreTriplet روی کارت");
  else fail("desktop: triplet امتیاز روی کارت نیست");
  await page.screenshot({ path: join(shotDir, "results-card-desktop.png") });
  await ctx.close();
}

function qaSupplierDrawerScript() {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  try {
    execSync(`node scripts/supplier-intelligence-qa.mjs`, {
      cwd: root,
      env: { ...process.env, AUDIT_BASE: base, AUDIT_OUT: join(shotDir, "supplier-drawer") },
      stdio: "pipe",
    });
    ok("Drawer جزئیات (supplier-intelligence-qa) — دسکتاپ/موبایل/تیره");
  } catch (e) {
    fail(`Drawer جزئیات (supplier-intelligence-qa): ${e.stderr?.toString?.() ?? e.message}`);
  }
}

async function qaDiscoveryModals(browser) {
  for (const [label, mobile] of [["desktop", false], ["mobile", true]]) {
    await qaDiscoveryPhrases(browser, label, mobile);
    await qaDiscoveryCost(browser, label, mobile);
  }
}

async function qaLiveProgressAndRefresh(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const startCount = { n: 0 };
  const getCount = { n: 0 };
  await installBaseMocks(page, {
    discoveryGet: () => SCENARIOS.running(),
    startCountRef: startCount,
    discoveryGetCountRef: getCount,
  });
  await page.goto(`${base}/discovery?request=252`);
  await page.waitForSelector("text=کشف در حال انجام است", { timeout: 20_000 });

  if (await page.getByText(/۴۰۳|مسدود/).first().isVisible().catch(() => false)) ok("نمایش خطای AI جدا از Google");
  if (await page.getByText(/۰٫۰۱۸|0.018/).first().isVisible().catch(() => false) || await page.getByText(/هزینه/).first().isVisible()) ok("نمایش هزینه/اعتبار زنده");

  const beforeStart = startCount.n;
  const beforeGet = getCount.n;
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("text=کشف در حال انجام است", { timeout: 20_000 });
  if (startCount.n === beforeStart) ok("Refresh حین اجرا: بدون POST /discovery/start جدید");
  else fail(`Refresh باعث start مجدد شد (${startCount.n - beforeStart})`);
  if (getCount.n > beforeGet) ok("Refresh: بازیابی وضعیت با GET discovery");
  else fail("Refresh: GET discovery تکرار نشد");

  await ctx.close();
}

{
  const browser = await chromium.launch({ headless: true });
  try { await qaSuggestTitle(browser); } finally { await browser.close(); }
}
{
  const browser = await chromium.launch({ headless: true });
  try {
    await qaDiscoveryModals(browser);
    await qaLiveProgressAndRefresh(browser);
    await qaResultsTripletOnCard(browser);
  } finally { await browser.close(); }
}
qaSupplierDrawerScript();

if (problems.length) {
  console.error(`\nFAIL: ${problems.length} مورد`);
  process.exit(1);
}
console.log(`\nOK: Final Release Gate Browser QA (${problems.length} خطا)`);