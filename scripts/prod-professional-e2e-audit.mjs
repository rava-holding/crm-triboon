#!/usr/bin/env node
/**
 * تست E2E حرفه‌ای روی production: ثبت نیاز → کشف ۱۰ نتیجه → ممیزی API + UI هر کاندید.
 * E2E_BASE, E2E_USER, E2E_PASS الزامی.
 */
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const base = process.env.E2E_BASE ?? "https://triboon.dailyrecipeboxx.com";
const user = process.env.E2E_USER ?? "omid";
const pass = process.env.E2E_PASS;
if (!pass) {
  console.error("E2E_PASS لازم است");
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const outDir = join(process.cwd(), "ux-audit-out", `prod-professional-${stamp}`);
mkdirSync(join(outDir, "shots"), { recursive: true });

const report = {
  base,
  startedAt: new Date().toISOString(),
  requestId: null,
  jobId: null,
  job: null,
  apiProblems: [],
  candidates: [],
  ui: { pages: [], cardReviews: [], apiErrors: [], notes: [] },
  verdict: { excellent: [], incomplete: [], broken: [] },
};

async function api(ctx, path, init = {}) {
  const res = await ctx.request.fetch(`${base}/api${path}`, {
    method: init.method ?? "GET",
    headers: {
      origin: base,
      ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
    },
    data: init.body,
  });
  const text = await res.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (res.status() >= 400) report.apiProblems.push({ path, status: res.status(), body });
  return { status: res.status(), body, ok: res.ok() };
}

function assessCandidate(c, enrichPlan) {
  const ds = c.discoveryScores;
  const fam = ds?.scoreFamilies;
  const issues = [];
  const wins = [];
  if (c.score == null) issues.push("امتیاز کلی خالی");
  else wins.push(`امتیاز کلی ${c.score}`);
  if (ds) {
    const seo = fam?.seoHealth?.status ?? ds.seoHealthStatus;
    const sales = fam?.salesOpportunity?.status ?? ds.salesOpportunityStatus;
    if (seo === "unknown" || fam?.seoHealth?.displayScore == null) issues.push("سلامت سئو: موقت/ناکافی");
    else wins.push(`سئو ${fam?.seoHealth?.displayScore ?? ds.seoHealthScore}`);
    if (sales === "unknown" || fam?.salesOpportunity?.displayScore == null) issues.push("فرصت فروش: موقت/ناکافی");
    else wins.push(`فروش ${fam?.salesOpportunity?.displayScore ?? ds.salesOpportunityScore}`);
    if ((ds.breakdown?.coverageNotes?.length ?? 0) > 0) wins.push(`یادداشت پوشش: ${ds.breakdown.coverageNotes.join(" | ")}`);
  } else issues.push("discoveryScores نیست");
  const p = c.profile;
  if (!p) issues.push("پروفایل شرکت نیست");
  else if (p.status === "failed") issues.push(`پروفایل failed: ${p.error ?? "?"}`);
  else if (p.status === "done" && p.summary) wins.push("پروفایل شرکت کامل");
  else if (p.status === "pending") issues.push("پروفایل در حال انتظار");
  if (!c.seoAnalysis && !c.seoFacts) issues.push("شواهد سئو خالی");
  else wins.push("شواهد سئو موجود");
  if (enrichPlan) {
    const bad = enrichPlan.sections?.filter((s) => s.completeness === "failed" || s.completeness === "not_checked");
    if (bad?.length) issues.push(`بخش‌های ناقص enrichment: ${bad.map((s) => s.id).join(",")}`);
    const done = enrichPlan.sections?.filter((s) => s.completeness === "complete");
    if (done?.length) wins.push(`${done.length} بخش enrichment کامل`);
  }
  return { issues, wins };
}

const browser = await chromium.launch({
  headless: true,
  ...(process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME } : {}),
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fa-IR" });

const loginRes = await ctx.request.post(`${base}/api/auth/login`, {
  headers: { "content-type": "application/json", origin: base },
  data: { username: user, password: pass },
});
if (!loginRes.ok()) throw new Error(`ورود نشد ${loginRes.status()}`);

const profiles = await api(ctx, "/scoring/profiles");
const profileId = profiles.body?.find?.((p) => p.isDefault)?.id ?? profiles.body?.[0]?.id ?? null;

const title = `QA حرفه‌ای شکلات هدیه — ${stamp}`;
const reqRes = await api(ctx, "/requests", {
  method: "POST",
  body: {
    title,
    kind: "goods",
    purpose: "unknown",
    allowDuplicate: true,
    description:
      "تهاتر تبلیغاتی: نیاز به تأمین‌کنندهٔ ایرانی شکلات، قهوه و هدیه سازمانی با فروش آنلاین، نماد اعتماد و تماس عمومی.",
    productNames: ["شکلات"],
    searchQueries: [
      "فروشگاه شکلات آنلاین ایران",
      "خرید شکلات هدیه سازمانی",
      "فروشگاه قهوه و شکلات تهران",
    ],
  },
});
if (!reqRes.ok) throw new Error(`ثبت نیاز نشد: ${JSON.stringify(reqRes.body)}`);
report.requestId = reqRes.body.id;

await api(ctx, `/discovery/${report.requestId}/suggest-queries`, { method: "POST", body: { mode: "replace" } });
const overrides = { maxResults: 10, discoveryRun: { analysisMode: "professional", goal: "balanced" } };
const planRes = await api(ctx, `/discovery/${report.requestId}/plan`, {
  method: "POST",
  body: { profileId, overrides },
});
if (!planRes.ok) throw new Error(`plan نشد: ${JSON.stringify(planRes.body)}`);
const acceptedUsd = Math.max(planRes.body?.estimate?.usdTypical ?? 0, planRes.body?.estimate?.usdMax ?? 0) * 1.2 + 0.05;

const startRes = await api(ctx, "/discovery/start", {
  method: "POST",
  body: { requestId: report.requestId, profileId, overrides, force: planRes.body?.vague === true, acceptedUsd },
});
if (!startRes.ok) throw new Error(`شروع کشف نشد: ${JSON.stringify(startRes.body)}`);
report.jobId = startRes.body.jobId;

console.log(`کشف شروع شد — نیاز ${report.requestId}، job ${report.jobId}`);

const deadline = Date.now() + Number(process.env.E2E_DISCOVERY_MAX_MS ?? 28 * 60_000);
let lastLog = "";
while (Date.now() < deadline) {
  const d = await api(ctx, `/discovery/${report.requestId}`);
  const st = d.body?.job?.status;
  const log = (d.body?.job?.log ?? []).slice(-1)[0] ?? "";
  if (log !== lastLog) {
    console.log(`[${st}] ${log}`);
    lastLog = log;
  }
  if (st === "done" || st === "failed" || st === "cancelled") {
    report.job = d.body?.job ?? null;
    break;
  }
  await new Promise((r) => setTimeout(r, 12_000));
}

const final = await api(ctx, `/discovery/${report.requestId}`);
const candidates = final.body?.candidates ?? [];
report.job = final.body?.job ?? report.job;

for (const c of candidates) {
  const enr = await api(ctx, `/discovery/${report.requestId}/candidates/${c.id}/enrichment`);
  const { issues, wins } = assessCandidate(c, enr.body?.plan);
  const entry = {
    id: c.id,
    name: c.name,
    domain: c.domain,
    score: c.score,
    seoScore: c.discoveryScores?.scoreFamilies?.seoHealth?.displayScore ?? c.discoveryScores?.seoHealthScore,
    salesScore: c.discoveryScores?.scoreFamilies?.salesOpportunity?.displayScore ?? c.discoveryScores?.salesOpportunityScore,
    profileStatus: c.profile?.status,
    profileError: c.profile?.error,
    coverageNotes: c.discoveryScores?.breakdown?.coverageNotes ?? [],
    enrichment: enr.body?.plan?.sections?.map((s) => ({ id: s.id, completeness: s.completeness, note: s.note })),
    issues,
    wins,
  };
  report.candidates.push(entry);
  if (issues.some((i) => i.includes("failed") || i.includes("نیست"))) report.verdict.broken.push(`${c.domain}: ${issues.join("؛ ")}`);
  else if (issues.length > 0) report.verdict.incomplete.push(`${c.domain}: ${issues.join("؛ ")}`);
  else report.verdict.excellent.push(c.domain);
}

// ——— UI (همان کوکی نشست API) ———
const page = await ctx.newPage();
page.on("response", (r) => {
  if (r.status() >= 400 && r.url().includes("/api/") && !r.url().includes("/auth/me")) {
    report.ui.apiErrors.push(`${r.status()} ${r.url()}`);
  }
});

const routes = [
  [`/request/${report.requestId}`, "request-detail"],
  [`/discovery?request=${report.requestId}`, "discovery-results"],
];
for (const [path, name] of routes) {
  await page.goto(`${base}${path}`);
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: join(outDir, "shots", `${name}.png`), fullPage: true });
  report.ui.pages.push({ path, name, title: await page.title() });
}

await page.goto(`${base}/discovery?request=${report.requestId}`);
await page.waitForLoadState("networkidle");

const cards = page.locator("article").filter({ has: page.locator("a, [class*='domain'], text=/\\.ir|\\.com/") });
const cardCount = await cards.count();
const toOpen = Math.min(cardCount, candidates.length, 10);

for (let i = 0; i < toOpen; i++) {
  const card = cards.nth(i);
  const label = (await card.innerText()).slice(0, 80).replace(/\s+/g, " ");
  try {
    await card.scrollIntoViewIfNeeded();
    await card.click({ timeout: 8000 });
    await page.waitForTimeout(800);
    const drawer = page.locator("[role=dialog], aside[class*='drawer'], div.fixed.inset-0").last();
    await drawer.waitFor({ state: "visible", timeout: 12_000 }).catch(() => undefined);
    const tabs = ["سئو", "فروش", "تماس", "شرکت"];
    const tabTexts = [];
    for (const t of tabs) {
      const tab = page.getByRole("tab", { name: new RegExp(t) }).or(page.getByRole("button", { name: new RegExp(t) }));
      if (await tab.count()) {
        await tab.first().click().catch(() => undefined);
        await page.waitForTimeout(400);
      }
    }
    const bodySnippet = (await drawer.innerText().catch(() => "")).slice(0, 2500);
    tabTexts.push(bodySnippet);
    await page.screenshot({ path: join(outDir, "shots", `card-${i}-${candidates[i]?.domain ?? i}.png`), fullPage: false });
    report.ui.cardReviews.push({
      index: i,
      domain: candidates[i]?.domain,
      cardLabel: label,
      drawerTextSample: bodySnippet.slice(0, 1200),
      hasErrorToast: bodySnippet.includes("خطا") || bodySnippet.includes("ناموفق"),
      hasTemporary: /موقت|شواهد ناکافی|نامشخص/.test(bodySnippet),
    });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  } catch (e) {
    report.ui.cardReviews.push({ index: i, domain: candidates[i]?.domain, error: String(e) });
  }
}

// صفحهٔ کشف در حین job (اگر هنوز running بود)
if (report.job?.progress) {
  report.ui.notes.push(`پیشرفت نهایی: ${JSON.stringify(report.job.progress)}`);
}

report.finishedAt = new Date().toISOString();
report.candidateCount = candidates.length;
writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 2), "utf8");
console.log(`گزارش: ${join(outDir, "report.json")}`);
console.log(`عالی: ${report.verdict.excellent.length} | ناقص: ${report.verdict.incomplete.length} | خراب: ${report.verdict.broken.length}`);

await browser.close();
process.exit(report.job?.status === "done" && candidates.length > 0 ? 0 : 1);