/** Run against Vite. All sites and search results are simulated locally. */
import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ colorScheme: process.env.THEME === "dark" ? "dark" : "light", viewport: { width: 1366, height: 900 } });
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on("pageerror", (e) => { errors.push(e); console.error(e); });
  const request = { id: 5, title: "خدمات تبلیغات دیجیتال", products: [{ name: "تبلیغات" }], leads: { total: 0 } };
  const now = Date.now();
  const recent = [
    { name: "آژانس سپید", domain: "sepid.example", source: "google" },
    { name: "رسانهٔ آفتاب", domain: "aftab.example", source: "ai:test/model" },
  ];
  const pending = { state: "pending", notes: [] };
  const progress = {
    startedAt: now, updatedAt: now, recent, top: [], costUsd: 0, finalized: [],
    runContext: { analysisMode: "smart", analysisModeLabel: "کشف هوشمند",
      pledgeFa: ["بررسی منابع فعال این نیاز و حذف نتایج تکراری"],
      aiSearch: { phrases: ["رسانه‌های تخصصی ایران", "انتشار آگهی", "تبلیغات دیجیتال سازمانی"] } },
    counts: { requested: 10, found: 2, fresh: 0, ranked: 0, rawHits: 3 },
    stages: {
      history: { state: "done", startedAt: now - 8500, endedAt: now - 4000, notes: [], detail: "سوابق قبلی بررسی شد" },
      search: { state: "active", startedAt: now - 4000, done: 1, total: 2, notes: ["گزارش نمونهٔ جست‌وجو"], detail: "بررسی منابع انتخاب‌شده برای این نیاز" },
      merge: pending, sites: pending, enrich: pending, seo: pending, score: pending, save: pending,
    },
  };
  const job = { id: 3, kind: "builtin", status: "running", query: request.title, log: [], profileName: null, progress, planned: ["google", "ai:test/model"],
    runs: [{ source: "google", found: 2, error: null }], startedAt: new Date(now - 8500).toISOString(), finishedAt: null };
  const responses = {
    "/auth/me": { id: "1", name: "کارشناس", role: "admin", username: "admin" },
    "/requests": [request], "/requests/5": request, "/requests/counts": {}, "/calls/queue": { due: [], later: [] },
    "/discovery/5": { mode: "builtin", job, quotaQueued: 45, searchQueries: [], effectiveQueries: [request.title], candidates: [], added: [], rejected: [], hidden: [] },
    "/scoring/profiles": [{ id: 1, name: "پیش‌فرض", config: { criteria: [], sources: {} } }],
    "/scoring/catalog": { kinds: [], siteSignals: [], templates: [], presets: [] },
  };
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice(4);
    if (path === "/site-favicon") {
      return route.fulfill(url.searchParams.get("domain") === "aftab.example"
        ? { contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="13" fill="#f3a426"/></svg>' }
        : { status: 404 });
    }
    return route.fulfill({ json: responses[path] ?? [] });
  });
  await page.goto((process.env.BASE_URL ?? "http://127.0.0.1:5173") + "/discovery?request=5", { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.equal(await page.locator("html").evaluate((root) => root.classList.contains("dark")), process.env.THEME === "dark");
  const stage = page.getByRole("region", { name: "پیشرفت زندهٔ کشف" });
  await stage.getByText("انتشار آگهی", { exact: true }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  await stage.scrollIntoViewIfNeeded();
  await stage.getByText("S", { exact: true }).waitFor();
  assert.ok(await stage.locator('img[src*="aftab"]').evaluate(async (img) => { await img.decode(); return img.naturalWidth; }));
  for (const width of [1366, 780, 375, 320]) {
    await page.setViewportSize({ width, height: 900 });
    if (process.env.SHOTS) await stage.screenshot({ path: process.env.SHOTS + "/progress-" + width + ".png" });
    assert.ok(await stage.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), "progress overflow at " + width);
  }
  await stage.getByRole("button", { name: /درک نیاز/ }).click();
  await stage.getByText("سوابق قبلی بررسی شد").waitFor();
  await stage.getByRole("button", { name: /بازگشت به مرحله/ }).click();
  await stage.getByText("انتشار آگهی").waitFor();
  await stage.getByText(/گزارش این مرحله/).click();
  await stage.getByText("گزارش نمونهٔ جست‌وجو").waitFor();

  const radar = stage.getByRole("region", { name: "رادار کشف" });
  await radar.getByRole("img", { name: "۰ از ۱۰ سایت نهایی" }).waitFor();
  await radar.evaluate((el) => {
    const gauge = el.querySelector('[role="img"]');
    window.radarFrames = [];
    new MutationObserver(() => window.radarFrames.push(gauge.getAttribute("aria-label"))).observe(gauge, { attributes: true, attributeFilter: ["aria-label"] });
  });
  const saved = Array.from({ length: 10 }, (_, n) => ({ domain: "shop" + n + ".example", name: "نتیجه " + (n + 1) }));
  progress.finalized = saved.slice(0, 7);
  progress.counts.saved = 7;
  await radar.getByRole("img", { name: "۷ از ۱۰ سایت نهایی" }).waitFor();
  await radar.getByText("shop6.example").waitFor();
  await page.setViewportSize({ width: 1366, height: 1100 });
  if (process.env.SHOTS) await stage.screenshot({ path: process.env.SHOTS + "/radar.png" });
  progress.finalized = saved;
  progress.counts.saved = 10;
  await radar.getByRole("img", { name: "۱۰ از ۱۰ سایت نهایی" }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.radarFrames), saved.map((_, n) => (n + 1).toLocaleString("fa-IR") + " از ۱۰ سایت نهایی"));
  await radar.getByText("shop9.example").waitFor();
  job.status = "done";
  progress.finalized = saved.slice(0, 7);
  progress.counts.saved = 7;
  job.finishedAt = new Date().toISOString();
  job.planned = ["google"];
  progress.runContext.aiSearch = { phrases: [], skippedForQuota: true };
  for (const key of Object.keys(progress.stages)) progress.stages[key] = { state: "done", notes: [] };
  progress.top = [{ ...recent[1], score: 90 }];
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /مشاهدهٔ مراحل/ }).click();
  await radar.getByRole("img", { name: "۷ از ۱۰ سایت نهایی" }).waitFor();
  await stage.getByText("بالاترین امتیازها").waitFor();
  await stage.getByRole("button", { name: /جست‌وجو/ }).click();
  await stage.getByText(/گوگل به تعداد کافی/).waitFor();
  assert.equal(await stage.getByText("انتشار آگهی").count(), 0);
  assert.deepEqual(errors, []);
  console.log("Discovery search progress passed");
} finally {
  await browser.close();
}
