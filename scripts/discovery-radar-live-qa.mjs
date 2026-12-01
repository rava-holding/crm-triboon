#!/usr/bin/env node
/** Mock Playwright: شمارندهٔ رادار و تیکر با fixture دور تکمیلی (fresh=0). */
import { chromium } from "playwright";
import { ME, REQUEST_DETAIL, REQUEST_ITEM, SCENARIOS, SCORING_PROFILE, CATALOG, supplementSaveProgress } from "./discovery-panel-fixtures.mjs";

const base = process.env.AUDIT_BASE ?? "http://localhost:5175";
const expected = supplementSaveProgress().counts.found;
const fa = (n) => String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);

function json(body, status = 200) {
  return { status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) };
}

async function installMocks(page, discoveryPayload) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api/, "");
    const qs = url.search;
    const method = route.request().method();
    if (path === "/auth/me") return route.fulfill(json(ME));
    if (path === "/auth/login" && method === "POST") return route.fulfill(json(ME));
    if (path === "/requests") return route.fulfill(json(qs.includes("assignee=me") ? [] : [REQUEST_ITEM]));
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

const payload = SCENARIOS.supplementRound();
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await installMocks(page, payload);
await page.goto(`${base}/discovery?request=252`);
await page.waitForSelector("text=کشف در حال انجام است", { timeout: 25_000 });

const radar = page.locator('[role="img"][aria-label*="یافت"]');
const aria = await radar.first().getAttribute("aria-label");
const tickerBadge = page.locator("h4:has-text('تأمین‌کننده‌های یافت‌شده') span.rounded-full");

let ok = true;
if (!aria || !aria.includes(fa(expected))) {
  console.error(`FAIL: radar aria-label expected ${fa(expected)}, got ${aria}`);
  ok = false;
}
const badgeText = await tickerBadge.textContent();
if (!badgeText || !badgeText.includes(fa(expected))) {
  console.error(`FAIL: ticker badge expected ${fa(expected)}, got ${badgeText}`);
  ok = false;
}

await browser.close();
if (!ok) process.exit(1);
console.log(`OK: radar and ticker show ${expected} during supplement round (fresh=0)`);