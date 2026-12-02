#!/usr/bin/env node
/**
 * E2E سبک: حذف/بازگردانی نتایج کشف (نیاز seed یا موجود)
 * PRE_TEST_URL و COOKIE از env یا login
 */
import { chromium } from "playwright";

const base = process.env.PRE_TEST_URL ?? "http://localhost:5173";
const api = process.env.PRE_TEST_API ?? "http://localhost:3000";

async function login(page) {
  await page.goto(`${base}/login`);
  await page.fill('input[name="username"]', process.env.TEST_USER ?? "admin");
  await page.fill('input[name="password"]', process.env.TEST_PASS ?? "admin-pass-123");
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/(dashboard|requests|discovery)/);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await login(page);
  const reqs = await page.evaluate(async (u) => {
    const r = await fetch(`${u}/api/requests?status=active&limit=5`, { credentials: "include" });
    return r.json();
  }, api.replace(/\/api$/, "") === api ? api : api);
  const requestId = reqs[0]?.id;
  if (!requestId) throw new Error("نیاز فعالی برای تست نیست");
  await page.goto(`${base}/discovery?request=${requestId}`);
  await page.waitForSelector("article", { timeout: 15000 });
  const menu = page.locator('button[aria-label^="اقدامات"]').first();
  await menu.click();
  await page.getByRole("menuitem", { name: /حذف از نتایج کشف/ }).click();
  await page.getByRole("button", { name: /حذف از نتایج/ }).click();
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: /حذف‌شده‌ها/ }).click();
  await page.waitForSelector("article", { timeout: 10000 });
  const shot = process.env.SCREENSHOT_OUT ?? "ux-audit-out/shots/discovery-hide-e2e.png";
  await page.screenshot({ path: shot, fullPage: true });
  console.log(JSON.stringify({ ok: true, requestId, screenshot: shot }));
  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });