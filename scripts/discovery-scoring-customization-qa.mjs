#!/usr/bin/env node
/** مودال سفارشی‌سازی امتیازدهی — Mock API، assertion و اسکرین‌شات */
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

async function assertModalScroll(page) {
  const metrics = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    return { bodyOverflow: document.body.style.overflow, innerCount: dialog?.querySelectorAll(".overflow-y-auto").length ?? 0 };
  });
  if (metrics.bodyOverflow !== "hidden") throw new Error(`body scroll not locked: ${metrics.bodyOverflow}`);
  if (metrics.innerCount !== 1) throw new Error(`expected 1 inner scroll area, got ${metrics.innerCount}`);
}

async function runFlow(page, suffix) {
  await page.getByRole("button", { name: "امتیازدهی این جست‌وجو" }).click();
  const dialog = page.getByRole("dialog", { name: "سفارشی‌سازی امتیازدهی" });
  await dialog.waitFor();
  await assertModalScroll(page);
  await dialog.screenshot({ path: join(outDir, `modal-initial-${suffix}.png`) });
  await page.getByText("خلاصهٔ انتخاب شما").waitFor({ state: "visible" });
  await page.locator("#crit-need-btn").waitFor();
  const needExpanded = await page.locator("#crit-need-btn").getAttribute("aria-expanded");
  if (needExpanded === "true") throw new Error("need accordion should be closed on open");
  await page.getByRole("button", { name: /بهترین تأمین‌کننده/ }).click();
  await page.locator('section[aria-labelledby="rank-heading"]').getByRole("button", { name: "فرصت فروش", exact: true }).click();
  await page.locator("#crit-seo-btn").click();
  await page.locator('#crit-seo-panel [role="slider"]').first().focus();
  await page.keyboard.press("ArrowLeft");
  await page.locator("#crit-sales-btn").click();
  await page.getByText("سابقهٔ خرید از تریبون", { exact: true }).first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(outDir, `modal-${suffix}-simple.png`) });
  await page.getByRole("button", { name: "تنظیمات پیشرفته" }).click();
  await page.locator("#crit-advanced-panel").waitFor({ state: "visible" });
  await page.screenshot({ path: join(outDir, `modal-${suffix}-advanced.png`) });
  await page.getByRole("button", { name: "انصراف", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "امتیازدهی این جست‌وجو" }).click();
  await dialog.waitFor();
  await page.getByRole("button", { name: /فرصت فروش خدمات تریبون/ }).click();
  await page.getByRole("button", { name: /^تأیید تنظیمات/ }).click();
  await dialog.waitFor({ state: "hidden" });
}

async function main() {
  const payload = SCENARIOS.done();
  payload.job.extras = { discoveryRun: { goal: "sales_opportunity", rankBy: "sales_opportunity" } };
  payload.features = { seoInsightsPhase2: true, seoInsightsPhase3: true };
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await installMocks(page, payload);
  await page.goto(`${base}/discovery?request=252`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForSelector("text=کشف از وب", { timeout: 25_000 });
  await runFlow(page, "desktop-light");
  await page.setViewportSize({ width: 390, height: 844 });
  const scoreBtn = page.getByRole("button", { name: "امتیازدهی این جست‌وجو" });
  await scoreBtn.scrollIntoViewIfNeeded();
  await scoreBtn.click();
  const mobDialog = page.getByRole("dialog", { name: "سفارشی‌سازی امتیازدهی" });
  await mobDialog.waitFor();
  await assertModalScroll(page);
  await mobDialog.screenshot({ path: join(outDir, "modal-initial-mobile-light.png") });
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });

  const darkDesk = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: "dark" });
  const dd = await darkDesk.newPage();
  await installMocks(dd, payload);
  await dd.goto(`${base}/discovery?request=252`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await dd.waitForSelector("text=کشف از وب", { timeout: 25_000 });
  await dd.getByRole("button", { name: "حالت تیره" }).first().click().catch(() => undefined);
  await runFlow(dd, "desktop-dark");
  await darkDesk.close();

  const darkMob = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "dark", isMobile: true });
  const dm = await darkMob.newPage();
  await installMocks(dm, payload);
  await dm.goto(`${base}/discovery?request=252`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await dm.waitForSelector("text=کشف از وب", { timeout: 25_000 });
  await dm.getByRole("button", { name: "حالت تیره" }).first().click().catch(() => undefined);
  const dmScore = dm.getByRole("button", { name: "امتیازدهی این جست‌وجو" });
  await dmScore.scrollIntoViewIfNeeded();
  await dmScore.click();
  const dmDialog = dm.getByRole("dialog", { name: "سفارشی‌سازی امتیازدهی" });
  await dmDialog.waitFor();
  await assertModalScroll(dm);
  await dmDialog.screenshot({ path: join(outDir, "modal-initial-mobile-dark.png") });
  await darkMob.close();
  await browser.close();
  console.log("QA assertions OK — screenshots in", outDir);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});