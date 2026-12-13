#!/usr/bin/env node
import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const base = process.env.BASE_URL ?? "http://127.0.0.1:5173";
const shotDir = join(process.cwd(), "e2e/release-gate");
mkdirSync(shotDir, { recursive: true });

function loadAdminPass() {
  try {
    for (const line of readFileSync(join(process.cwd(), ".env"), "utf8").split("\n")) {
      const m = line.match(/^ADMIN_PASSWORD=(.*)$/);
      if (m) return m[1].replace(/^["']|["']$/g, "");
    }
  } catch { /* */ }
  return "admin";
}

let requestId = Number(JSON.parse(readFileSync(join(shotDir, "seed-meta.json"), "utf8")).requestId);
const browser = await chromium.launch({ timeout: 30_000 });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
await ctx.request.post(`${base}/api/auth/login`, { data: { username: "admin", password: loadAdminPass() } });
const page = await ctx.newPage();
await page.goto(`${base}/discovery?request=${requestId}`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(1200);
await page.screenshot({ path: join(shotDir, "10-row-list-panel-closed.png"), fullPage: true });

const scoreBtn = page.getByRole("button", { name: "معیارهای امتیاز" });
if (await scoreBtn.isVisible().catch(() => false)) {
  await scoreBtn.click();
  await page.waitForSelector('aside[aria-label="معیارهای امتیازدهی زنده"]', { timeout: 15_000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(shotDir, "11-row-list-panel-open.png"), fullPage: true });
  await scoreBtn.click();
  await page.waitForTimeout(300);
}

const card = page.locator("article").first();
await card.click({ timeout: 10_000 });
await page.waitForTimeout(600);
await page.screenshot({ path: join(shotDir, "12-supplier-profile.png"), fullPage: true });

await ctx.close();
await browser.close();
console.log("screenshots ok", requestId);