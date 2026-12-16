#!/usr/bin/env node
/**
 * تکمیل تحلیل سئو (هر سه بخش) برای همهٔ کاندیدهای کشف یک یا چند نیاز روی پروداکشن.
 * E2E_USER=omid E2E_PASS=... node scripts/prod-complete-request-seo.mjs 281 280
 */
import { chromium } from "playwright";

const base = process.env.E2E_BASE ?? "https://triboon.dailyrecipeboxx.com";
const user = process.env.E2E_USER ?? "omid";
const pass = process.env.E2E_PASS ?? process.env.ADMIN_PASSWORD;
const requestIds = process.argv.slice(2).map(Number).filter(Boolean);
if (!pass) {
  console.error("E2E_PASS یا ADMIN_PASSWORD لازم است.");
  process.exit(1);
}
if (!requestIds.length) {
  console.error("شناسهٔ نیاز لازم است: node scripts/prod-complete-request-seo.mjs 281 280");
  process.exit(1);
}

const parts = ["off_page", "on_page", "technical"];

async function main() {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ locale: "fa-IR" });
  const login = await ctx.request.post(`${base}/api/auth/login`, {
    headers: { "content-type": "application/json", origin: base },
    data: { username: user, password: pass },
  });
  if (!login.ok()) {
    console.error("ورود ناموفق", login.status());
    process.exit(1);
  }

  const report = [];
  for (const requestId of requestIds) {
    const disc = await ctx.request.get(`${base}/api/discovery/${requestId}`, { headers: { origin: base } });
    if (!disc.ok()) {
      report.push({ requestId, error: `discovery ${disc.status()}` });
      continue;
    }
    const data = await disc.json();
    const candidateIds = (data.candidates ?? []).map((c) => c.id).filter((id) => id > 0);
    if (!candidateIds.length) {
      report.push({ requestId, title: data.request?.title, candidates: 0 });
      continue;
    }
    const batch = await ctx.request.post(`${base}/api/discovery/${requestId}/seo-analysis/batch`, {
      headers: { "content-type": "application/json", origin: base },
      data: { candidateIds, parts, retryOffpageFailed: true, force: false },
    });
    const body = await batch.json().catch(() => ({}));
    report.push({
      requestId,
      title: data.request?.title,
      candidates: candidateIds.length,
      batchStatus: batch.status(),
      started: body.started,
      total: body.total,
      failures: (body.results ?? []).filter((r) => !r.ok).length,
    });
    // تکمیل تحقیق شرکت برای دامنه‌های بدون پروفایل یا ناقص
    for (const c of data.candidates ?? []) {
      const p = c.profile;
      const need =
        !p ||
        p.status === "failed" ||
        (p.status === "done" && (p.siteReviewed === false || (!p.summary && !p.activity)));
      if (!need || !c.domain) continue;
      await ctx.request.post(`${base}/api/discovery/profile`, {
        headers: { "content-type": "application/json", origin: base },
        data: { domain: c.domain, name: c.name?.slice(0, 200), requestId },
      });
    }
  }
  await browser.close();
  console.log(JSON.stringify(report, null, 2));
}

await main();