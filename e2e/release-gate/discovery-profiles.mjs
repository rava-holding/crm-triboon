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
    origin: i ? "prior_run" : "this_run_web", barterWith: [], breakdown: [], city: i ? "اصفهان" : "تهران",
    runAt: "2026-12-11T09:05:00Z", runByName: "سارا کریمی",
    aiReason: i ? null : "خدمات تبلیغات دیجیتال و انتشار رپورتاژ آگهی با نیاز ثبت‌شده هم‌خوانی دارد.",
    profile: { status: "done", phones: i ? [] : ["02112345678", "02122334455"], siteReviewed: true,
      phoneSources: i ? {} : { "02112345678": "https://aftab.example/contact" },
      domain: i ? "aban.example" : "aftab.example", socials: i ? [] : [{ platform: "telegram", url: "https://t.me/brand" }, { platform: "whatsapp", url: "https://wa.me/989121234567" }, { platform: "bale", url: "https://ble.ir/brand" }],
      addresses: i ? [] : [{ label: "دفتر مرکزی", text: "تهران، میدان ونک، پلاک ۵", source: "https://aftab.example/contact" }], sources: ["https://aftab.example/contact"],
      summary: "این مجموعه در زمینهٔ تبلیغات دیجیتال، مشاورهٔ رسانه و انتشار رپورتاژ فعالیت دارد.", emails: [i ? "contact-sales-service@aban.example" : "info@aftab.example"] },
    seoAnalysis: i ? { status: "ok", analyzedAt: "2026-12-12T10:00:00Z" } : null,
  }));
  const request = { id: 5, title: "خدمات تبلیغات دیجیتال", products: [{ name: "تبلیغات" }], leads: { total: 0 } };
  const responses = {
    "/auth/me": { id: "1", name: "کارشناس", role: "admin", username: "admin" },
    "/requests": [request], "/requests/5": request, "/requests/counts": {}, "/calls/queue": { due: [], later: [] },
    "/discovery/5": {
      supplierContext: { pipelineBySupplier: {}, historyByDomain: {
        "aftab.example": { webDiscoveryCount: 2, runs: [], lastWebDiscoveryAt: "2026-12-12T10:15:00Z", lastWebDiscoveryBy: "رضا اکبری" },
      } },
      mode: "builtin", searchQueries: [], effectiveQueries: [], candidates, job: null,
      added: [{ id: "3", name: "آژانس سپید", domain: "sepid.example", score: 76, leadId: "2", leadStage: "negotiating", leadOwnerName: "پارسا آذری" }],
      rejected: [{ id: 4, name: "شرکت سرو", domain: "sarv.example", score: 22 }],
      hidden: [{ hideKey: "w:6", name: "فروشگاه باران", domain: "baran.example", score: 50 }], },
    "/scoring/profiles": [{ id: 1, name: "پیش‌فرض", config: { criteria: [], sources: {} } }],
    "/scoring/preview": [{ supplierId: "5", name: "گروه تبلیغاتی آرمان", domain: "arman.example", calls: 5, answered: 3, deals: 2, score: 80, products: [], breakdown: [] }],
    "/scoring/catalog": { kinds: [], siteSignals: [], templates: [], presets: [] },
  };
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname.slice(4);
    if (path.endsWith("/enrichment")) return route.fulfill({ json: { activeRunId: null, enrichment: { sections: {} }, plan: { sections: [], totals: {} } } });
    return route.fulfill({ json: responses[path] ?? [] });
  });
  responses["/suppliers/5"] = { contacts: [{ id: "1", name: "مدیر فروش", phone: "02122334455" }], products: ["خدمات چاپ"] };
  responses["/discovery/5"].added.push({ id: "6", name: "گروه نگین", domain: "negin.example", score: 55, supplierId: "5" });
  await page.goto((process.env.BASE_URL ?? "http://127.0.0.1:5173") + "/discovery?request=5", { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.equal(await page.locator("html").evaluate((root) => root.classList.contains("dark")), process.env.THEME === "dark");
  const open = async (name) => {
    await page.locator("article").filter({hasText:name}).getByText(name, { exact: true }).click();
    await dialog.getByRole("heading", { name, exact:true }).waitFor();
  };
  const dialog = page.getByRole("dialog", { name: "جزئیات تأمین‌کننده" });
  const close = async () => {
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state:"hidden" });
  };
  const shot = async (name) => {
    if (process.env.SHOTS) await dialog.screenshot({path: process.env.SHOTS + "/" + name + ".png", animations: "disabled"});
  };
  await open("رسانهٔ آفتاب");
  await dialog.locator('a[href="tel:02112345678"]').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await dialog.locator('a[href="tel:02122334455"]').waitFor();
  await dialog.getByRole("link", {name:"منبع نشانی"}).waitFor();
  for (const label of ["تلگرام", "واتس‌اپ", "بله"]) await dialog.getByRole("link", {name:label}).waitFor();
  await shot("profile");
  await dialog.getByRole("tab", {name: "خلاصه"}).focus();
  await page.keyboard.press("ArrowLeft");
  await dialog.getByRole("tab", { name: "تحلیل سئو", selected: true }).waitFor();
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 812 });
    for (const label of ["خلاصه", "تحلیل سئو", "سوابق", "امتیازدهی"]) {
      await dialog.getByRole("tab", { name: label }).click();
      const panel = dialog.getByRole("tabpanel", { name: label });
      await panel.waitFor();
      assert(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.clientHeight > 120), label);
      await shot("profile-" + width + "-" + label);
    }
  }
  await close();
  await open("فروشگاه آبان");
  await dialog.getByText(/شماره تماس، نشانی.*در صفحات بررسی‌شده پیدا نشد/).waitFor();
  await shot("missing-contact");
  await close();
  await open("گروه تبلیغاتی آرمان");
  await dialog.getByText("مدیر فروش").waitFor();
  assert.equal(await dialog.getByRole("tab").count(), 3);
  await close();
  await page.setViewportSize({width:1280, height:840});
  await open("گروه نگین");
  await dialog.getByText("مدیر فروش").waitFor();
  await dialog.getByRole("button", {name:"نمایش در کشوی کناری"}).click();
  await dialog.getByRole("button", {name:"نمایش به‌صورت مودال"}).waitFor();
  await shot("side");
  await close();
  assert.deepEqual(errors, []);
  console.log("Discovery profiles passed");
} finally {
  await browser.close();
}
