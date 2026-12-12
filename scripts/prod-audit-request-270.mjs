#!/usr/bin/env node
/** تکمیل ممیزی نیاز ۲۷۰ بعد از کشف تمام‌شده */
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

const requestId = 270;
const base = process.env.E2E_BASE ?? "https://triboon.dailyrecipeboxx.com";
const pass = process.env.E2E_PASS ?? "TempProdAudit12x";
const user = process.env.E2E_USER ?? "omid";
const outDir = join(process.cwd(), "ux-audit-out", "prod-professional-request-270");
mkdirSync(join(outDir, "shots"), { recursive: true });

const report = {
  requestId,
  jobId: 83,
  verdict: { excellent: [], incomplete: [], broken: [] },
  candidates: [],
  ui: { cardReviews: [], apiErrors: [], pages: [] },
};

async function api(ctx, path, init = {}) {
  const res = await ctx.request.fetch(`${base}/api${path}`, {
    method: init.method ?? "GET",
    headers: { origin: base, ...(init.body ? { "content-type": "application/json" } : {}) },
    data: init.body,
  });
  return { status: res.status(), body: await res.json().catch(() => null), ok: res.ok() };
}

function assess(c, enr) {
  const issues = [];
  const wins = [];
  const ds = c.discoveryScores;
  const fam = ds?.scoreFamilies;
  if (c.score != null) wins.push(`امتیاز ${c.score}`);
  else issues.push("امتیاز کلی خالی");
  const seoNull = fam?.seoHealth?.displayScore == null;
  const salesNull = fam?.salesOpportunity?.displayScore == null;
  if (seoNull) issues.push(`سئو: ${fam?.seoHealth?.label ?? ds?.seoHealthStatus ?? "?"}`);
  else wins.push(`سئو ${fam?.seoHealth?.displayScore}`);
  if (salesNull) issues.push(`فروش: ${fam?.salesOpportunity?.label ?? ds?.salesOpportunityStatus ?? "?"}`);
  else wins.push(`فروش ${fam?.salesOpportunity?.displayScore}`);
  if (ds?.breakdown?.coverageNotes?.length) wins.push(ds.breakdown.coverageNotes.join(" · "));
  const p = c.profile;
  if (!p) issues.push("بدون پروفایل شرکت");
  else if (p.status === "failed") issues.push(`پروفایل: ${p.error}`);
  else if (p.status === "done" && p.summary) wins.push("پروفایل OK");
  else issues.push(`پروفایل ${p.status}`);
  if (!c.seoFacts && !c.seoAnalysis) issues.push("بدون seoFacts/Analysis");
  for (const s of enr?.sections ?? []) {
    if (s.completeness === "failed") issues.push(`${s.id} failed`);
    if (s.completeness === "incomplete" || s.completeness === "not_checked") issues.push(`${s.id} ${s.completeness}`);
  }
  return { issues, wins };
}

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fa-IR" });
await ctx.request.post(`${base}/api/auth/login`, { headers: { "content-type": "application/json", origin: base }, data: { username: user, password: pass } });

const fin = await api(ctx, `/discovery/${requestId}`);
report.job = fin.body?.job;
report.features = fin.body?.features;
const candidates = fin.body?.candidates ?? [];
report.candidates = [];
for (const c of candidates) {
  const enr = await api(ctx, `/discovery/${requestId}/candidates/${c.id}/enrichment`);
  const { issues, wins } = assess(c, enr.body?.plan);
  report.candidates.push({
    id: c.id, domain: c.domain, name: c.name, score: c.score,
    seo: c.discoveryScores?.scoreFamilies?.seoHealth,
    sales: c.discoveryScores?.scoreFamilies?.salesOpportunity,
    coverageNotes: c.discoveryScores?.breakdown?.coverageNotes,
    profile: { status: c.profile?.status, error: c.profile?.error, hasPhones: !!c.profile?.phones?.length },
    seoPanelReview: c.seoPanelAiReview?.verdict ?? null,
    professionalBrief: !!c.professionalSalesBrief,
    smartSales: c.smartSalesRecommendation?.headline ?? null,
    enrichmentSections: enr.body?.plan?.sections?.map((s) => ({ id: s.id, completeness: s.completeness, note: s.note })),
    issues, wins,
  });
  if (issues.some((i) => i.includes("failed") || i === "بدون پروفایل شرکت")) report.verdict.broken.push(c.domain);
  else if (issues.length) report.verdict.incomplete.push(c.domain);
  else report.verdict.excellent.push(c.domain);
}

const page = await ctx.newPage();
page.on("response", (r) => {
  if (r.status() >= 400 && r.url().includes("/api/")) report.ui.apiErrors.push(`${r.status()} ${r.url().split("?")[0]}`);
});
await page.goto(`${base}/discovery?request=${requestId}`);
await page.waitForLoadState("networkidle");
await page.screenshot({ path: join(outDir, "shots/00-discovery-grid.png"), fullPage: true });
report.ui.pages.push({ path: `/discovery?request=${requestId}` });

const articles = page.locator("article");
const n = Math.min(await articles.count(), 10);
for (let i = 0; i < n; i++) {
  const art = articles.nth(i);
  const domain = candidates[i]?.domain ?? `idx${i}`;
  await art.scrollIntoViewIfNeeded();
  await art.click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(outDir, `shots/card-${i}-${domain.replace(/\./g, "_")}.png`) });
  const dialog = page.locator("[role=dialog]").last();
  let text = "";
  try { text = await dialog.innerText(); } catch { text = await art.innerText(); }
  for (const tab of ["خلاصه", "سئو", "فروش", "تماس", "شرکت", "تحلیل"]) {
    const b = page.getByRole("tab", { name: new RegExp(tab) }).or(page.getByRole("button", { name: new RegExp(tab) }));
    if (await b.count()) await b.first().click().catch(() => {});
    await page.waitForTimeout(350);
  }
  report.ui.cardReviews.push({
    domain,
    snippet: text.slice(0, 1500),
    flags: {
      temporary: /موقت|شواهد ناکافی/.test(text),
      failed: /ناموفق|خطا|failed/i.test(text),
      emptySeo: /سلامت سئو/.test(text) && /موقت|نامشخص/.test(text),
    },
  });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
}

await page.goto(`${base}/request/${requestId}`);
await page.waitForLoadState("networkidle");
await page.screenshot({ path: join(outDir, "shots/request-detail.png"), fullPage: true });

writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ candidateCount: candidates.length, excellent: report.verdict.excellent.length, incomplete: report.verdict.incomplete.length, broken: report.verdict.broken.length, outDir }, null, 2));
await browser.close();