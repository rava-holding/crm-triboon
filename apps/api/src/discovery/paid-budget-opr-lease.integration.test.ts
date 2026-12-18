/**
 * OPR + بازیابی lease — سه سناریوی هدفمند؛ DB تست و fetch mock.
 */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { PAID_BUDGET_SETTING_KEYS } from "@triboon/shared";
import { chatJsonDetailed } from "../ai/llm";
import { createDb } from "../db/client";
import { encryptSecret } from "../lib/secrets";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { budgetReservations } from "../db/schema";
import { readSecret } from "../routes/settings";
import { openPageRankGated } from "./open-pagerank-gated";
import {
  beginPaidAiCall,
  buildOpenPageRankIdempotencyKey,
  clearBudgetLedgerProbe,
  finalizeBudgetReservation,
  isBudgetReserveOwner,
  markBudgetReservationProviderDispatched,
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

describe.skipIf(!url)("OPR idempotency and lease recovery", () => {
  const { db, close } = createDb(url!);
  const deps = { db, secretKey: randomBytes(32), secureCookies: false } as import("../context").AppDeps;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    await db.execute(sql`
      insert into settings (key, value, secret_ciphertext) values
        (${"seo.openPageRankKey"}, null, ${encryptSecret("opr-test-key", deps.secretKey)}),
        (${"ai.openrouterApiKey"}, null, ${encryptSecret("sk-test", deps.secretKey)}),
        (${"ai.model"}, ${JSON.stringify("x/m")}::jsonb, null)
      on conflict (key) do update set
        value = excluded.value,
        secret_ciphertext = excluded.secret_ciphertext
    `);
    await upsertSetting(db, PAID_BUDGET_SETTING_KEYS.paidOperationsEnabled, true);
    await upsertSetting(db, PAID_BUDGET_SETTING_KEYS.usdPerSearchCredit, 0.002);
    await upsertSetting(db, PAID_BUDGET_SETTING_KEYS.dailySearchUsdCap, 50);
    clearBudgetLedgerProbe();
  });

  beforeEach(async () => {
    await db.execute(sql`truncate budget_reservations`);
    clearBudgetLedgerProbe();
    vi.unstubAllGlobals();
  });

  afterAll(async () => { await close(); });

  it("concurrent OPR with the same domain set hits the provider once", async () => {
    expect(await readSecret(deps, "seo.openPageRankKey")).toBe("opr-test-key");
    const domains = ["shop-a.example", "shop-b.example"];
    const key = buildOpenPageRankIdempotencyKey(domains, null);
    let calls = 0;
    vi.stubGlobal("fetch", async (input: string | URL) => {
      const href = typeof input === "string" ? input : input instanceof URL ? input.href : String(input);
      if (href.includes("openpagerank")) {
        calls++;
        await new Promise((r) => setTimeout(r, 60));
        return Response.json({
          response: domains.map((domain) => ({ status_code: 200, domain, page_rank_decimal: 4.2 })),
        });
      }
      return new Response("{}");
    });
    const n = 12;
    const barrier = createBarrier(n);
    const pools = Array.from({ length: n }, () => createDb(url!));
    const settled = await Promise.allSettled(pools.map(async ({ db: conn }) => {
      await barrier.sync();
      return openPageRankGated({ ...deps, db: conn }, domains, undefined, null);
    }));
    await Promise.all(pools.map((p) => p.close()));
    expect(settled.filter((r) => r.status === "rejected")).toHaveLength(0);
    for (const result of settled) {
      if (result.status === "fulfilled") {
        expect(domains.map(domain => result.value.get(domain))).toEqual([4.2, 4.2]);
      }
    }
    expect(calls).toBe(1);
    const [row] = await db.select().from(budgetReservations).where(eq(budgetReservations.idempotencyKey, key));
    expect(row?.status).toBe("completed");
    expect(row?.resultJson).toBeTruthy();
  });

  it("recovers an expired lease before provider dispatch", async () => {
    const key = `lease-rec|${randomBytes(4).toString("hex")}`;
    const first = await reserveBudgetReservation(deps, {
      idempotencyKey: key,
      scope: "job_ai",
      reservedUsd: 0.002,
      jobId: null,
    });
    expect(isBudgetReserveOwner(first)).toBe(true);
    const staleToken = (first as { kind: "owner"; leaseToken: string }).leaseToken;
    await db.execute(sql`
      update budget_reservations
      set lease_expires_at = now() - interval '2 minutes', provider_dispatched_at = null
      where idempotency_key = ${key}
    `);
    const second = await reserveBudgetReservation(deps, {
      idempotencyKey: key,
      scope: "job_ai",
      reservedUsd: 0.002,
      jobId: null,
    });
    expect(isBudgetReserveOwner(second)).toBe(true);
    const newToken = (second as { kind: "owner"; leaseToken: string }).leaseToken;
    expect(newToken).not.toBe(staleToken);
    expect(await finalizeBudgetReservation(deps, key, 0.002, staleToken)).toBe(false);
    expect(await finalizeBudgetReservation(deps, key, 0.001, newToken)).toBe(true);
  });

  it("blocks repeat provider call when dispatch outcome is uncertain", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async (input: string | URL) => {
      if (String(input).endsWith("/chat/completions")) { calls++; return new Response("x", { status: 500 }); }
      return new Response("{}");
    });
    const key = `uncertain|${randomBytes(4).toString("hex")}`;
    const owner = await beginPaidAiCall(deps, {
      purpose: "query_gen",
      jobId: null,
      webPluginResults: 0,
      fingerprint: "fp",
      idempotencyKey: key,
      marginalUsdFloor: 0.002,
    });
    expect(owner.owner).toBe(true);
    expect(await markBudgetReservationProviderDispatched(deps, key, owner.leaseToken)).toBe(true);
    await db.execute(sql`
      update budget_reservations set lease_expires_at = now() - interval '5 minutes' where idempotency_key = ${key}
    `);
    const duplicate = await beginPaidAiCall(deps, {
      purpose: "query_gen",
      jobId: null,
      webPluginResults: 0,
      fingerprint: "fp",
      idempotencyKey: key,
      marginalUsdFloor: 0.002,
    });
    expect(duplicate.inProgressDuplicate).toBe(true);
    await expect(chatJsonDetailed(deps, "query_gen", "sys", "body", {
      jobId: undefined,
      budgetIdempotencyKey: key,
    })).rejects.toThrow(/نامشخص|Provider|هم‌نام/);
    expect(calls).toBe(0);
    expect(await markBudgetReservationProviderDispatched(deps, key, owner.leaseToken)).toBe(false);
  });
});
