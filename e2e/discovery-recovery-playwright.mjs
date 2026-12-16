#!/usr/bin/env node
/** Playwright QA مأموریت discovery-recovery — Desktop/Mobile × Dark/Light */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const base = process.env.E2E_BASE ?? "http://127.0.0.1:8797";
const pass = process.env.E2E_PASS ?? process.env.ADMIN_PASSWORD;
if (!pass) throw new Error("ADMIN_PASSWORD لازم است");

const outDir = process.env.PW_OUT_DIR ?? join(process.cwd(), "qa-artifacts", "playwright");
mkdirSync(outDir, { recursive: true });

const variants = [
  { name: "desktop-dark", viewport: { width: 1440, height: 900 }, colorScheme: "dark" },
  { name: "desktop-light", viewport: { width: 1440, height: 900 }, colorScheme: "light" },
  { name: "mobile-dark", viewport: { width: 390, height: 844 }, colorScheme: "dark", isMobile: true },
  { name: "mobile-light", viewport: { width: 390, height: 844 }, colorScheme: "light", isMobile: true },
];

const browser = await chromium.launch({ headless: true });
const log = [];

for (const v of variants) {
  const ctx = await browser.newContext({ viewport: v.viewport, locale: "fa-IR", colorScheme: v.colorScheme, isMobile: v.isMobile });
  await ctx.request.post(`${base}/api/auth/login`, { data: { username: "admin", password: pass } });
  const page = await ctx.newPage();
  const shot = (id) => join(outDir, `${v.name}-${id}.png`);

  await page.goto(`${base}/request`, { waitUntil: "domcontentloaded" });
  await page.click("main button:has-text('ثبت نیاز جدید')");
  await page.getByTestId("request-form-title").fill(`نیاز QA ${v.name}`);
  await page.click("form button[type=submit]:has-text('ثبت نیاز')");
  await page.waitForURL(/\/request\/\d+$/);
  const requestId = page.url().match(/request\/(\d+)/)[1];
  log.push(`${v.name}: request ${requestId}`);
  await page.screenshot({ path: shot("01-request") });

  await page.goto(`${base}/discovery?request=${requestId}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(800);
  await page.screenshot({ path: shot("02-discovery") });

  const like = page.getByRole("button", { name: "مرتبط" }).first();
  if (await like.isVisible().catch(() => false)) {
    await like.click();
    await page.waitForTimeout(400);
  }
  await page.screenshot({ path: shot("03-vote") });

  const seoBtn = page.getByRole("button", { name: /تحلیل سئو|سئو/ }).first();
  if (await seoBtn.isVisible().catch(() => false)) {
    await seoBtn.click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: shot("04-seo-modal") });
  }

  await page.goto(`${base}/pipeline`);
  await page.waitForTimeout(600);
  await page.screenshot({ path: shot("05-pipeline") });

  await ctx.close();
}

await browser.close();
console.log(JSON.stringify({ ok: true, shots: outDir, log }, null, 2));