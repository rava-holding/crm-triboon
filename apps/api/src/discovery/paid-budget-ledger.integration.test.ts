/**
 * migration 0061 + رزرو fail-closed روی DB ایزوله
 */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { parsePaidBudgetPolicy } from "@triboon/shared";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import {
  BudgetLedgerUnavailableError,
  assertBudgetLedgerReady,
  clearBudgetLedgerProbe,
  isBudgetReserveOwner,
  probeBudgetLedger,
  reserveAcquireReplay,
  reserveBudgetReservation,
  finalizeBudgetReservation,
  releaseBudgetReservation,
} from "./paid-budget-hub";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("paid budget ledger integration", () => {
  const { db, close } = createDb(url!);
  const deps = { db } as import("../context").AppDeps;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    clearBudgetLedgerProbe();
  });
  afterAll(async () => { await close(); });

  it("migration 0061 creates budget_reservations", async () => {
    expect(await probeBudgetLedger(deps)).toBe(true);
    const rows = await db.execute(sql`select column_name from information_schema.columns where table_name = 'budget_reservations'`);
    expect(rows.length).toBeGreaterThan(3);
  });

  it("idempotent reserve replay", async () => {
    const key = `test|${randomBytes(8).toString("hex")}`;
    const a = await reserveBudgetReservation(deps, { idempotencyKey: key, scope: "job_search", reservedUsd: 0.002, credits: 1 });
    const b = await reserveBudgetReservation(deps, { idempotencyKey: key, scope: "job_search", reservedUsd: 0.002, credits: 1 });
    expect(isBudgetReserveOwner(a)).toBe(true);
    expect(reserveAcquireReplay(b)).toBe(true);
    await finalizeBudgetReservation(deps, key, 0.002, (a as { kind: "owner"; leaseToken: string }).leaseToken);
  });

  it("release after failed attempt", async () => {
    const key = `rel|${randomBytes(6).toString("hex")}`;
    const acq = await reserveBudgetReservation(deps, { idempotencyKey: key, scope: "reach_search", reservedUsd: 0.001, credits: 1 });
    expect(isBudgetReserveOwner(acq)).toBe(true);
    await releaseBudgetReservation(deps, key, (acq as { kind: "owner"; leaseToken: string }).leaseToken);
  });

  it("fail-closed when tariff set but table missing simulation", async () => {
    clearBudgetLedgerProbe();
    await db.execute(sql`alter table budget_reservations rename to budget_reservations_backup`);
    clearBudgetLedgerProbe();
    const policy = parsePaidBudgetPolicy({ paidOperationsEnabled: false, usdPerSearchCredit: 0.002 });
    await expect(assertBudgetLedgerReady(deps, policy, 1)).rejects.toBeInstanceOf(BudgetLedgerUnavailableError);
    await db.execute(sql`alter table budget_reservations_backup rename to budget_reservations`);
    clearBudgetLedgerProbe();
  });
});