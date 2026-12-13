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

const requestId = Number(JSON.parse(readFileSync(join(shotDir, "seed-meta.json"), "utf8")).requestId);
const browser = await chromium.launch({ timeout: 60_000 });

async function shots(label, viewport, dark) {
  const ctx = await browser.newContext({ viewport, colorScheme: dark ? "dark" : "light" });
  await ctx.request.post(`${base}/api/auth/login`, { data: { username: "admin", password: loadAdminPass() } });
  const page = await ctx.newPage();
  await page.goto(`${base}/discovery?request=${requestId}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(shotDir, `13-row-table-${label}-panel-closed.png`), fullPage: true });
  const scoreBtn = page.getByRole("button", { name: "معیارهای امتیاز" });
  if (await scoreBtn.isVisible().catch(() => false)) {
    await scoreBtn.click();
    await page.waitForSelector('aside[aria-label="معیارهای امتیازدهی زنده"]', { timeout: 15_000 }).catch(() => null);
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(shotDir, `14-row-table-${label}-panel-open.png`), fullPage: true });
  }
  await ctx.close();
}

await shots("desktop-light", { width: 1440, height: 900 }, false);
await shots("desktop-dark", { width: 1440, height: 900 }, true);
await shots("mobile-light", { width: 390, height: 844 }, false);
await browser.close();
console.log("row layout screenshots ok");