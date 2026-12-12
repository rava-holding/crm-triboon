#!/usr/bin/env node
/** اسکرین‌شات مودال تأیید هزینه v2 — Mock API (بدون start). */
import { chromium } from "playwright";
import { mkdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { ME, REQUEST_DETAIL, REQUEST_ITEM, SCORING_PROFILE, CATALOG, LONG_QUERIES } from "./discovery-panel-fixtures.mjs";

const base = process.env.AUDIT_BASE ?? "http://127.0.0.1:5178";
const out = join(process.cwd(), "ux-audit-out", "discovery-cost-modal-v2-after");
mkdirSync(out, { recursive: true });

function json(body, status = 200) {
  return { status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) };
}

const plan = {
  mode: "builtin",
  analysisMode: "professional",
  analysisExecution: { multiPageOnPage: true, multiPageMax: 8 },
  vague: false,
  needsConfirm: true,
  reason: null,
  questions: [],
  queries: LONG_QUERIES.slice(0, 15),
  querySource: "rule",
  queryReason: null,
  queryUsage: { total: 23, google: 15, ai: 8, torob: 0, emalls: 0, reach: 0 },
  activeSources: { google: true, aiSearch: true, torob: false, emalls: false, web: false },
  estimate: {
    usdTypical: 0.0476,
    usdMax: 0.0762,
    usdMin: 0.03,
    basis: "price",
    items: [
      { step: "ai:query", label: "ساخت عبارت‌ها", model: "openai/gpt-6-luna", calls: 2, usd: 0.004, basis: "price" },
      { step: "search:serper", label: "جست‌وجوی Serper", model: "serper", calls: 15, usd: 0.015, basis: "price" },
      { step: "ai_search:openai/gpt-6-luna", label: "جست‌وجوی وب AI", model: "openai/gpt-6-luna", calls: 8, usd: 0.018, basis: "price" },
      { step: "seo:onpage", label: "تحلیل SEO On-page", model: "openai/gpt-6-luna", calls: 10, usd: 0.008, basis: "price" },
    ],
    provider: {
      name: "ai.starimg",
      balance: 4_100_794,
      balancePeak: 6_470_340,
      balancePct: 63,
      unitsEstimate: 36_244,
      priced: true,
    },
  },
  searchCredits: { estimate: 30, discovery: 15, offpage: 5, visibility: 0, brand: 0, retry: 15, remaining: 1379, provider: "serper" },
  dailyCapRemainingUsd: 4.086,
  models: { query: "openai/gpt-6-luna", scoring: "openai/gpt-6-luna", profile: null },
  searchModels: ["openai/gpt-6-luna"],
  webResults: 8,
  resultCount: 10,
  provider: "ai.starimg",
};

async function installMocks(page) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api/, "");
    const method = route.request().method();
    const qs = url.search;
    if (path === "/auth/me") return route.fulfill(json({ ...ME, role: "admin" }));
    if (path === "/auth/login" && method === "POST") return route.fulfill(json(ME));
    if (path === "/requests") {
      if (qs.includes("assignee=me")) return route.fulfill(json([]));
      if (qs.includes("paged=1")) return route.fulfill(json({ items: [REQUEST_ITEM], total: 1, limit: 30, offset: 0 }));
      return route.fulfill(json([REQUEST_ITEM]));
    }
    if (path === "/requests/counts") return route.fulfill(json({ open: 1, unassigned: 0, mine: 1 }));
    if (path === "/requests/252") return route.fulfill(json(REQUEST_DETAIL));
    if (path === "/discovery/252" && method === "GET") {
      return route.fulfill(json({ mode: "builtin", searchQueries: plan.queries, job: null, candidates: [] }));
    }
    if (path === "/discovery/252/plan" && method === "POST") return route.fulfill(json(plan));
    if (path === "/discovery/252/queries" && method === "PUT") return route.fulfill(json({ searchQueries: plan.queries }));
    if (path === "/discovery/252/suggest-queries" && method === "POST") {
      return route.fulfill(json({ queries: plan.queries, specific: true, reason: "mock", source: "rule" }));
    }
    if (path === "/discovery/landing") return route.fulfill(json({ hasAny: true, autoRequestId: null }));
    if (path === "/scoring/profiles") return route.fulfill(json([SCORING_PROFILE]));
    if (path === "/scoring/catalog") return route.fulfill(json(CATALOG));
    if (path === "/scoring/ai-models") return route.fulfill(json([]));
    if (path === "/scoring/preview" && method === "POST") return route.fulfill(json([]));
    if (path === "/calls/queue") return route.fulfill(json({ due: [], later: [], fresh: [] }));
    if (path === "/avatars") return route.fulfill(json([]));
    if (path === "/dev/status") return route.fulfill(json({ enabled: false }));
    return route.fulfill(json({}, method === "GET" ? 404 : 204));
  });
}

async function openCostStep(page) {
  await page.goto(`${base}/discovery?request=252`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /شروع کشف/ }).click();
  await page.getByText("حالت کشف و عبارت").waitFor({ timeout: 25_000 });
  const dlg = page.getByRole("dialog", { name: "آماده‌سازی کشف هوشمند" });
  await dlg.getByRole("button", { name: /ادامه به تأیید هزینه/ }).click();
  await dlg.getByText("تأیید هزینه و شروع کشف").waitFor({ timeout: 25_000 });
  return dlg;
}

const browser = await chromium.launch();

{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: "dark" });
  const page = await ctx.newPage();
  await installMocks(page);
  const dlg = await openCostStep(page);
  await page.waitForTimeout(400);
  await dlg.screenshot({ path: join(out, "cost-v2-mobile-polish-desktop.png") });
  await ctx.close();
}

{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "dark" });
  const page = await ctx.newPage();
  await installMocks(page);
  const dlg = await openCostStep(page);
  await page.waitForTimeout(400);
  await dlg.screenshot({ path: join(out, "cost-v2-mobile-polish-390.png") });
  await ctx.close();
}

const before1 = "/Users/mohammad/.cursor/projects/Users-mohammad-Downloads-mohammad/assets/Screenshot_2026-12-09_at_19.31.57-086e25b7-b925-4b7c-8798-383756543861.png";
const before2 = "/Users/mohammad/.cursor/projects/Users-mohammad-Downloads-mohammad/assets/Screenshot_2026-12-09_at_19.32.02-5b963aaf-605d-40fb-bdbe-1121cff0ed95.png";
copyFileSync(before1, join(out, "before-production-desktop-top.png"));
copyFileSync(before2, join(out, "before-production-desktop-scroll.png"));

await browser.close();
console.log("Cost modal v2 QA shots:", out);