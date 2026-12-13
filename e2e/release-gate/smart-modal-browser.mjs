#!/usr/bin/env node
/** Release Gate — مودال کشف هوشمند تا تأیید plan (API واقعی لوکال). */
import { chromium } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const base = process.env.BASE_URL ?? "http://127.0.0.1:5173";
const shotDir = join(process.cwd(), "e2e/release-gate");
mkdirSync(shotDir, { recursive: true });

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

let requestId = Number(process.env.REQUEST_ID);
if (!requestId) {
  try { requestId = Number(JSON.parse(readFileSync(join(shotDir, "seed-meta.json"), "utf8")).requestId); } catch { /* */ }
}
if (!requestId) throw new Error("REQUEST_ID یا seed-meta.json لازم است");

const browser = await chromium.launch({ timeout: 30_000 });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const login = await ctx.request.post(`${base}/api/auth/login`, { data: { username: "admin", password: loadAdminPass() } });
if (!login.ok()) throw new Error(`login ${login.status()}`);
const page = await ctx.newPage();
await page.goto(`${base}/discovery?request=${requestId}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
await page.waitForTimeout(1200);

const start = page.getByRole("button", { name: /شروع کشف|کشف دوباره/ }).first();
await start.scrollIntoViewIfNeeded();
const planWait = page.waitForResponse((r) => r.url().includes("/plan") && r.request().method() === "POST", { timeout: 45_000 });
await start.click({ timeout: 15_000 });
const planRes = await planWait.catch(() => null);
await page.getByRole("dialog", { name: /آماده‌سازی کشف هوشمند/ }).waitFor({ timeout: 25_000 }).catch(() => null);
await page.waitForTimeout(800);
await page.screenshot({ path: join(shotDir, "05-smart-modal-open.png"), fullPage: true });

const invalid = page.getByText("ورودی نامعتبر است");
const invalidVisible = await invalid.isVisible().catch(() => false);
const planStatus = planRes?.status() ?? null;
const planJson = planRes ? await planRes.json().catch(() => null) : null;

await page.screenshot({ path: join(shotDir, "06-smart-modal-plan.png"), fullPage: true });
await ctx.close();
await browser.close();

const out = { requestId, invalidVisible, planStatus, analysisMode: planJson?.analysisMode ?? null, hasEstimate: Boolean(planJson?.estimate) };
writeFileSync(join(shotDir, "smart-modal-results.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));