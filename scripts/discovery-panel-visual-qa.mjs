#!/usr/bin/env node
/** رندر واقعی پنل کشف با Mock API و اسکرین‌شات Playwright */
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  ME,
  REQUEST_DETAIL,
  REQUEST_ITEM,
  SCENARIOS,
  SCORING_PROFILE,
  CATALOG,
} from "./discovery-panel-fixtures.mjs";

const base = process.env.AUDIT_BASE ?? "http://localhost:5175";
const outDir = process.env.AUDIT_OUT ?? join(process.cwd(), "ux-audit-out", "shots", "discovery-panel-real");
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
    if (path === "/avatars") return route.fulfill(json([{ id: ME.id, name: ME.name, at: 1, photo: false, pick: 1 }]));
    if (path === "/dev/status") return route.fulfill(json({ enabled: false }));
    return route.fulfill(json({}, method === "GET" ? 404 : 204));
  });
}

async function themeDark(page, on) {
  const btn = page.getByRole("button", { name: on ? "حالت تیره" : "حالت روشن" });
  if (await btn.count()) await btn.first().click();
}

async function panelLocator(page) {
  return page.locator("section.glass").filter({ hasText: "کشف از وب" }).first();
}

async function capture(page, name, opts = {}) {
  const panel = await panelLocator(page);
  await panel.scrollIntoViewIfNeeded();
  if (opts.wait) await page.waitForTimeout(opts.wait);
  const box = await panel.boundingBox();
  const path = join(outDir, `${name}.png`);
  if (opts.fullPage) await page.screenshot({ path, fullPage: true });
  else await panel.screenshot({ path });
  return { path, height: box?.height ?? 0, name };
}

const browser = await chromium.launch();
const heights = [];

async function openDiscovery(page, query, payload) {
  await installMocks(page, payload);
  await page.goto(`${base}/discovery?${query}`);
  await page.waitForSelector("text=کشف از وب", { timeout: 20_000 });
}

// ---- idle (بدون کشف) ----
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
  const page = await ctx.newPage();
  await openDiscovery(page, "request=252", SCENARIOS.idle());
  heights.push(await capture(page, "01-idle-light-desktop"));
  await page.getByText(/عبارت دیگر/).click();
  heights.push(await capture(page, "02-idle-phrases-expanded"));
  await ctx.close();
}

// ---- done موفق ----
for (const [scheme, tag] of [["light", "light"], ["dark", "dark"]]) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
  const page = await ctx.newPage();
  await openDiscovery(page, "request=252", SCENARIOS.done());
  if (scheme === "dark") await themeDark(page, true);
  heights.push(await capture(page, `03-done-${tag}-desktop`));
  await page.getByRole("button", { name: /جزئیات عملیات و هزینه/ }).click();
  heights.push(await capture(page, `04-done-${tag}-details-open`));
  await ctx.close();
}

// ---- تبلت / موبایل done ----
{
  const ctx = await browser.newContext({ viewport: { width: 768, height: 1024 }, colorScheme: "light", isMobile: false });
  const page = await ctx.newPage();
  await openDiscovery(page, "request=252", SCENARIOS.done());
  heights.push(await capture(page, "05-done-tablet"));
  await ctx.close();
}
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "light", isMobile: true });
  const page = await ctx.newPage();
  await openDiscovery(page, "request=252", SCENARIOS.done());
  heights.push(await capture(page, "06-done-mobile"));
  await ctx.close();
}

// ---- در حال اجرا: mock running ----
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
  const page = await ctx.newPage();
  await openDiscovery(page, "request=252", SCENARIOS.running());
  await themeDark(page, true);
  heights.push(await capture(page, "07-running-dark-desktop", { fullPage: true }));
  await ctx.close();
}

// ---- demo radar (client demo) ----
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
  const page = await ctx.newPage();
  await openDiscovery(page, "request=252&demo=1", SCENARIOS.idle());
  heights.push(await capture(page, "08-demo-running-radar", { wait: 2000 }));
  await ctx.close();
}

// ---- ناقص / ناموفق / لغوشده ----
for (const [key, file] of [["partial", "09-partial"], ["failed", "10-failed"], ["cancelled", "11-cancelled"]]) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
  const page = await ctx.newPage();
  await openDiscovery(page, "request=252", SCENARIOS[key]());
  heights.push(await capture(page, file));
  const stagesBtn = page.getByRole("button", { name: /مشاهدهٔ مراحل/ });
  if (await stagesBtn.count()) {
    await stagesBtn.click();
    heights.push(await capture(page, `${file}-stages-open`, { wait: 400 }));
  }
  await ctx.close();
}

await browser.close();
writeFileSync(join(outDir, "heights.json"), JSON.stringify(heights, null, 2));
console.log(`OK → ${outDir}`);
console.log(`Heights: done desktop ${heights.find((h) => h.name === "03-done-light-desktop")?.height}px, demo running full page captured`);