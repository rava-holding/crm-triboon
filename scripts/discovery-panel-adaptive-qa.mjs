#!/usr/bin/env node
/** بررسی Playwright: نمایش مکمل، دور تکمیلی و علت توقف (بدون تغییر UI) */
import { chromium } from "playwright";
import { ME, REQUEST_DETAIL, REQUEST_ITEM, SCENARIOS, SCORING_PROFILE, CATALOG } from "./discovery-panel-fixtures.mjs";

const base = process.env.AUDIT_BASE ?? "http://localhost:5175";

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

const payload = SCENARIOS.done();
const progress = payload.job?.progress;
if (!progress?.adaptive?.complementCount || !progress?.adaptive?.stopMessage) {
  console.error("FAIL: fixture adaptive fields missing");
  process.exit(1);
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await installMocks(page, payload);
await page.goto(`${base}/discovery?request=252`);
await page.waitForSelector("text=کشف از وب", { timeout: 25_000 });
const details = page.getByRole("button", { name: /جزئیات عملیات و هزینه/ });
await details.click();

const checks = [
  ["عبارات مکمل", page.getByText(/عبارات مکمل این اجرا/)],
  ["دور تکمیلی", page.getByText(/جست‌وجوی تکمیلی:/)],
  ["علت پایان", page.getByText(/علت پایان:/)],
  ["عبارت موقت", page.getByText(/موقت:/)],
];

let ok = true;
for (const [label, loc] of checks) {
  const n = await loc.count();
  if (!n) {
    console.error(`FAIL: ${label} not visible`);
    ok = false;
  }
}

const stopText = progress.adaptive.stopMessage;
if (stopText && !(await page.getByText(stopText).count())) {
  console.error("FAIL: stopMessage not rendered");
  ok = false;
}

await browser.close();
if (!ok) process.exit(1);
console.log("OK: adaptive panel fields visible (complement, supplement rounds, stop reason)");