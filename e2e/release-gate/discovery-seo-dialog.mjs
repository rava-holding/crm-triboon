/** Run against the web app only. All API requests, including paid tools, are intercepted. */
import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ colorScheme: process.env.THEME === "dark" ? "dark" : "light", viewport: { width: 1366, height: 850 } });
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on("pageerror", (e) => { errors.push(e); console.error(e); });
  const candidates = ["رسانهٔ آفتاب", "فروشگاه آبان"].map((name, i) => ({
    name, id: i + 1, domain: i ? "aban.example" : "aftab.example", score: 85 - i, source: "web",
    origin: i ? "prior_run" : "this_run_web", barterWith: [], breakdown: i ? [] : [
      { id: "a", kind: "seo_activity", mode: "bonus", label: "فعالیت سئو", weight: 30, value: 0.8, points: 24, note: "شواهد فعالیت رسانه‌ای" },
    ], city: i ? "اصفهان" : "تهران",
    discoveryScores: i ? null : {
      barterEligibility: "unknown", salesOpportunityScore: 79, seoHealthScore: null,
      tribunePurchases: { status: "unknown", integrationStatus: "integration_disabled" },
      breakdown: { coverageNotes: [], seoHealth: {}, salesOpportunity: {} },
      scoreFamilies: {
        scoringEngineVersion: "v3",
        needFit: { displayScore: 85, status: "ok", criteriaBreakdown: [] },
        seoHealth: { displayScore: null, status: "insufficient_evidence", criteriaBreakdown: [] },
        salesOpportunity: { displayScore: 79, status: "ok", confidence: 0.82, criteriaBreakdown: [
          { key: "commercial", state: "measured", label: "ظرفیت تجاری", value: 75, weight: 0.2, note: "ثبت سفارش آنلاین" },
          { key: "advertising", state: "measured", label: "سابقهٔ تبلیغات", value: 85, weight: 0.25 },
          { key: "purchaseContext", state: "unavailable", label: "سابقهٔ خرید", value: null, weight: 0.2 },
        ] },
      },
    },
    runAt: "2026-12-11T09:05:00Z", runByName: "سارا کریمی",
    aiReason: i ? null : "خدمات تبلیغات دیجیتال و انتشار رپورتاژ آگهی با نیاز ثبت‌شده هم‌خوانی دارد.",
    profile: { status: "done", phones: i ? ["02112345678", "02122334455"] : ["02112345678"],
      phoneSources: i ? {} : { "02112345678": "https://aftab.example/contact" },
      domain: i ? "aban.example" : "aftab.example", socials: [], addresses: [], sources: [],
      summary: "این مجموعه در زمینهٔ تبلیغات دیجیتال، مشاورهٔ رسانه و انتشار رپورتاژ فعالیت دارد.", emails: [i ? "contact-sales-service@aban.example" : "info@aftab.example"] },
    seoAnalysis: i ? { status: "ok", analyzedAt: "2026-12-12T10:00:00Z" } : null,
  }));
  const request = { id: 5, title: "خدمات تبلیغات دیجیتال", products: [{ name: "تبلیغات" }], leads: { total: 0 } };
  const responses = {
    "/auth/me": { id: "1", name: "کارشناس", role: "admin", username: "admin" },
    "/requests": [request], "/requests/5": request, "/requests/counts": {}, "/calls/queue": { due: [], later: [] },
    "/discovery/5": {
      features: { openPageScoreEnabled: true, brokenLinkCheckEnabled: true },
      supplierContext: { pipelineBySupplier: {}, historyByDomain: {
        "aftab.example": { webDiscoveryCount: 2, runs: [
          { jobId: 11, scope: "this_request", startedByName: "رضا اکبری", at: "2026-12-12T10:15:00Z", jobStatus: "done" },
          { jobId: 10, scope: "other_request", startedByName: "سارا کریمی", at: "2026-12-11T09:05:00Z", jobStatus: "done" },
        ], lastWebDiscoveryAt: "2026-12-12T10:15:00Z", lastWebDiscoveryBy: "رضا اکبری" },
      } },
      mode: "builtin", searchQueries: [], effectiveQueries: [], candidates, job: null,
      added: [{ id: "3", name: "آژانس سپید", domain: "sepid.example", score: 76, leadId: "2", leadStage: "negotiating", leadOwnerName: "پارسا آذری" }],
      rejected: [{ id: 4, name: "شرکت سرو", domain: "sarv.example", score: 22 }],
      hidden: [{ hideKey: "w:6", name: "فروشگاه باران", domain: "baran.example", score: 50 }], },
    "/scoring/profiles": [{ id: 1, name: "پیش‌فرض", config: { criteria: [], sources: {} } }],
    "/scoring/preview": [{ supplierId: "5", name: "گروه تبلیغاتی آرمان", domain: "arman.example", calls: 5, answered: 3, deals: 2, score: 80, products: [], breakdown: [] }],
    "/scoring/catalog": { kinds: [], siteSignals: [], templates: [], presets: [] },
  };
  const posts = [];
  let status = "running";
  let blocked = false;
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice(4);
    if (path.endsWith("/open-page-score") || path.endsWith("/broken-links")) posts.push(path);
    if (path.endsWith("/enrichment")) return route.fulfill({ json: { activeRunId: null, enrichment: { sections: {} }, plan: { sections: [], totals: {} } } });
    if (path.endsWith("/seo-analysis/plan")) {
      const parts = url.searchParams.get("parts").split(",");
      const sections = parts.map((part) => ({
        id: { on_page: "on_page_seo", off_page: "backlink_evidence", technical: "technical_seo" }[part],
        completeness: "not_checked", requiresPaidApproval: false, estimatedUsd: 0,
      }));
      return route.fulfill({ json: {
        parts, sections, runSections: blocked ? [] : sections.map((s) => s.id), skippedPaid: blocked ? ["backlink_evidence"] : [], activeRunId: null,
        preview: { canSubmit: !blocked, selectedTotals: { estimatedUsd: 0 } },
        enabledTools: { on_page: [{ label: "Cheerio" }], off_page: [{ label: "OpenPageScore" }], technical: [{ label: "Google PageSpeed Insights" }] },
      } });
    }
    if (path.endsWith("/seo-analysis")) {
      posts.push({ path, ...route.request().postDataJSON() });
      return route.fulfill({ status: 202, json: { jobId: 7, skippedPaid: [] } });
    }
    if (path.endsWith("/runs/7/cancel")) status = "cancelled";
    if (path.includes("/runs/7")) return route.fulfill({ json: { status, checkpoint: { sections: ["on_page_seo", "technical_seo"] } } });
    return route.fulfill({ json: responses[path] ?? [] });
  });

  await page.goto((process.env.BASE_URL ?? "http://127.0.0.1:5173") + "/discovery?request=5", { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.equal(await page.locator("html").evaluate((root) => root.classList.contains("dark")), process.env.THEME === "dark");
  const cards = page.locator("article");
  const first = cards.filter({ hasText: "رسانهٔ آفتاب" });
  await cards.filter({ hasText: "گروه تبلیغاتی آرمان" }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  const shot = async (label, target = page) => {
    if (process.env.SHOTS) await target.screenshot({ path: process.env.SHOTS + "/" + label + ".png" });
  };
  assert.match(await first.innerText(), /رضا اکبری/);
  assert.match(await first.innerText(), /۱۳:۴۵/);
  assert.equal(await first.getByRole("link", { name: "منبع" }).getAttribute("href"), "https://aftab.example/contact");
  assert.equal(await cards.nth(1).getByRole("link", { name: "منبع" }).count(), 0);
  await cards.nth(1).getByText(/شمارهٔ دیگر/).click();
  await cards.nth(1).locator('a[href="tel:02122334455"]').waitFor();
  await cards.nth(1).getByText(/شمارهٔ دیگر/).click();
  const select = first.getByRole("button", { name: /انتخاب رسانه/ });
  await select.click();
  assert.equal(await select.getAttribute("aria-pressed"), "true");
  await select.click();
  await shot("cards", first.locator(".."));
  const button = first.getByRole("button", { name: /تحلیل سئو/ });
  const dialog = page.getByRole("dialog", { name: /تحلیل سئو/ });
  const submit = dialog.getByRole("button", { name: /شروع تحلیل/ });
  const height = (await first.boundingBox()).height;
  await button.click();
  await dialog.getByText("رایگان").waitFor();
  assert.equal((await first.boundingBox()).height, height);
  await shot("seo");
  await dialog.getByText("جزئیات", { exact: true }).click();
  await dialog.getByText(/Cheerio/).waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert(await button.evaluate((el) => el === document.activeElement));
  for (const width of [840, 375, 320]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 812 });
    assert(await cards.evaluateAll((rows) => rows.every((r) => r.scrollWidth <= r.clientWidth + 1)));
    await shot("card-" + width, first);
    await button.click();
    await dialog.getByText("رایگان").waitFor();
    assert(await dialog.evaluate((d) => d.scrollWidth === d.clientWidth && d.getBoundingClientRect().bottom <= innerHeight));
    await shot("seo-" + width);
    await page.mouse.click(2, 2);
    await dialog.waitFor({ state: "hidden" });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await button.click();
  await dialog.getByText("لغو انتخاب همه").click();
  assert(await submit.isDisabled());
  await dialog.getByText("انتخاب همه", { exact: true }).click();
  assert.equal(posts.length, 0);
  await dialog.getByRole("checkbox", { name: "سئوی خارجی" }).uncheck();
  await submit.click();
  await dialog.getByText("در حال تحلیل سایت…").waitFor();
  assert.deepEqual(posts, [{ path: "/discovery/5/candidates/1/seo-analysis", parts: ["on_page", "technical"], force: false }]);
  await dialog.getByText("بستن پنجره", { exact: true }).click();
  await button.click();
  await dialog.getByText("لغو تحلیل", { exact: true }).click();
  await dialog.getByText("تحلیل لغو شد").waitFor();
  await page.keyboard.press("Escape");
  blocked = true;
  await cards.nth(1).getByRole("button", { name: /تحلیل سئو/ }).click();
  await dialog.getByText(/بدون مجوز اعتباری/).waitFor();
  assert(await submit.isDisabled());
  await shot("seo-blocked", dialog);
  assert.equal(posts.length, 1);
  await page.keyboard.press("Escape");
  blocked = false;
  status = "running";
  await first.getByRole("button", { name: "رسانهٔ آفتاب", exact: true }).click();
  const panel = page.getByRole("tabpanel");
  for (const [name, text, file] of [["خلاصه", "تماس مستقیم", "summary"], ["سوابق", "اجراهای کشف", "history"], ["امتیازدهی", "عملکرد در معیارها", "scores"]]) {
    await page.getByRole("tab", { name }).click();
    await panel.getByText(text, { exact: true }).waitFor();
    assert(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    if (file === "scores") {
      await panel.getByText("اولویت پیگیری فروش · بالا").waitFor();
      await panel.getByText("تحلیل نشده", { exact: true }).waitFor();
      await panel.getByText("شواهد و دلیل امتیاز").click();
      await panel.getByText("خارج از محاسبه", { exact: true }).first().waitFor();
    }
    await shot(file);
  }
  await page.getByRole("tab", { name: "تحلیل سئو" }).click();
  await page.getByText("بک‌لینک و رپورتاژ آگهی", { exact: true }).waitFor();
  await shot("seo-tab");
  assert.equal(posts.length, 1);
  assert.equal(await page.getByText("مشاهدهٔ گزارش").count(), 0);
  await page.getByRole("button", { name: "تحلیل سئوی خارجی", exact: true }).click();
  await dialog.getByText("رایگان").waitFor();
  assert.equal(await dialog.getByRole("checkbox", { checked: true }).count(), 1);
  assert(await dialog.getByRole("checkbox", { name: "سئوی خارجی" }).isChecked());
  await Promise.all([page.waitForResponse(r => r.url().endsWith("/seo-analysis")), submit.click()]);
  assert.deepEqual(posts[1].parts, ["off_page"]);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /حذف‌شده‌ها/ }).click();
  await cards.filter({ hasText: "فروشگاه باران" }).waitFor();
  assert.deepEqual(errors, []);
  console.log("Discovery cards and SEO dialog passed");
} finally {
  await browser.close();
}
