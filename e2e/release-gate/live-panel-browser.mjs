#!/usr/bin/env node
/** Release Gate — مرورگر روی API واقعی لوکال (بدون mock plan). */
import { chromium, devices } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const base = process.env.BASE_URL ?? "http://127.0.0.1:5173";
function loadAdminPass() {
  if (process.env.E2E_PASS || process.env.ADMIN_PASSWORD) return process.env.E2E_PASS ?? process.env.ADMIN_PASSWORD;
  try {
    for (const line of readFileSync(join(process.cwd(), ".env"), "utf8").split("\n")) {
      const m = line.match(/^ADMIN_PASSWORD=(.*)$/);
      if (m) return m[1].replace(/^["']|["']$/g, "");
    }
  } catch { /* optional */ }
  return "admin-pass-123";
}
const pass = loadAdminPass();
const shotDir = join(process.cwd(), "e2e/release-gate");
mkdirSync(shotDir, { recursive: true });

let requestId = Number(process.env.REQUEST_ID);
if (!requestId && process.env.REQUEST_META) {
  requestId = Number(JSON.parse(readFileSync(process.env.REQUEST_META, "utf8")).requestId);
}
if (!requestId) {
  try {
    const out = readFileSync(join(process.cwd(), "e2e/release-gate/seed-meta.json"), "utf8");
    requestId = Number(JSON.parse(out).requestId);
  } catch { /* optional */ }
}
if (!requestId) throw new Error("REQUEST_ID یا seed-meta.json لازم است");

async function authContext(browser, opts) {
  const ctx = await browser.newContext(opts);
  const res = await ctx.request.post(`${base}/api/auth/login`, { data: { username: "admin", password: pass } });
  if (!res.ok()) throw new Error(`login ${res.status()}`);
  return ctx;
}

async function runViewport(browser, label, opts) {
  const ctx = await authContext(browser, opts);
  const page = await ctx.newPage();
  await page.goto(`${base}/discovery?request=${requestId}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForTimeout(1500);
  const scoreBtn = page.getByRole("button", { name: "معیارهای امتیاز" });
  if (!(await scoreBtn.isVisible().catch(() => false))) {
    await ctx.close();
    return { error: "دکمه معیارهای امتیاز دیده نشد", label };
  }
  await scoreBtn.click();
  await page.waitForSelector('aside[aria-label="معیارهای امتیازدهی زنده"]', { timeout: 20_000 });
  const card = page.locator("article").filter({ hasText: "rg-v4-iranianpack.ir" }).first();
  const scoreBlock = card.locator('[class*="tabular-nums"]').first();
  const beforeScore = await scoreBlock.innerText().catch(() => "");
  const sliders = page.locator('aside[aria-label="معیارهای امتیازدهی زنده"] [role="slider"]');
  const count = await sliders.count();
  const firstCardBefore = await page.locator("article").first().innerText().catch(() => "");
  await sliders.first().focus();
  for (let step = 0; step < 24; step++) await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(200);
  for (let i = 1; i < count; i++) {
    await sliders.nth(i).focus();
    await page.keyboard.press("End");
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(300);
  const afterScore = await scoreBlock.innerText().catch(() => "");
  await page.screenshot({ path: join(shotDir, `03-live-panel-${label}.png`), fullPage: true });
  await page.getByRole("button", { name: "بستن پنل" }).click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(shotDir, `04-cards-${label}.png`), fullPage: true });
  const firstCardAfter = await page.locator("article").first().innerText().catch(() => "");
  await ctx.close();
  return {
    label,
    sliders: count,
    beforeScore: beforeScore.slice(0, 80),
    afterScore: afterScore.slice(0, 80),
    panelMoved: beforeScore !== afterScore,
    orderChanged: firstCardBefore.slice(0, 40) !== firstCardAfter.slice(0, 40),
  };
}

const browser = await chromium.launch({ timeout: 30_000 });
const only = process.env.ONLY_VIEWPORT?.trim();
const results = { requestId };
if (!only || only === "desktop") results.desktop = await runViewport(browser, "desktop", { viewport: { width: 1400, height: 900 } });
if (!only || only === "mobile") results.mobile = await runViewport(browser, "mobile", { ...devices["iPhone 13"] });
if (!only || only === "dark") results.dark = await runViewport(browser, "dark", { viewport: { width: 1400, height: 900 }, colorScheme: "dark" });
await browser.close();
writeFileSync(join(shotDir, "browser-results.json"), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));