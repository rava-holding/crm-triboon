#!/usr/bin/env node
/** اسکرین‌شات مودال آماده‌سازی پس از UX step1 — Mock API */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ME, REQUEST_DETAIL, REQUEST_ITEM, SCORING_PROFILE, CATALOG } from "./discovery-panel-fixtures.mjs";

const base = process.env.AUDIT_BASE ?? "http://127.0.0.1:5174";
const out = join(process.cwd(), "ux-audit-out", "discovery-prep-step1-after");
mkdirSync(out, { recursive: true });

const MAC_QUERIES = ["مک بوک", "خرید عمده مک بوک", "واردکننده مک بوک", "تأمین‌کننده سازمانی مک بوک", "MacBook B2B", "فروشگاه تخصصی مک بوک", "پخش عمده مک بوک"];

function json(body, status = 200) {
  return { status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) };
}

const plan = {
  mode: "builtin",
  analysisMode: "professional",
  vague: false,
  needsConfirm: true,
  reason: null,
  questions: [],
  queries: MAC_QUERIES,
  querySource: "rule",
  queryReason: null,
  queryUsage: { total: 7, google: 7, ai: 7, torob: 0, emalls: 0, reach: 0 },
  activeSources: { google: true, aiSearch: true, torob: false, emalls: false, web: true },
  estimate: { usdTypical: 0.12, usdMax: 0.22, usdMin: 0.06, basis: "price", items: [] },
  dailyCapRemainingUsd: 3.5,
  models: { query: "openai/gpt-5.6-luna", scoring: "openai/gpt-5.6-luna", profile: null },
  searchModels: ["openai/gpt-5.6-luna"],
  resultCount: 20,
  provider: "starimg",
};

const discovery = {
  mode: "builtin",
  searchQueries: [],
  effectiveQueries: [],
  defaultQueryModel: "openai/gpt-5.6-luna",
  job: null,
  candidates: [],
};

const req263 = {
  ...REQUEST_DETAIL,
  id: 263,
  code: "R-0263",
  title: "مک بوک",
  product: "مک بوک",
  productName: "مک بوک",
  searchQueries: [],
  products: [{ id: 1, name: "مک بوک" }],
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
      if (qs.includes("paged=1")) return route.fulfill(json({ items: [req263], total: 1, limit: 30, offset: 0 }));
      return route.fulfill(json([{ ...REQUEST_ITEM, id: 263, title: "مک بوک" }]));
    }
    if (path === "/requests/counts") return route.fulfill(json({ open: 1, unassigned: 0, mine: 1 }));
    if (path === "/requests/263") return route.fulfill(json(req263));
    if (path === "/discovery/263" && method === "GET") return route.fulfill(json(discovery));
    if (path === "/discovery/263/plan" && method === "POST") return route.fulfill(json(plan));
    if (path === "/discovery/263/suggest-queries" && method === "POST") {
      let body = {};
      try { body = JSON.parse(route.request().postData() ?? "{}"); } catch { /* noop */ }
      const mode = body.mode ?? "replace";
      const extra = "تأمین‌کننده مک‌بوک اپل برای شرکت‌ها";
      if (mode === "append_one") {
        return route.fulfill(json({
          queries: [...MAC_QUERIES, extra],
          specific: true,
          reason: null,
          source: "ai",
          model: "gpt-5.6-luna",
          added: [extra],
        }));
      }
      return route.fulfill(json({
        queries: [...MAC_QUERIES, extra],
        specific: true,
        reason: null,
        source: "ai",
        model: "gpt-5.6-luna",
        added: [extra],
      }));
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

const browser = await chromium.launch();
for (const [scheme, tag] of [["dark", "dark"], ["light", "light"]]) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: scheme });
  const page = await ctx.newPage();
  await installMocks(page);
  await page.goto(`${base}/discovery?request=263&prepare=1`);
  await page.getByText("حالت کشف و عبارت‌های جست‌وجو").waitFor({ timeout: 25000 });
  await page.waitForTimeout(1200);
  await page.locator("[role='dialog']").screenshot({ path: join(out, `prep-modal-${tag}-desktop.png`) });
  await ctx.close();
}
await browser.close();
console.log(`OK -> ${out}/`);