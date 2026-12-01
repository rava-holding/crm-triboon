/** کنترل بصری PhraseEditor با Mock AI — بدون فراخوانی مدل واقعی */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const base = process.env.AUDIT_BASE ?? "http://localhost:5174";
const out = "ux-audit-out/phrase-editor";
mkdirSync(out, { recursive: true });

const MOCK7 = {
  queries: [
    "میز اداری",
    "تولیدکننده میز اداری",
    "عمده میز اداری",
    "میز اداری سازمانی",
    "کارخانه میز و صندلی اداری",
    "پخش میز اداری",
    "میز مدیریت MDF",
  ],
  specific: true,
  reason: null,
  source: "ai",
  model: "mock/query-gen",
  dimensions: ["product", "manufacturer", "wholesale", "organizational", "manufacturer", "wholesale", "product"],
};

const MOCK_COMPLEMENT = {
  queries: [
    ...MOCK7.queries,
    "تامین میز اداری شرکت‌ها",
    "فروشگاه تخصصی مبلمان اداری",
  ],
  specific: true,
  reason: null,
  source: "ai",
  model: "mock/query-gen",
  added: ["تامین میز اداری شرکت‌ها", "فروشگاه تخصصی مبلمان اداری"],
};

async function login(page) {
  await page.goto(`${base}/login`);
  await page.getByLabel("نام کاربری").fill("admin");
  await page.getByLabel("رمز عبور").fill("admin-pass-123");
  await page.getByRole("button", { name: "ورود" }).click();
  await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 15000 });
}

async function openPhraseModal(page, requestId) {
  await page.goto(`${base}/discovery?request=${requestId}`);
  await page.getByText("کشف از وب").first().waitFor({ timeout: 20000 });
  await page.locator("section").filter({ hasText: "کشف از وب" }).getByRole("button", { name: "ویرایش" }).click();
  await page.getByRole("dialog").waitFor({ timeout: 15000 });
  await page.getByRole("textbox", { name: "عبارت 1" }).waitFor({ timeout: 15000 });
}

async function shot(page, name) {
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ locale: "fa-IR" });
const page = await ctx.newPage();

let complementMode = false;
await page.route("**/api/discovery/*/suggest-queries", async (route) => {
  const post = route.request().postDataJSON();
  if (complementMode && post?.mode === "complement" && post?.existing?.length) {
    const merged = [...post.existing, ...(MOCK_COMPLEMENT.added ?? [])];
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...MOCK_COMPLEMENT, queries: merged }) });
    return;
  }
  await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(MOCK7) });
});
await page.route("**/api/discovery/*/plan", async (route) => {
  if (route.request().method() === "POST") {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        mode: "builtin", vague: false, reason: null, questions: [], needsConfirm: true,
        queries: MOCK7.queries,
        queryUsage: { total: 7, torob: 2, emalls: 2, google: 7, reach: 8, ai: 7 },
        estimate: null, dailyCapRemainingUsd: 5, searchCredits: null,
        models: { query: "mock", scoring: null, profile: null }, searchModels: [], webResults: 8,
      }),
    });
    return;
  }
  await route.continue();
});

await login(page);
// use same origin cookies via page.evaluate fetch
const firstId = await page.evaluate(async () => {
  const r = await fetch("/api/requests?limit=30");
  const j = await r.json();
  const items = j.items ?? j;
  const open = items.find((x) => x.status === "open" || x.status === "in_progress") ?? items[0];
  if (!open?.id) throw new Error("no request");
  return open.id;
});

await openPhraseModal(page, firstId);
await page.getByRole("button", { name: "پیشنهاد از نو" }).click();
await page.getByRole("button", { name: "تأیید و جایگزینی" }).click();
await page.waitForTimeout(500);
await shot(page, "01-light-7-mock");

await page.getByRole("textbox", { name: "عبارت 1" }).fill("میز اداری ویرایش‌شده");
await page.getByRole("button", { name: "افزودن عبارت" }).click();
await page.getByRole("textbox", { name: "عبارت 8" }).fill("عبارت دستی کاربر");
complementMode = true;
await page.getByRole("button", { name: "پیشنهاد تکمیلی" }).click();
await page.waitForTimeout(600);
const texts = await page.locator('input[aria-label^="عبارت"]').evaluateAll((els) => els.map((e) => (e).value));
if (!texts[0].includes("ویرایش‌شده")) throw new Error("complement lost manual edit");
if (texts.length < 9) throw new Error(`expected complement growth got ${texts.length}`);

await page.getByRole("textbox", { name: "عبارت 2" }).fill("میز اداری");
await page.getByRole("textbox", { name: "عبارت 3" }).fill("میز اداری");
await shot(page, "02-similarity-warning");

for (let i = texts.length; i < 12; i++) {
  const last = page.locator('input[aria-label^="عبارت"]').last();
  await last.fill(`قطب-${i}-${i * 3}`);
  if (i < 11) { await page.getByRole("button", { name: "افزودن عبارت" }).click(); }
}
await shot(page, "03-many-phrases");

await page.emulateMedia({ colorScheme: "dark" });
await shot(page, "04-dark");

const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "fa-IR" });
const mp = await mobile.newPage();
await mp.route("**/api/discovery/*/suggest-queries", (r) => r.fulfill({ status: 200, body: JSON.stringify(MOCK7) }));
await login(mp);
await openPhraseModal(mp, firstId);
await shot(mp, "05-mobile-rtl");

// settings
await page.goto(`${base}/settings`);
await page.getByRole("searchbox", { name: "جست‌وجو در همهٔ تنظیمات" }).fill("تعداد پیش‌فرض عبارت");
await page.waitForTimeout(300);
await shot(page, "06-settings-default-count");

await browser.close();
console.log(`OK phrase-editor visual -> ${out}/`);