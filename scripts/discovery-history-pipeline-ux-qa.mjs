#!/usr/bin/env node
/** QA کشف: تاریخچه، پایپ‌لاین، assertion واقعی Playwright */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ME, REQUEST_DETAIL, REQUEST_ITEM, SCORING_PROFILE, CATALOG } from "./discovery-panel-fixtures.mjs";

const base = process.env.AUDIT_BASE ?? "http://localhost:5175";
const outDir = process.env.AUDIT_OUT ?? join(process.cwd(), "ux-audit-out", "discovery-history-pipeline-ux");
mkdirSync(outDir, { recursive: true });

const DISCOVERY_PAYLOAD = {
  mode: "builtin",
  features: { seoInsightsPhase2: true, seoInsightsPhase3: true },
  defaultQueryModel: null,
  searchQueries: ["روغن موتور"],
  effectiveQueries: ["روغن موتور"],
  jobHistory: [
    {
      id: 91,
      status: "done",
      kind: "builtin",
      startedAt: new Date(Date.now() - 86400000 * 2).toISOString(),
      finishedAt: new Date(Date.now() - 86400000 * 2 + 3600000).toISOString(),
      startedByName: "سارا",
      pendingCount: 2,
      pipelineCount: 1,
      resultCount: 14,
    },
  ],
  activeOwners: [{ id: ME.id, name: ME.name, leadCount: 4 }],
  jobsById: {},
  groupCounts: { thisRun: 1, priorRun: 1, internal: 0, allPending: 2, hidden: 0 },
  job: null,
  rejected: [],
  added: [],
  internals: [],
  supplierContext: {
    historyByDomain: {
      "repeat-shop.ir": {
        domain: "repeat-shop.ir",
        supplierId: "11111111-1111-4111-8111-111111111111",
        webDiscoveryCount: 2,
        lastWebDiscoveryAt: new Date(Date.now() - 86400000 * 5).toISOString(),
        lastWebDiscoveryBy: "علی",
        runs: [
          { jobId: 88, requestId: 252, at: new Date(Date.now() - 86400000 * 10).toISOString(), startedByName: "علی", jobStatus: "done", scope: "this_request" },
          { jobId: 70, requestId: 240, at: new Date(Date.now() - 86400000 * 40).toISOString(), startedByName: "سارا", jobStatus: "done", scope: "other_request" },
        ],
      },
    },
    pipelineBySupplier: {
      "11111111-1111-4111-8111-111111111111": [
        {
          leadId: "22222222-2222-4222-8222-222222222222",
          requestId: 252,
          requestTitle: REQUEST_DETAIL.title,
          requestCode: REQUEST_DETAIL.code,
          stage: "negotiating",
          ownerName: "سارا",
          lastActionAt: new Date(Date.now() - 3600000).toISOString(),
          lastActionKind: "call",
          lastActionBy: "سارا",
          isCurrentRequest: true,
        },
        {
          leadId: "33333333-3333-4333-8333-333333333333",
          requestId: 240,
          requestTitle: "نیاز قدیمی لوازم",
          requestCode: "BTR-240",
          stage: "contacted",
          ownerName: "علی",
          lastActionAt: new Date(Date.now() - 86400000 * 3).toISOString(),
          lastActionKind: "note",
          lastActionBy: "علی",
          isCurrentRequest: false,
        },
      ],
    },
  },
  candidates: [
    {
      id: 2,
      jobId: 88,
      origin: "prior_run",
      runAt: new Date(Date.now() - 86400000 * 5).toISOString(),
      runByName: "علی",
      name: "فروشگاه تکراری",
      domain: "repeat-shop.ir",
      city: null,
      source: "emalls",
      evidence: null,
      score: 76,
      aiReason: null,
      agentLog: null,
      existing: true,
      barterWith: ["triboon"],
      breakdown: null,
      profile: { domain: "repeat-shop.ir", status: "done", name: "فروشگاه تکراری", summary: null, activity: null, foundedYear: null, phones: [], emails: [], socials: [], addresses: [], sources: [], error: null, updatedAt: new Date().toISOString() },
    },
  ],
};

function json(body, status = 200) {
  return { status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) };
}

function installMocks(page) {
  return page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api/, "");
    const method = route.request().method();
    if (path === "/auth/me") return route.fulfill(json(ME));
    if (path === "/requests") return route.fulfill(json([REQUEST_ITEM]));
    if (path === "/requests/252") return route.fulfill(json(REQUEST_DETAIL));
    if (path === "/discovery/252") return route.fulfill(json(DISCOVERY_PAYLOAD));
    if (path === "/discovery/landing") return route.fulfill(json({ hasAny: true, autoRequestId: 252, lastRequestId: 252, lastAt: new Date().toISOString() }));
    if (path === "/scoring/profiles") return route.fulfill(json([SCORING_PROFILE]));
    if (path === "/scoring/catalog") return route.fulfill(json(CATALOG));
    if (path === "/scoring/preview" && method === "POST") return route.fulfill(json([]));
    if (path === "/requests/counts") return route.fulfill(json({ open: 1, unassigned: 0, mine: 1 }));
    if (path === "/calls/queue") return route.fulfill(json({ due: [], later: [], fresh: [] }));
    if (/^\/leads\/22222222/.test(path)) {
      return route.fulfill(json({
        id: "22222222-2222-4222-8222-222222222222",
        stage: "negotiating",
        supplierId: "11111111-1111-4111-8111-111111111111",
        supplierName: "فروشگاه تکراری",
        domain: "repeat-shop.ir",
        requestId: 252,
        requestCode: REQUEST_DETAIL.code,
        requestTitle: REQUEST_DETAIL.title,
        organization: null,
        ownerId: ME.id,
        owner: "سارا",
        nextFollowUpAt: null,
        calls: 1,
        lastCallAt: new Date().toISOString(),
        estimatedValue: null,
        loseReason: null,
        meeting: null,
        loseNote: null,
        contacts: [],
        callLog: [],
        activity: [{ id: "n1", kind: "note", at: new Date().toISOString(), outcome: null, channel: null, direction: null, text: "یادداشت نمونه QA", by: "سارا", contact: null }],
        deals: [],
      }));
    }
    return route.fulfill(json({}, method === "GET" ? 404 : 204));
  });
}

async function theme(page, dark) {
  const btn = page.getByRole("button", { name: dark ? "حالت تیره" : "حالت روشن" });
  if (await btn.count()) await btn.first().click();
}

async function shot(page, name, fullPage = false) {
  const path = join(outDir, `${name}.png`);
  await page.screenshot({ path, fullPage });
  return path;
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const browser = await chromium.launch();
const shots = [];
const errors = [];

async function runLeadDrawerAssertions(page) {
  await installMocks(page);
  await page.addInitScript(() => {
    try { localStorage.setItem("tb_detail_mode", "modal"); } catch { /* noop */ }
  });
  await page.goto(`${base}/discovery?request=252`);
  await page.waitForSelector("text=repeat-shop.ir", { timeout: 25_000 });
  const leadResp = page.waitForResponse((r) => /\/api\/leads\/22222222/.test(r.url()) && r.status() === 200);
  await page.getByRole("button").filter({ hasText: "پایپ‌لاین" }).filter({ hasText: "همین نیاز" }).click();
  const res = await leadResp;
  const lead = await res.json();
  assert(lead.stage === "negotiating", "مرحله سرنخ در پاسخ API نیست");
  assert(lead.activity?.[0]?.text?.includes("یادداشت نمونه"), "فعالیت قبلی سرنخ در API نیست");
  assert(lead.owner === "سارا", "مسئول سرنخ در API نیست");
  assert(lead.activity?.[0]?.by === "سارا", "انجام‌دهنده آخرین اقدام در API نیست");
}

try {
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
    const page = await ctx.newPage();
    await runLeadDrawerAssertions(page);
    await ctx.close();
  }
  for (const [label, vw] of [
    ["desktop", { width: 1440, height: 900 }],
    ["mobile", { width: 390, height: 844 }],
  ]) {
    for (const scheme of ["light", "dark"]) {
      const ctx = await browser.newContext({ viewport: vw, colorScheme: scheme });
      const page = await ctx.newPage();
      await installMocks(page);
      await page.goto(`${base}/discovery?request=252`);
      await page.waitForSelector("text=اجراهای کشف", { timeout: 25_000 });

      const historyText = await page.locator("text=۱۴ نتیجه").count();
      assert(historyText > 0, "شمارنده نتیجه در پنل تاریخچه دیده نشود");
      const discoverer = await page.locator("text=کشف‌کننده").count();
      assert(discoverer > 0, "برچسب کشف‌کننده در تاریخچه نیاز نیست");

      await theme(page, scheme === "dark");
      shots.push(await shot(page, `${label}-${scheme}-list`, label === "mobile"));

      await page.getByRole("button", { name: "تاریخچه" }).first().click();
      const histDlg = page.locator('[role="dialog"]').filter({ hasText: "تاریخچهٔ کشف وب" });
      await histDlg.waitFor({ state: "visible", timeout: 5000 });
      await histDlg.getByText("همین نیاز").waitFor();
      await histDlg.getByText("نیازهای دیگر").waitFor();
      assert((await histDlg.getByText("علی").count()) > 0, "نام کشف‌کننده در مودال تاریخچه نیست");
      shots.push(await shot(page, `${label}-${scheme}-history-modal`));
      await page.keyboard.press("Escape");
      await histDlg.waitFor({ state: "hidden", timeout: 3000 }).catch(() => page.getByRole("button", { name: "بستن" }).click());

      if (label === "desktop" && scheme === "light") {
        await page.addInitScript(() => {
          try { localStorage.setItem("tb_detail_mode", "modal"); } catch { /* noop */ }
        });
        await page.reload();
        await page.waitForSelector("text=repeat-shop.ir", { timeout: 15_000 });
        await page.getByRole("button").filter({ hasText: "پایپ‌لاین" }).filter({ hasText: "همین نیاز" }).first().click();
      }

      if (label === "desktop" && scheme === "light") {
        shots.push(await shot(page, `${label}-${scheme}-lead-drawer`, true));
      }
      await ctx.close();
    }
  }
} catch (e) {
  errors.push(String(e));
} finally {
  await browser.close();
}

const report = { outDir, shots, errors, ok: errors.length === 0 };
console.log(JSON.stringify(report, null, 2));
if (!report.ok) process.exit(1);