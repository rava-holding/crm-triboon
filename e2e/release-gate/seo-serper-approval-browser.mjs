#!/usr/bin/env node
/** تأیید هزینه Serper — بدون توکن اجرا نشود (mock API). */
import { chromium } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
  return process.env.E2E_PASS ?? "admin";
}

let requestId = Number(process.env.REQUEST_ID);
if (!requestId) {
  try { requestId = Number(JSON.parse(readFileSync(join(shotDir, "seed-meta.json"), "utf8")).requestId); } catch { /* */ }
}

const PLAN_PAID = {
  parts: ["off_page"],
  sections: [
    { id: "off_page_signals", label: "سیگنال خارجی", completeness: "none", requiresPaidApproval: false, estimatedUsd: 0 },
    { id: "google_visibility", label: "رتبه و دیده‌شدن گوگل (Serper)", completeness: "none", requiresPaidApproval: true, estimatedUsd: 0.012 },
  ],
  runSections: [],
  skippedPaid: ["google_visibility"],
  preview: { canSubmit: false, blockReason: "بخش اعتباری بدون تأیید اجرا نمی‌شود", selectedTotals: { estimatedUsd: 0.012, freeOperations: 1, paidOperations: 1 } },
  activeRunId: null,
  analyzedAt: null,
  enabledTools: { off_page: [{ id: "backlinks", label: "بک‌لینک" }, { id: "google_visibility", label: "Serper" }] },
};

let postAttempts = 0;
const browser = await chromium.launch({ timeout: 30_000 });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
await ctx.request.post(`${base}/api/auth/login`, { data: { username: "admin", password: loadAdminPass() } });
const page = await ctx.newPage();

await page.route("**/api/discovery/*/candidates/*/seo-analysis/plan**", (route) =>
  route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(PLAN_PAID) }));
await page.route("**/api/discovery/*/candidates/*/seo-analysis", async (route) => {
  if (route.request().method() !== "POST") return route.continue();
  postAttempts++;
  await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "بخش اعتباری بدون تأیید عملیات پولی اجرا نمی‌شود" }) });
});

await page.goto(`${base}/discovery?request=${requestId}`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(1000);
await page.getByRole("button", { name: /تحلیل سئو/ }).first().click();
await page.waitForTimeout(400);
await page.screenshot({ path: join(shotDir, "09-seo-serper-blocked-plan.png"), fullPage: true });

const blockedMsg = await page.getByText(/بدون مجوز پولی|اعتباری/).first().isVisible().catch(() => false);
const startBtn = page.getByRole("button", { name: /شروع/ }).first();
const startDisabled = await startBtn.isDisabled().catch(() => true);
if (!startDisabled) await startBtn.click().catch(() => null);
await page.waitForTimeout(400);

await ctx.close();
await browser.close();

const out = { requestId, blockedMsg, startDisabled, postAttempts, serperWithoutApprovalBlocked: postAttempts === 0 || startDisabled };
writeFileSync(join(shotDir, "seo-serper-approval-results.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));