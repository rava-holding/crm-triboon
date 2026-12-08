/**
 * رزرو بودجه — هم‌زمانی واقعی روی DB ایزوله (بدون API پولی).
 */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { PAID_BUDGET_SETTING_KEYS } from "@triboon/shared";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { barterRequests, discoveryJobs, budgetReservations, searchUsage } from "../db/schema";
import {
  clearBudgetLedgerProbe,
  finalizeBudgetReservation,
  isBudgetReserveOwner,
  releaseBudgetReservation,
  reserveAcquireReplay,
  reserveBudgetReservation,
} from "./paid-budget-hub";

const url = process.env.TEST_DATABASE_URL;

function createBarrier(parties: number) {
  let arrived = 0;
  let release!: () => void;
  const ready = new Promise<void>((r) => { release = r; });
  return {
    async sync() {
      arrived += 1;
      if (arrived >= parties) release();
      else await ready;
    },
  };
}

async function upsertSetting(db: ReturnType<typeof createDb>["db"], key: string, value: unknown) {
  await db.execute(sql`
    insert into settings (key, value) values (${key}, ${JSON.stringify(value)}::jsonb)
    on conflict (key) do update set value = excluded.value
  `);
}

describe.skipIf(!url)("paid budget reservation concurrency", () => {
  const { db, close } = createDb(url!);
  const deps = { db } as import("../context").AppDeps;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    clearBudgetLedgerProbe();
  });

  beforeEach(async () => {
    await db.execute(sql`truncate budget_reservations`);
    await db.execute(sql`truncate search_usage`);
    await upsertSetting(db, PAID_BUDGET_SETTING_KEYS.usdPerSearchCredit, 0.002);
    await upsertSetting(db, PAID_BUDGET_SETTING_KEYS.dailySearchUsdCap, 0.01);
    await upsertSetting(db, PAID_BUDGET_SETTING_KEYS.paidOperationsEnabled, true);
    await upsertSetting(db, "discovery.searchCreditCap", 0);
    clearBudgetLedgerProbe();
  });

  afterAll(async () => { await close(); });

  async function createJob(estimate: Record<string, unknown>): Promise<number> {
    const [req] = await db.insert(barterRequests).values({
      code: `BC-${randomBytes(4).toString("hex")}`,
      title: "تست بودجه",
      status: "open",
      kind: "purchase",
    }).returning({ id: barterRequests.id });
    const [job] = await db.insert(discoveryJobs).values({
      requestId: req!.id,
      status: "running",
      query: "q",
      estimate,
    }).returning({ id: discoveryJobs.id });
    return job!.id;
  }

  it("two concurrent daily reserves cannot exceed the daily cap", async () => {
    const reserveUsd = 0.006;
    const results = await Promise.allSettled([
      reserveBudgetReservation(deps, { idempotencyKey: `d1|${randomBytes(4).toString("hex")}`, scope: "job_search", reservedUsd: reserveUsd, credits: 1 }),
      reserveBudgetReservation(deps, { idempotencyKey: `d2|${randomBytes(4).toString("hex")}`, scope: "job_search", reservedUsd: reserveUsd, credits: 1 }),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const fail = results.filter((r) => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(fail).toHaveLength(1);
    const rows = await db.select().from(budgetReservations).where(eq(budgetReservations.status, "in_progress"));
    const sum = rows.reduce((s, r) => s + Number(r.reservedUsd), 0);
    expect(sum).toBeLessThanOrEqual(0.01 + 1e-9);
  });

  it("concurrent job reserves cannot exceed the job cap", async () => {
    const jobId = await createJob({ usdMax: 0.004, acceptedUsd: 0.004 });
    const reserveUsd = 0.003;
    const results = await Promise.allSettled(
      Array.from({ length: 3 }, (_, i) => reserveBudgetReservation(deps, {
        idempotencyKey: `j|${jobId}|${i}|${randomBytes(3).toString("hex")}`,
        scope: "reach_search",
        reservedUsd: reserveUsd,
        credits: 1,
        jobId,
      })),
    );
    const ok = results.filter((r) => r.status === "fulfilled" && isBudgetReserveOwner((r as PromiseFulfilledResult<Awaited<ReturnType<typeof reserveBudgetReservation>>>).value));
    expect(ok.length).toBe(1);
    const reserved = await db.select().from(budgetReservations).where(and(
      eq(budgetReservations.jobId, jobId),
      eq(budgetReservations.status, "in_progress"),
    ));
    expect(reserved).toHaveLength(1);
    expect(Number(reserved[0]!.reservedUsd)).toBeLessThanOrEqual(0.004 + 1e-9);
  });

  it("retry with the same idempotency key replays without double reserve", async () => {
    const key = `idem|${randomBytes(5).toString("hex")}`;
    const a = await reserveBudgetReservation(deps, { idempotencyKey: key, scope: "job_search", reservedUsd: 0.002, credits: 1 });
    const b = await reserveBudgetReservation(deps, { idempotencyKey: key, scope: "job_search", reservedUsd: 0.002, credits: 1 });
    expect(isBudgetReserveOwner(a)).toBe(true);
    expect(reserveAcquireReplay(b)).toBe(true);
    const rows = await db.select().from(budgetReservations).where(eq(budgetReservations.idempotencyKey, key));
    expect(rows).toHaveLength(1);
  });

  it("release after provider failure allows a new reserve on retry", async () => {
    const key = `rel|${randomBytes(5).toString("hex")}`;
    const first = await reserveBudgetReservation(deps, { idempotencyKey: key, scope: "reach_search", reservedUsd: 0.002, credits: 1 });
    expect(isBudgetReserveOwner(first)).toBe(true);
    await releaseBudgetReservation(deps, key, (first as { kind: "owner"; leaseToken: string }).leaseToken);
    const again = await reserveBudgetReservation(deps, { idempotencyKey: key, scope: "reach_search", reservedUsd: 0.002, credits: 1 });
    expect(isBudgetReserveOwner(again)).toBe(true);
    const [row] = await db.select().from(budgetReservations).where(eq(budgetReservations.idempotencyKey, key));
    expect(row?.status).toBe("in_progress");
  });

  it("does not count a completed search twice when usage is already recorded", async () => {
    const jobId = await createJob({ usdMax: 1, acceptedUsd: 1 });
    const key = `both|${randomBytes(4).toString("hex")}`;
    const acq = await reserveBudgetReservation(deps, { idempotencyKey: key, scope: "job_search", reservedUsd: 0.004, credits: 2, jobId });
    expect(isBudgetReserveOwner(acq)).toBe(true);
    await finalizeBudgetReservation(deps, key, 0.004, (acq as { kind: "owner"; leaseToken: string }).leaseToken);
    await db.insert(searchUsage).values({ provider: "serper", purpose: "discovery", query: "q", credits: 2, ok: true, jobId });
    const again = await reserveBudgetReservation(deps, {
      idempotencyKey: `both2|${randomBytes(4).toString("hex")}`,
      scope: "job_search",
      reservedUsd: 0.004,
      credits: 2,
      jobId,
    });
    expect(isBudgetReserveOwner(again)).toBe(true);
  });

  it("spent reservations still count toward the daily cap", async () => {
    const key = `fin|${randomBytes(5).toString("hex")}`;
    const acq = await reserveBudgetReservation(deps, { idempotencyKey: key, scope: "job_search", reservedUsd: 0.008, credits: 1 });
    expect(isBudgetReserveOwner(acq)).toBe(true);
    await finalizeBudgetReservation(deps, key, 0.008, (acq as { kind: "owner"; leaseToken: string }).leaseToken);
    await expect(reserveBudgetReservation(deps, {
      idempotencyKey: `fin2|${randomBytes(4).toString("hex")}`,
      scope: "job_search",
      reservedUsd: 0.004,
      credits: 1,
    })).rejects.toThrow(/روزانه/);
  });

  it("20 concurrent identical keys yield one in_progress reservation", async () => {
    const n = 20;
    const key = `barrier-idem|${randomBytes(4).toString("hex")}`;
    const barrier = createBarrier(n);
    const pools = Array.from({ length: n }, () => createDb(url!));
    const results = await Promise.allSettled(pools.map(async ({ db: conn }) => {
      await barrier.sync();
      return reserveBudgetReservation({ db: conn } as import("../context").AppDeps, {
        idempotencyKey: key,
        scope: "job_search",
        reservedUsd: 0.002,
        credits: 1,
      });
    }));
  await Promise.all(pools.map((p) => p.close()));
    const owners = results.filter((r) => r.status === "fulfilled" && isBudgetReserveOwner((r as PromiseFulfilledResult<Awaited<ReturnType<typeof reserveBudgetReservation>>>).value));
    expect(owners).toHaveLength(1);
    const rows = await db.select().from(budgetReservations).where(eq(budgetReservations.idempotencyKey, key));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe("in_progress");
  });

  it("20 concurrent independent keys respect the daily cap", async () => {
    const n = 20;
    const reserveUsd = 0.002;
    const barrier = createBarrier(n);
    const pools = Array.from({ length: n }, () => createDb(url!));
    const jobIds = await Promise.all(Array.from({ length: n }, () => createJob({ usdMax: 1, acceptedUsd: 1 })));
    const results = await Promise.allSettled(pools.map(async ({ db: conn }, i) => {
      await barrier.sync();
      return reserveBudgetReservation({ db: conn } as import("../context").AppDeps, {
        idempotencyKey: `indep|${i}|${randomBytes(3).toString("hex")}`,
        scope: "job_search",
        reservedUsd: reserveUsd,
        credits: 1,
        jobId: jobIds[i],
      });
    }));
    await Promise.all(pools.map((p) => p.close()));
    const owners = results.filter((r) => r.status === "fulfilled" && isBudgetReserveOwner((r as PromiseFulfilledResult<Awaited<ReturnType<typeof reserveBudgetReservation>>>).value));
    expect(owners.length).toBeLessThanOrEqual(5);
    expect(owners.length).toBeGreaterThanOrEqual(1);
    const active = await db.select().from(budgetReservations).where(eq(budgetReservations.status, "in_progress"));
    const sum = active.reduce((s, r) => s + Number(r.reservedUsd), 0);
    expect(sum).toBeLessThanOrEqual(0.01 + 1e-9);
  });

  it("stale lease token cannot finalize after reacquire", async () => {
    const key = `fence|${randomBytes(4).toString("hex")}`;
    const gen1 = await reserveBudgetReservation(deps, { idempotencyKey: key, scope: "job_search", reservedUsd: 0.002, credits: 1 });
    expect(isBudgetReserveOwner(gen1)).toBe(true);
    expect(isBudgetReserveOwner(gen1)).toBe(true);
    const stale = (gen1 as { kind: "owner"; leaseToken: string }).leaseToken;
    await releaseBudgetReservation(deps, key, stale);
    const gen2 = await reserveBudgetReservation(deps, { idempotencyKey: key, scope: "job_search", reservedUsd: 0.002, credits: 1 });
    expect(isBudgetReserveOwner(gen2)).toBe(true);
    expect(await finalizeBudgetReservation(deps, key, 0.002, stale)).toBe(false);
    const ok = await finalizeBudgetReservation(deps, key, 0.001, (gen2 as { kind: "owner"; leaseToken: string }).leaseToken);
    expect(ok).toBe(true);
    const [row] = await db.select().from(budgetReservations).where(eq(budgetReservations.idempotencyKey, key));
    expect(row?.status).toBe("completed");
    expect(Number(row?.spentUsd)).toBeCloseTo(0.001, 6);
  });
});