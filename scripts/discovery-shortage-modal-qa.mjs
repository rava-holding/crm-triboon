#!/usr/bin/env node
/** مودال گزارش کمبود کشف — Mock API، چهار اسکرین‌شات و assertion پایه */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ME, REQUEST_DETAIL, REQUEST_ITEM, doneProgress } from "./discovery-panel-fixtures.mjs";

const base = process.env.AUDIT_BASE ?? "http://localhost:5175";
const outDir = join(process.cwd(), "ux-audit-out", "discovery-shortage-modal");
mkdirSync(outDir, { recursive: true });

function json(body, status = 200) {
  return { status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) };
}

function shortagePayload() {
  const progress = doneProgress(22, 30);
  progress.outcome = {
    requested: 30,
    saved: 3,
    shortageReason: "به سقف تلاش تکمیلی رسیدیم؛ ۲۲ از ۳۰ ذخیره شد",
    stopCode: "round_cap",
    telemetry: {
      gap: 8,
      priorQueued: 19,
      savedThisRun: 3,
      uniqueDomains: 24,
      rawHits: 55,
      qualified: 22,
      reject: { marketplace: 1, foreign: 0, priorCandidate: 4, dncOrPipeline: 0, profileExcluded: 0, lowScore: 6, hardReject: 0, saveConflict: 0 },
      searchPhrasesMain: 4,
      searchPhrasesSupplement: 2,
      searchPagesExtra: 1,
    },
  };
  progress.adaptive.stopCode = "round_cap";
  progress.adaptive.stopMessage = "به سقف تلاش تکمیلی رسیدیم؛ ۲۲ از ۳۰ ذخیره شد";
  return {
    mode: "builtin",
    defaultQueryModel: null,
    searchQueries: REQUEST_DETAIL.searchQueries,
    effectiveQueries: REQUEST_DETAIL.searchQueries.slice(0, 4),
    quotaQueued: 22,
    jobHistory: [{
      id: 901,
      status: "done",
      kind: "builtin",
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      startedByName: "بررسی",
      pendingCount: 22,
      pipelineCount: 0,
      resultCount: 22,
    }],
    activeOwners: [],
    groupCounts: { thisRun: 3, priorRun: 19, internal: 0, allPending: 22 },
    job: {
      id: 901,
      kind: "builtin",
      status: "done",
      query: "q",
      log: [],
      aiScored: true,
      profileName: "پیش‌فرض",
      progress,
      partialRun: false,
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      runs: [],
    },
    rejected: [],
    added: [],
    candidates: [],
  };
}

async function installMocks(page, discoveryPayload) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api/, "");
    if (path === "/auth/me") return route.fulfill(json(ME));
    if (path.startsWith("/requests")) {
      if (path === "/requests/252") return route.fulfill(json(REQUEST_DETAIL));
      if (path.includes("/candidates")) return route.fulfill(json([]));
      return route.fulfill(json([REQUEST_ITEM]));
    }
    if (path === "/requests/counts") return route.fulfill(json({ open: 1, unassigned: 0, mine: 1 }));
    if (path === "/discovery/landing") return route.fulfill(json({ autoRequestId: null }));
    if (path === "/discovery/252") return route.fulfill(json(discoveryPayload));
    if (path === "/discovery/jobs/901/report") {
      const j = discoveryPayload.job;
      return route.fulfill(json({ job: { id: j.id, status: j.status, kind: j.kind, progress: j.progress, partialRun: false, partialReason: null }, quotaQueued: discoveryPayload.quotaQueued }));
    }
    if (path === "/scoring/profiles") return route.fulfill(json([]));
    if (path === "/scoring/preview") return route.fulfill(json([]));
    if (path === "/calls/queue") return route.fulfill(json({ due: [], later: [], fresh: [] }));
    if (path === "/avatars") return route.fulfill(json([]));
    if (path.startsWith("/discovery/252/plan")) return route.fulfill(json({ vague: false, needsConfirm: false, queries: [], estimate: null }));
    if (path === "/dev/status") return route.fulfill(json({ enabled: false }));
    return route.fulfill(json({}, 204));
  });
}

async function assertModal(page) {
  const dialog = page.getByRole("dialog", { name: "گزارش تکمیل کشف هوشمند" });
  await dialog.waitFor({ timeout: 20_000 });
  await page.getByText("۲۲ از", { exact: false }).first().waitFor({ state: "visible" }).catch(() => page.getByText("باقی‌مانده").waitFor());
  const metrics = await page.evaluate(() => ({
    bodyOverflow: document.body.style.overflow,
    inner: document.querySelector('[role="dialog"] .overflow-y-auto') != null,
  }));
  if (metrics.bodyOverflow !== "hidden") throw new Error("body scroll not locked");
  if (!metrics.inner) throw new Error("missing scroll area");
  return dialog;
}

async function shot(dialog, name) {
  await dialog.screenshot({ path: join(outDir, name) });
}

async function openViaHistory(page) {
  await page.evaluate(() => {
    sessionStorage.setItem("triboon.discovery.shortageDismissed.252", JSON.stringify([901]));
  });
  const btn = page.getByRole("button", { name: "گزارش تکمیل" }).first();
  await btn.waitFor({ timeout: 25_000 });
  await btn.click();
}

async function main() {
  const payload = shortagePayload();
  const browser = await chromium.launch();

  const desk = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await installMocks(desk, payload);
  await desk.goto(`${base}/discovery?request=252`, { waitUntil: "networkidle", timeout: 60_000 });
  await desk.waitForSelector("text=کشف از وب", { timeout: 25_000 });
  await openViaHistory(desk);
  const dialog = await assertModal(desk);
  await shot(dialog, "modal-desktop-light.png");
  await desk.keyboard.press("Escape");

  const deskDark = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: "dark" });
  const dd = await deskDark.newPage();
  await installMocks(dd, payload);
  await dd.goto(`${base}/discovery?request=252`, { waitUntil: "networkidle" });
  await dd.waitForSelector("text=کشف از وب");
  await openViaHistory(dd);
  await shot(await assertModal(dd), "modal-desktop-dark.png");

  const mob = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const mp = await mob.newPage();
  await installMocks(mp, payload);
  await mp.goto(`${base}/discovery?request=252`, { waitUntil: "networkidle" });
  await mp.waitForSelector("text=کشف از وب");
  await openViaHistory(mp);
  await shot(await assertModal(mp), "modal-mobile-light.png");

  const mobDark = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, colorScheme: "dark" });
  const md = await mobDark.newPage();
  await installMocks(md, payload);
  await md.goto(`${base}/discovery?request=252`, { waitUntil: "networkidle" });
  await md.waitForSelector("text=کشف از وب");
  await openViaHistory(md);
  await shot(await assertModal(md), "modal-mobile-dark.png");

  await browser.close();
  console.log("discovery shortage modal QA OK —", outDir);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});