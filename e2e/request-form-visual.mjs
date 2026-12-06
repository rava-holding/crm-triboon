/**
 * اسکرین‌شات فرم ثبت و ویرایش — ۴ viewport × ۲ حالت
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const base = process.env.E2E_BASE ?? "http://127.0.0.1:8799";
const pass = process.env.E2E_PASS ?? process.env.ADMIN_PASSWORD;
if (!pass) throw new Error("E2E_PASS لازم است");

const outDir = join(process.cwd(), "ux-audit-out", "shots", "request-form-phase3");
mkdirSync(outDir, { recursive: true });

const viewports = [
  { name: "desktop-light", width: 1280, height: 800, colorScheme: "light" },
  { name: "desktop-dark", width: 1280, height: 800, colorScheme: "dark" },
  { name: "mobile-light", width: 390, height: 844, colorScheme: "light" },
  { name: "mobile-dark", width: 390, height: 844, colorScheme: "dark" },
];

async function loginApi(ctx) {
  await ctx.request.post(`${base}/api/auth/login`, {
    headers: { "content-type": "application/json", origin: base },
    data: { username: "admin", password: pass },
  });
}

async function loginPage(page) {
  await page.goto(`${base}/login`);
  await page.fill("input:not([type=password])", "admin");
  await page.fill("input[type=password]", pass);
  await page.click("button[type=submit]");
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

const browser = await chromium.launch({ headless: true });

async function mockSuggest(page) {
  await page.route("**/api/catalog/suggest", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ products: [], categoryId: null, categoryName: null, reason: null, proposal: null, categoryProposal: null }),
    });
  });
}

for (const v of viewports) {
  const ctx = await browser.newContext({
    viewport: { width: v.width, height: v.height },
    locale: "fa-IR",
    colorScheme: v.colorScheme,
  });
  const page = await ctx.newPage();
  await mockSuggest(page);
  await loginPage(page);
  const res = await page.request.post(`${base}/api/requests`, {
    headers: { "content-type": "application/json", origin: base },
    data: { title: `visual-edit-${Date.now()}` },
  });
  const reqId = (await res.json()).id;

  await page.goto(`${base}/request#new`);
  await page.getByTestId("request-form-title").waitFor();
  await page.getByTestId("request-form-title").fill("لیوان بستنی — نمونهٔ بصری");
  await page.getByTestId("request-form-description").fill("برند نمونه، ابعاد ۲۰۰ میلی‌لیتر، تحویل تا دو هفته");
  await page.getByTestId("request-form-description").scrollIntoViewIfNeeded();
  await page.locator('[role="dialog"]').screenshot({ path: join(outDir, `${v.name}-create.png`) });

  await page.keyboard.press("Escape");
  await page.goto(`${base}/request/${reqId}`);
  await page.getByRole("button", { name: "ویرایش" }).click();
  await page.getByTestId("request-form-scroll").waitFor();
  await page.getByTestId("request-form-description").fill("ویرایش: مشخصات فنی برای کشف");
  await page.getByTestId("request-form-description").scrollIntoViewIfNeeded();
  await page.locator('[role="dialog"]').screenshot({ path: join(outDir, `${v.name}-edit.png`) });

  await ctx.close();
  console.log(`screenshot ${v.name} create+edit`);
}

await browser.close();
console.log(outDir);