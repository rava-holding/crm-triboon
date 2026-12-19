/**
 * Smoke اجرایی Serper — فقط با SMOKE_CONFIRM=1 و دیتابیس تست ایزوله.
 * سقف سخت: ۳۰ اعتبار، ۰٫۰۳ USD (با discovery.usdPerSearchCredit).
 */
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { sql } from "drizzle-orm";
import { planInitialOffpageQueries, planSupplementalOffpageQueries } from "@triboon/shared";
import { createApp } from "../src/app";
import { createDb } from "../src/db/client";
import { runMigrations } from "../src/db/migrate";
import { seed } from "../src/db/seed";
import { assertIsolatedTestDatabase } from "../src/test-db-guard";
import { rawWebSearch } from "../src/discovery/websearch";
import { settings, discoveryJobs, barterRequests } from "../src/db/schema";

try { process.loadEnvFile(new URL("../../.env", import.meta.url).pathname); } catch { /* */ }

const HARD_CREDITS = 30;
const HARD_USD = 0.03;
const DOMAINS = ["technolife.com", "afralland.com", "omdbox.com"] as const;
const BRANDS: Record<string, string> = {
  "technolife.com": "تکنولایف",
  "afralland.com": "افرالند",
  "omdbox.com": "عمدة باکس",
};

type Row = {
  query: string;
  template: string;
  httpStatus: number | null;
  durationMs: number;
  credits: number;
  errorKind: string;
  resultCount: number;
  status: "ok" | "error" | "skipped_cap";
};

async function main() {
  if (process.env.SMOKE_CONFIRM !== "1") {
    console.error("برای اجرا SMOKE_CONFIRM=1 لازم است.");
    process.exit(2);
  }
  const url = assertIsolatedTestDatabase(process.env.TEST_DATABASE_URL ?? process.env.SMOKE_DATABASE_URL);
  process.env.DATABASE_URL = url;
  const usdPerCredit = Number(process.env.SMOKE_USD_PER_CREDIT ?? "0.001");
  if (!(usdPerCredit > 0)) {
    console.error("نرخ اعتبار نامعتبر — SMOKE_USD_PER_CREDIT را تنظیم کنید.");
    process.exit(2);
  }
  if (HARD_USD / usdPerCredit < 1) {
    console.error("سقف دلار با نرخ اعتبار سازگار نیست.");
    process.exit(2);
  }

  const { db, close } = createDb(url);
  const secretKey = randomBytes(32);
  const deps = { db, secretKey, secureCookies: false };
  const app = createApp(deps);
  await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
  await runMigrations(db);
  await seed(db, { username: "smoke", password: "smoke-pass-12345", name: "اسموک" });
  const login = await app.request("/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "smoke", password: "smoke-pass-12345" }),
  });
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  await app.request("/api/settings/discovery.webSearchKey", {
    method: "PUT",
    headers: { cookie, "content-type": "application/json", origin: "http://localhost", "sec-fetch-site": "same-origin" },
    body: JSON.stringify({ value: process.env.SERPER_API_KEY ?? process.env.SMOKE_SERPER_KEY ?? "" }),
  });
  await db.insert(settings).values([
    { key: "discovery.webSearchProvider", value: "serper" },
    { key: "discovery.paidOperationsEnabled", value: true },
    { key: "discovery.usdPerSearchCredit", value: usdPerCredit },
    { key: "discovery.searchCreditCap", value: HARD_CREDITS },
  ]).onConflictDoUpdate({ target: settings.key, set: { value: sql`excluded.value` } });

  const [req] = await db.insert(barterRequests).values({ code: "SMK", title: "smoke" }).returning();
  const [job] = await db.insert(discoveryJobs).values({ requestId: req.id, status: "running", query: "smoke", active: true }).returning();

  const queries: string[] = [];
  for (const d of DOMAINS) {
    queries.push(...planInitialOffpageQueries(d, BRANDS[d]));
    queries.push(...planSupplementalOffpageQueries(d, BRANDS[d]).slice(0, 2));
  }

  let usedCredits = 0;
  let usedUsd = 0;
  const rows: Row[] = [];

  for (const q of queries) {
    if (usedCredits >= HARD_CREDITS || usedUsd >= HARD_USD - 1e-9) {
      rows.push({ query: q, template: q, httpStatus: null, durationMs: 0, credits: 0, errorKind: "cap", resultCount: 0, status: "skipped_cap" });
      continue;
    }
    const t0 = performance.now();
    let httpStatus: number | null = 200;
    let errorKind = "";
    let resultCount = 0;
    let credits = 0;
    try {
      const r = await rawWebSearch(deps, q, undefined, { purpose: "discovery_backlink", jobId: job.id, requestId: req.id });
      resultCount = r.hits.length;
      credits = 1;
      usedCredits += 1;
      usedUsd += usdPerCredit;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      errorKind = msg;
      const m = msg.match(/\b(\d{3})\b/);
      httpStatus = m ? Number(m[1]) : null;
      if (httpStatus === 400) credits = 0;
      else if (httpStatus && httpStatus >= 500) {
        credits = 1;
        usedCredits += 1;
        usedUsd += usdPerCredit;
      }
    }
    rows.push({
      query: q,
      template: q,
      httpStatus,
      durationMs: Math.round(performance.now() - t0),
      credits,
      errorKind,
      resultCount,
      status: errorKind ? "error" : "ok",
    });
    if (usedUsd > HARD_USD) break;
  }

  const [{ res }] = await db.execute<{ res: number }>(sql`
    select count(*)::int as res from budget_reservations where status='in_progress'`);
  const report = {
    environment: "isolated-test",
    hardCreditCap: HARD_CREDITS,
    hardUsdCap: HARD_USD,
    usdPerCredit,
    usedCredits,
    usedUsd,
    orphanReservations: res,
    http400Count: rows.filter((r) => r.httpStatus === 400).length,
    rows,
  };
  const out = process.env.SMOKE_REPORT_PATH
    ?? join(process.cwd(), "qa-artifacts", "serper-smoke-report.json");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await close();
  if (report.http400Count > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });