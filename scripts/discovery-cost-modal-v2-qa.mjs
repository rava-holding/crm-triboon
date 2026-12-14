#!/usr/bin/env node
/** اسکرین‌شات مودال تأیید هزینه v2 — Mock API (بدون start). */
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ME, REQUEST_DETAIL, REQUEST_ITEM, SCORING_PROFILE, CATALOG, LONG_QUERIES } from "./discovery-panel-fixtures.mjs";

const base = process.env.AUDIT_BASE ?? "http://127.0.0.1:5178";
const out = process.env.SHOTS ?? join(process.cwd(), "ux-audit-out", "discovery-cost-modal-v2-after");
mkdirSync(out, { recursive: true });

function json(body, status = 200) {
  return { status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) };
}

const plan = {
  mode: "builtin",
  analysisMode: "smart",
  analysisExecution: { mode: "smart", modeLabel: "کشف هوشمند", multiPageOnPage: false, multiPageMax: 1 },
  vague: false,
  needsConfirm: true,
  reason: null,
  questions: [],
  queries: LONG_QUERIES.slice(0, 15),
  querySource: "rule",
  queryReason: null,
  queryUsage: { total: 23, google: 15, ai: 8, torob: 0, emalls: 0, reach: 0 },
  activeSources: { google: true, aiSearch: true, torob: false, emalls: false, web: false },
  estimate: {
    usdTypical: 0.0476, aiUsdTypical: 0.0326, searchUsdTypical: 0.015,
    usdMax: 0.0762,
    usdMin: 0.03,
    basis: "price",
    items: [
      { step: "ai:query", label: "ساخت عبارت‌ها", model: "openai/gpt-6-luna", calls: 2, usd: 0.004, basis: "price" },
      { step: "search_serper", label: "جست‌وجوی Serper", model: "serper", calls: 15, usd: 0.015, basis: "price" },
      { step: "ai_search:openai/gpt-6-luna", label: "جست‌وجوی وب AI", model: "openai/gpt-6-luna", calls: 8, usd: 0.018, basis: "price" },
      { step: "seo:onpage", label: "تحلیل SEO On-page", model: "openai/gpt-6-luna", calls: 10, usd: 0.008, basis: "price" },
    ],
    provider: {
      name: "ai.starimg",
      balance: 4_100_794,
      balancePeak: 6_470_340,
      balancePct: 63,
      unitsEstimate: 36_244,
      priced: true,
    },
  },
  searchCredits: { estimate: 30, discovery: 15, offpage: 5, visibility: 0, brand: 0, retry: 15, remaining: 1379, provider: "serper" },
  dailyCapRemainingUsd: 4.086,
  models: { query: "openai/gpt-6-luna", scoring: "openai/gpt-6-luna", profile: null },
  searchModels: ["openai/gpt-6-luna"],
  webResults: 8,
  resultCount: 10,
  provider: "ai.starimg",
};

async function installMocks(page) {
  let failed = false;
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api/, "");
    const method = route.request().method();
    const qs = url.search;
    if (path === "/auth/me") return route.fulfill(json({ ...ME, role: "admin" }));
    if (path === "/auth/login" && method === "POST") return route.fulfill(json(ME));
    if (path === "/requests") {
      if (qs.includes("assignee=me")) return route.fulfill(json([]));
      if (qs.includes("paged=1")) return route.fulfill(json({ items: [REQUEST_ITEM], total: 1, limit: 30, offset: 0 }));
      return route.fulfill(json([REQUEST_ITEM]));
    }
    if (path === "/requests/counts") return route.fulfill(json({ open: 1, unassigned: 0, mine: 1 }));
    if (path === "/requests/252") return route.fulfill(json(REQUEST_DETAIL));
    if (path === "/discovery/252" && method === "GET") {
      return route.fulfill(json({ mode: "builtin", searchQueries: plan.queries, job: null, candidates: [] }));
    }
    if (path === "/discovery/252/plan" && method === "POST") {
      const body = route.request().postDataJSON();
      const n = body.overrides?.maxResults ?? 10;
      assert.ok(n >= 1 && n <= 30);
      if (n !== 20) return route.fulfill(json({ ...plan, resultCount: n }));
      assert.equal(body.reestimateOnly, true);
      if (!failed) {
        failed = true;
        return route.fulfill(json({ error: "test" }, 400));
      }
      return route.fulfill(json({ ...plan, resultCount: 20, estimate: { ...plan.estimate, usdTypical: 0.0976, aiUsdTypical: 0.0826, usdMax: 0.16 } }));
    }
    if (path === "/discovery/252/phrase-pool/warm") return route.fulfill(json({ complete: true }));
    if (path === "/discovery/start") return route.fulfill(json({ id: 8 }));
    if (path === "/discovery/252/queries" && method === "PUT") return route.fulfill(json({ searchQueries: plan.queries }));
    if (path === "/discovery/252/suggest-queries" && method === "POST") {
      return route.fulfill(json({ queries: plan.queries, specific: true, reason: "mock", source: "rule" }));
    }
    if (path === "/discovery/landing") return route.fulfill(json({ hasAny: true, autoRequestId: null }));
    if (path === "/scoring/profiles") return route.fulfill(json([SCORING_PROFILE]));
    if (path === "/scoring/catalog") return route.fulfill(json(CATALOG));
    if (path === "/scoring/ai-models") return route.fulfill(json([]));
    if (path === "/scoring/preview" && method === "POST") return route.fulfill(json([]));
    if (path === "/calls/queue") return route.fulfill(json({ due: [], later: [], fresh: [] }));
    if (path === "/avatars") return route.fulfill(json([]));
    if (path === "/dev/status") return route.fulfill(json({ enabled: false }));
    return route.fulfill(json({}, method === "GET" ? 404 : 204));
  });
}

async function openCostStep(page) {
  page.on("pageerror", console.error);
  await page.goto(`${base}/discovery?request=252`, { waitUntil: "networkidle" });
  assert.equal(await page.locator("html").evaluate((root) => root.classList.contains("dark")), process.env.THEME === "dark");
  await page.getByRole("button", { name: /شروع کشف/ }).click();
  await page.getByText("کشف هوشمند و عبارت").waitFor({ timeout: 25_000 });
  const dlg = page.getByRole("dialog", { name: "آماده‌سازی کشف هوشمند" });
  if (process.env.SHOTS) await dlg.screenshot({ path: join(out, `phrases-${page.viewportSize().width}.png`), animations: "disabled" });
  await dlg.getByRole("button", { name: /ادامه به تأیید هزینه/ }).click();
  await dlg.getByText("تعداد سایت‌ها و بودجهٔ کشف").waitFor({ timeout: 25_000 });
  return dlg;
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  for (const width of [1280, 390, 320]) {
    const page = await browser.newPage({ colorScheme: process.env.THEME === "dark" ? "dark" : "light", viewport: { width, height: width === 320 ? 680 : 900 } });
    page.setDefaultTimeout(15000);
    await installMocks(page);
    const dlg = await openCostStep(page);
    await dlg.screenshot({ path: join(out, `cost-${width}.png`), animations: "disabled" });
    assert.ok(await dlg.getByTestId("request-form-scroll").evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    const start = dlg.getByRole("button", { name: /تأیید و شروع/ });
    const section = dlg.getByRole("region", { name: "تعداد سایت‌های جدید" });
    assert.deepEqual(await section.locator("button[aria-pressed]").allTextContents(),
      ["۵ سایت", "۱۰ سایت", "۱۵ سایت", "۲۰ سایت", "۲۵ سایت", "۳۰ سایت"]);
    if (width === 1280) {
      const group = section.getByRole("group", { name: "تعداد نتیجه" });
      const more = group.getByRole("button", { name: "بیشتر" });
      const less = group.getByRole("button", { name: "کمتر" });
      await section.getByText("۳۰ سایت", { exact: true }).click();
      await group.getByText("۳۰", { exact: true }).waitFor();
      assert.ok(await more.isDisabled());
      await section.getByText("۵ سایت", { exact: true }).click();
      await group.getByText("۵", { exact: true }).waitFor();
      for (const n of ["۴", "۳", "۲", "۱"]) {
        await less.click();
        await group.getByText(n, { exact: true }).waitFor();
      }
      assert.ok(await less.isDisabled());
      await more.click();
      await group.getByText("۲", { exact: true }).waitFor();
      await section.getByText("۱۰ سایت").click();
      await group.getByText("۱۰", { exact: true }).waitFor();
    }
    await dlg.getByRole("button", { name: "۲۰ سایت" }).click();
    await dlg.getByRole("alert").waitFor();
    assert.ok(await start.isDisabled());
    await dlg.getByRole("alert").scrollIntoViewIfNeeded();
    if (process.env.SHOTS) await dlg.screenshot({ path: join(out, `retry-${width}.png`), animations: "disabled" });
    assert.equal(await dlg.getByRole("button", { name: "۱۰ سایت" }).getAttribute("aria-pressed"), "true");
    await dlg.getByRole("button", { name: "تلاش دوباره" }).click();
    await dlg.locator('button[aria-pressed="true"]', { hasText: "۲۰ سایت" }).waitFor();
    await dlg.getByRole("radio", { name: /سقف بیشتر/ }).check();
    const sent = page.waitForRequest((req) => req.url().endsWith("/api/discovery/start"));
    await start.click();
    const payload = (await sent).postDataJSON();
    assert.equal(payload.overrides.maxResults, 20);
    assert.equal(payload.acceptedUsd, 0.16);
    await page.close();
  }
} finally {
  await browser.close();
}
console.log("Cost modal: recalculation, retry and accepted budget passed");
