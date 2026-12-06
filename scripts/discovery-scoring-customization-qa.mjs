#!/usr/bin/env node
/** اسکرین‌شات مودال سفارشی‌سازی امتیازدهی با Mock API */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ME, REQUEST_DETAIL, REQUEST_ITEM, SCORING_PROFILE, CATALOG, SCENARIOS } from "./discovery-panel-fixtures.mjs";

const base = process.env.AUDIT_BASE ?? "http://localhost:5175";
const outDir = join(process.cwd(), "ux-audit-out", "discovery-scoring-customization");
mkdirSync(outDir, { recursive: true });

function json(body, status = 200) {
  return { status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) };
}

function installMocks(page, discoveryPayload) {
  return page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api/, "");
    const qs = url.search;
    const method = route.request().method();
    if (path === "/auth/me") return route.fulfill(json(ME));
    if (path === "/auth/login" && method === "POST") return route.fulfill(json(ME));
    if (path === "/requests") {
      if (qs.includes("assignee=me")) return route.fulfill(json([]));
      return route.fulfill(json([REQUEST_ITEM]));
    }
    if (path === "/requests/counts") return route.fulfill(json({ open: 1, unassigned: 0, mine: 1 }));
    if (path === "/requests/252") return route.fulfill(json(REQUEST_DETAIL));
    if (path === "/discovery/252") return route.fulfill(json(discoveryPayload));
    if (path === "/scoring/profiles") return route.fulfill(json([SCORING_PROFILE]));
    if (path === "/scoring/catalog") return route.fulfill(json(CATALOG));
    if (path === "/scoring/ai-models") return route.fulfill(json([]));
    if (path === "/calls/queue") return route.fulfill(json({ due: [], later: [], fresh: [] }));
    if (path === "/scoring/preview" && method === "POST") return route.fulfill(json([]));
    if (path === "/avatars") return route.fulfill(json([]));
    if (path === "/dev/status") return route.fulfill(json({ enabled: false }));
    return route.fulfill(json({}, method === "GET" ? 404 : 204));
  });
}

async function main() {
  const payload = SCENARIOS.done();
  payload.job.extras = {
    discoveryRun: { goal: "sales_opportunity", goalLabel: "شناسایی بهترین فرصت فروش خدمات تریبون", rankBy: "sales_opportunity" },
  };
  payload.features = { seoInsightsPhase2: true, seoInsightsPhase3: true };
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await installMocks(page, payload);
  await page.goto(`${base}/discovery?request=252`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForSelector("text=کشف از وب", { timeout: 25_000 });
  await page.getByRole("button", { name: "امتیازدهی این جست‌وجو" }).click();
  await page.waitForSelector("text=سفارشی‌سازی امتیازدهی");
  await page.screenshot({ path: join(outDir, "modal-desktop-light.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: join(outDir, "modal-mobile-light.png"), fullPage: true });

  const darkDesk = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: "dark" });
  const dd = await darkDesk.newPage();
  await installMocks(dd, payload);
  await dd.goto(`${base}/discovery?request=252`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await dd.waitForSelector("text=کشف از وب", { timeout: 25_000 });
  await dd.getByRole("button", { name: "حالت تیره" }).first().click().catch(() => undefined);
  await dd.getByRole("button", { name: "امتیازدهی این جست‌وجو" }).click();
  await dd.waitForSelector("text=سفارشی‌سازی امتیازدهی");
  await dd.screenshot({ path: join(outDir, "modal-desktop-dark.png"), fullPage: true });
  await darkDesk.close();

  const darkMob = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "dark", isMobile: true });
  const dm = await darkMob.newPage();
  await installMocks(dm, payload);
  await dm.goto(`${base}/discovery?request=252`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await dm.waitForSelector("text=کشف از وب", { timeout: 25_000 });
  await dm.getByRole("button", { name: "حالت تیره" }).first().click().catch(() => undefined);
  await dm.getByRole("button", { name: "امتیازدهی این جست‌وجو" }).click();
  await dm.waitForSelector("text=سفارشی‌سازی امتیازدهی");
  await dm.screenshot({ path: join(outDir, "modal-mobile-dark.png"), fullPage: true });
  await darkMob.close();

  await browser.close();
  console.log("Saved screenshots to", outDir);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});