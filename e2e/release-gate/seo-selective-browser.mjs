#!/usr/bin/env node
/** تحلیل انتخابی سئو — UI با mock مسیر API (بدون هزینه). */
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

const browser = await chromium.launch({ timeout: 30_000 });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const login = await ctx.request.post(`${base}/api/auth/login`, { data: { username: "admin", password: loadAdminPass() } });
if (!login.ok()) throw new Error(`login ${login.status()}`);
const page = await ctx.newPage();

await page.route("**/api/discovery/*/candidates/*/seo-analysis/plan**", async (route) => {
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      parts: ["on_page", "off_page"],
      sections: [
        { id: "on_page_seo", label: "سئوی داخلی", completeness: "ok", requiresPaidApproval: false, estimatedUsd: 0 },
        { id: "off_page_signals", label: "سیگنال خارجی", completeness: "ok", requiresPaidApproval: false, estimatedUsd: 0 },
      ],
      runSections: ["on_page_seo", "off_page_signals"],
      skippedPaid: [],
      preview: { canSubmit: true, blockReason: null, selectedTotals: { estimatedUsd: 0, freeOperations: 2, paidOperations: 0 } },
      activeRunId: null,
      analyzedAt: null,
      enabledTools: { on_page: [{ id: "title", label: "عنوان" }], off_page: [{ id: "backlinks", label: "بک‌لینک" }] },
    }),
  });
});

await page.route("**/api/discovery/*/candidates/*/seo-analysis", async (route) => {
  if (route.request().method() !== "POST") return route.continue();
  await route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ jobId: 99001, sections: ["on_page_seo", "off_page_signals"], skippedPaid: [] }) });
});

await page.route("**/api/discovery/*/candidates/*/enrichment/runs/99001**", async (route) => {
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      status: "done",
      checkpoint: {
        sectionResults: {
          on_page_seo: { status: "done" },
          off_page_signals: { status: "done" },
        },
      },
    }),
  });
});

await page.goto(`${base}/discovery?request=${requestId}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
await page.waitForTimeout(1000);

const seoBtn = page.getByRole("button", { name: /تحلیل سئو/ }).first();
await seoBtn.scrollIntoViewIfNeeded();
await seoBtn.click({ timeout: 15_000 });
await page.waitForTimeout(500);
await page.screenshot({ path: join(shotDir, "07-seo-modal-plan.png"), fullPage: true });

const startBtn = page.getByRole("button", { name: /شروع تحلیل|اجرا/ }).first();
if (await startBtn.isVisible().catch(() => false)) {
  await startBtn.click();
  await page.waitForTimeout(800);
}
await page.screenshot({ path: join(shotDir, "08-seo-modal-done.png"), fullPage: true });

const paidBlock = await page.getByText(/تأیید هزینه|پولی/).isVisible().catch(() => false);
await ctx.close();
await browser.close();

const out = { requestId, planMocked: true, runMocked: true, paidPromptVisible: paidBlock };
writeFileSync(join(shotDir, "seo-ui-results.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));