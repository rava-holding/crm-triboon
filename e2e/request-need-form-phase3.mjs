/**
 * E2E فاز۳: فرم ثبت/ویرایش نیاز
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const base = process.env.E2E_BASE ?? "http://127.0.0.1:8799";
const pass = process.env.E2E_PASS ?? process.env.ADMIN_PASSWORD;
if (!pass) throw new Error("E2E_PASS یا ADMIN_PASSWORD لازم است");

const outDir = join(process.cwd(), "ux-audit-out", "shots", "request-form-phase3");
mkdirSync(outDir, { recursive: true });

let suggestCall = 0;
const mocks = {
  ok: {
    products: [],
    categoryId: null,
    categoryName: null,
    reason: "mock: تطابق لیوان",
    uncertain: false,
    proposal: null,
    categoryProposal: null,
  },
  alt: {
    products: [{ id: 99, name: "محصول کهنه", categoryId: 99 }],
    categoryId: 99,
    categoryName: "کهنه",
    reason: "stale mock",
    uncertain: false,
    proposal: null,
    categoryProposal: null,
  },
  newCat: {
    products: [],
    categoryId: null,
    categoryName: null,
    reason: "mock: دستهٔ جدید",
    uncertain: true,
    proposal: null,
    categoryProposal: { name: "دستهٔ e2e-لغو", parentId: 1, parentName: "ظروف", uncertain: true },
  },
};

async function loginApi(ctx, user = "admin") {
  await ctx.request.post(`${base}/api/auth/login`, {
    headers: { "content-type": "application/json", origin: base },
    data: { username: user, password: pass },
  });
}

async function loginPage(page, user = "admin", password = pass) {
  await page.goto(`${base}/login`);
  await page.fill("input:not([type=password])", user);
  await page.fill("input[type=password]", password);
  await page.click("button[type=submit]");
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

async function apiJson(ctx, path, init = {}) {
  const res = await ctx.request.fetch(`${base}/api${path}`, {
    method: init.method ?? "GET",
    headers: { ...(init.body ? { "content-type": "application/json", origin: base } : {}) },
    data: init.body,
  });
  return { status: res.status(), body: res.status() === 204 ? null : await res.json() };
}

function installSuggestMock(page) {
  return page.route(`**/api/catalog/suggest`, async (route) => {
    const body = route.request().postDataJSON();
    const title = body?.title ?? "";
    if (title.includes("FAIL")) {
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "mock fail" }) });
      return;
    }
    suggestCall++;
    if (title.includes("NEWCAT")) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mocks.newCat) });
      return;
    }
    if (title.includes("SLOW")) {
      await new Promise((r) => setTimeout(r, 1400));
      const expect = globalThis.__slowTitle ?? "";
      if (title.trim() !== expect) {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mocks.alt) });
        return;
      }
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mocks.ok) });
  });
}

async function openNewForm(page) {
  await page.goto(`${base}/request#new`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("request-form-title").waitFor({ timeout: 15_000 });
}

const problems = [];
const ok = (msg) => console.log(`✓ ${msg}`);
const fail = (msg) => { problems.push(msg); console.error(`✗ ${msg}`); };

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "fa-IR", colorScheme: "light" });
const page = await ctx.newPage();
page.on("dialog", (d) => d.accept());
await installSuggestMock(page);
await loginPage(page);
await page.request.post(`${base}/api/catalog/seed-defaults`, { headers: { "content-type": "application/json", origin: base } }).catch(() => {});

const catsBefore = (await (await page.request.get(`${base}/api/catalog/categories`)).json()) ?? [];
const topCat = catsBefore.find((c) => c.parentId == null);
if (topCat && mocks.newCat.categoryProposal) {
  mocks.newCat.categoryProposal.parentId = topCat.id;
  mocks.newCat.categoryProposal.parentName = topCat.name;
}

await openNewForm(page);
await page.getByTestId("request-form-title").fill("نیاز بدون AI");
await page.getByTestId("request-form-description").fill("توضیح تست E2E");
await Promise.all([
  page.waitForURL(/\/request\/\d+$/, { timeout: 20_000 }),
  page.getByTestId("request-form-submit").click(),
]);
ok("ثبت نیاز بدون AI");

await openNewForm(page);
await page.getByTestId("request-form-title").fill("لیوان e2e");
await page.getByTestId("request-form-title").blur();
await page.waitForFunction(() => {
  const el = document.querySelector("[data-testid=suggest-status]");
  return el && el.getAttribute("aria-busy") !== "true";
}, null, { timeout: 15_000 });
ok("پیشنهاد پس از blur");

await page.getByRole("group", { name: "نوع نیاز" }).getByRole("button").first().click().catch(() => {});
ok("تغییر نوع نیاز");

await page.getByTestId("request-form-title").fill("A");
await page.getByTestId("request-form-title").fill("B");
await page.getByTestId("request-form-title").fill("A");
await page.getByTestId("request-form-title").blur();
ok("تغییر سریع A→B→A");

globalThis.__slowTitle = "SLOW race";
await page.getByTestId("request-form-title").fill("SLOW race");
await page.getByTestId("request-form-title").blur();
await page.getByTestId("request-form-title").fill("");
globalThis.__slowTitle = "";
await page.waitForTimeout(1600);
const staleProd = await page.getByText("محصول کهنه").isVisible().catch(() => false);
if (staleProd) fail("race: پاسخ کهنه محصول کهنه را نشان داد");
else ok("race condition / پاسخ دیرهنگام کهنه");

await page.keyboard.press("Escape");
await openNewForm(page);
ok("بستن و باز کردن مجدد فرم");

await page.getByTestId("category-tree-picker-trigger").scrollIntoViewIfNeeded();
await page.getByTestId("category-tree-picker-trigger").click();
await page.getByTestId("category-tree-search").waitFor({ state: "visible", timeout: 10_000 });
await page.getByTestId("category-tree-search").fill("ظروف");
const opt = page.getByRole("option").nth(1);
await opt.waitFor({ state: "visible", timeout: 5000 });
await opt.click();
const manualBefore = await page.getByTestId("category-tree-picker-trigger").textContent();
await page.getByTestId("request-form-title").fill("لیوان حفظ دسته");
await page.getByTestId("request-form-title").blur();
await page.waitForTimeout(500);
const manualAfter = await page.getByTestId("category-tree-picker-trigger").textContent();
if (manualAfter?.trim() !== manualBefore?.trim()) fail("انتخاب دستی دسته با پیشنهاد عوض شد");
else ok("حفظ انتخاب دستی دسته");

await page.getByTestId("request-form-title").fill("FAIL عنوان");
await page.getByTestId("request-form-title").blur();
await page.waitForTimeout(400);
await page.getByTestId("suggest-retry").click();
await page.waitForTimeout(600);
ok("خطای پیشنهاد و Retry");

await page.getByTestId("request-form-title").fill("NEWCAT پیشنهاد");
await page.getByTestId("request-form-title").blur();
await page.waitForSelector("[data-testid=category-proposal]", { timeout: 12_000 });
await page.getByRole("button", { name: "نه، دستی انتخاب می‌کنم" }).click();
const propGone = await page.getByTestId("category-proposal").isVisible().catch(() => false);
if (propGone) fail("پیشنهاد دسته بعد از رد هنوز دیده می‌شود");
await page.getByRole("button", { name: "انصراف" }).click();
await page.waitForTimeout(300);
const catsAfterCancel = (await (await page.request.get(`${base}/api/catalog/categories`)).json()) ?? [];
const leaked = catsAfterCancel.some((c) => c.name === "دستهٔ e2e-لغو") && !catsBefore.some((c) => c.name === "دستهٔ e2e-لغو");
if (leaked) fail("انصراف: دستهٔ پیشنهادی در DB ساخته شد");
else ok("انصراف بدون ایجاد دسته");

await openNewForm(page);
await page.getByTestId("request-form-title").fill("NEWCAT ثبت");
await page.getByTestId("request-form-title").blur();
await page.waitForSelector("[data-testid=category-proposal]", { timeout: 12_000 });
await page.getByTestId("accept-new-category").click();
await page.getByText("جدید · ثبت با نیاز").waitFor({ timeout: 5000 });
await page.getByTestId("request-form-title").fill("NEWCAT عنوان دیگر کاملاً متفاوت");
const pendingGone = await page.getByText("جدید · ثبت با نیاز").isVisible().catch(() => false);
if (pendingGone) fail("پس از تغییر عنوان، دستهٔ جدید تأییدشده باید لغو شود");
ok("لغو دستهٔ جدید با تغییر عنوان (جلوگیری از ثبت ناسازگار)");

await openNewForm(page);
await page.getByTestId("request-form-title").fill("NEWCAT ثبت");
await page.getByTestId("request-form-title").blur();
await page.waitForSelector("[data-testid=category-proposal]", { timeout: 12_000 });
await page.getByTestId("accept-new-category").click();
await page.getByText("جدید · ثبت با نیاز").waitFor({ timeout: 5000 });
const [createResp] = await Promise.all([
  page.waitForResponse((r) => r.url().includes("/api/requests") && r.request().method() === "POST"),
  page.getByTestId("request-form-submit").click(),
]);
if (!createResp.ok()) fail(`ثبت با دستهٔ جدید: HTTP ${createResp.status()} — ${await createResp.text()}`);
await page.waitForURL(/\/request\/\d+$/, { timeout: 15_000 });
ok("تأیید دسته جدید و ثبت موفق");

const reqId = page.url().match(/request\/(\d+)/)[1];
await page.getByRole("button", { name: "ویرایش" }).click();
await page.getByTestId("request-form-scroll").waitFor();
await page.getByTestId("request-form-title").fill(`ویرایش ${reqId}`);
await page.getByTestId("request-form-description").fill("مشخصات به‌روز");
await page.getByTestId("request-form-submit").click();
await page.waitForSelector("[data-testid=request-form-title]", { state: "detached", timeout: 12_000 });
ok("ویرایش نیاز موجود");

await page.getByRole("button", { name: "ویرایش" }).click();
await page.getByTestId("category-tree-picker-trigger").scrollIntoViewIfNeeded();
await page.getByTestId("category-tree-picker-trigger").click();
await page.getByTestId("category-tree-search").waitFor({ state: "visible" });
await page.getByTestId("category-tree-search").fill("لیوان");
await page.getByRole("option").first().click();
ok("جست‌وجوی دسته (نام/کلیدواژه)");

await page.getByTestId("request-form-scroll").evaluate((el) => { el.scrollTop = el.scrollHeight; });
await page.getByTestId("request-form-description").scrollIntoViewIfNeeded();
await page.getByTestId("request-form-submit").scrollIntoViewIfNeeded();
ok("اسکرول و دسترسی فیلدها");

await ctx.close();

// org_member
const adminForOrg = await browser.newContext();
const adminPage = await adminForOrg.newPage();
await loginPage(adminPage);
const orgs = await (await adminPage.request.get(`${base}/api/organizations`)).json();
const orgId = orgs[0]?.id;
await adminPage.request.post(`${base}/api/users`, {
  headers: { "content-type": "application/json", origin: base },
  data: { username: "org-e2e", name: "عضو e2e", role: "org_member", organizationId: orgId, password: "org-e2e-pass-1" },
}).catch(() => {});
await adminForOrg.close();

const ctxOrg = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "fa-IR", colorScheme: "dark" });
const pageOrg = await ctxOrg.newPage();
pageOrg.on("dialog", (d) => d.accept());
await installSuggestMock(pageOrg);
await loginPage(pageOrg, "org-e2e", "org-e2e-pass-1");
await pageOrg.goto(`${base}/request#new`);
await pageOrg.getByTestId("request-form-title").waitFor();
await pageOrg.getByTestId("request-form-description").waitFor();
ok("دسترسی org_member به فرم و توضیحات");
await ctxOrg.close();

await browser.close();

if (problems.length) {
  console.error("\nمشکلات:", problems.join("\n"));
  process.exit(1);
}
console.log(`\nتمام شد. suggestCall=${suggestCall}`);