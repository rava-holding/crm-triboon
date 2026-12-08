/**
 * smoke سبک: ۲۰ اتصال مستقل به ledger رزرو — بدون تکرار تست‌های سنگین concurrency
 */
import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { runMigrations } from "../src/db/migrate";
import { seed } from "../src/db/seed";
import {
  clearBudgetLedgerProbe,
  finalizeBudgetReservation,
  isBudgetReserveOwner,
  reserveBudgetReservation,
} from "../src/discovery/paid-budget-hub";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("TEST_DATABASE_URL required");

const { db, close } = createDb(url);
const deps = { db } as import("../context").AppDeps;

await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
await runMigrations(db);
await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
clearBudgetLedgerProbe();

const n = 20;
const keys = Array.from({ length: n }, (_, i) => `smoke20|${i}|${randomBytes(4).toString("hex")}`);

const results = await Promise.all(
  keys.map(async (key, i) => {
    const acq = await reserveBudgetReservation(deps, {
      idempotencyKey: key,
      scope: "job_search",
      reservedUsd: 0.001,
      credits: 1,
      jobId: null,
    });
    if (!isBudgetReserveOwner(acq)) return { i, ok: false, reason: "not owner" };
    const token = (acq as { leaseToken: string }).leaseToken;
    const fin = await finalizeBudgetReservation(deps, key, 0.001, token);
    return { i, ok: fin, key };
  }),
);

const bad = results.filter((r) => !r.ok);
if (bad.length) {
  console.error("concurrency-smoke-20 FAIL", bad);
  process.exit(1);
}
const keySet = new Set(results.map((r) => r.key));
if (keySet.size !== n) {
  console.error("key isolation fail", keySet.size);
  process.exit(1);
}
console.log(`concurrency-smoke-20: OK (${n} parallel reserves finalized, distinct keys)`);
await close();