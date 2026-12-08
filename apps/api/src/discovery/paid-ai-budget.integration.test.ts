/**
 * رزرو اتمیک AI — DB ایزوله، بدون API پولی واقعی (fetch mock).
 */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { OPENROUTER_WEB_PLUGIN_USD_FLOOR, PAID_BUDGET_SETTING_KEYS } from "@triboon/shared";
import { activeProvider } from "../ai/providers";
import { chatJsonDetailed, chatJsonOnce } from "../ai/llm";
import { createDb } from "../db/client";
import { encryptSecret } from "../lib/secrets";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { barterRequests, budgetReservations, discoveryJobs } from "../db/schema";
import {
  beginPaidAiCall,
  budgetReservationOutcomeUncertain,
  buildAiCallIdempotencyKey,
  clearBudgetLedgerProbe,
  finalizeBudgetReservation,
  paidAiMarginalUsdFloor,
  releaseStaleBudgetReservations,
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

const okChat = (cost = 0.001) => Response.json({
  model: "x/m",
  choices: [{ message: { content: "{\"ok\":true}" } }],
  usage: { prompt_tokens: 10, completion_tokens: 5, cost },
});

describe.skipIf(!url)("paid AI budget reservation", () => {
  const { db, close } = createDb(url!);
  const deps = { db, secretKey: randomBytes(32), secureCookies: false } as import("../context").AppDeps;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    await db.execute(sql`
      insert into settings (key, value, secret_ciphertext) values
        (${"ai.openrouterApiKey"}, null, ${encryptSecret("sk-test", deps.secretKey)}),
        (${"ai.model"}, ${JSON.stringify("x/m")}::jsonb, null)
      on conflict (key) do update set
        value = excluded.value,
        secret_ciphertext = excluded.secret_ciphertext
    `);
    await upsertSetting(db, PAID_BUDGET_SETTING_KEYS.paidOperationsEnabled, true);
    await upsertSetting(db, PAID_BUDGET_SETTING_KEYS.usdPerSearchCredit, 0.002);
    await upsertSetting(db, PAID_BUDGET_SETTING_KEYS.dailySearchUsdCap, 50);
    await upsertSetting(db, "discovery.searchCreditCap", 0);
    clearBudgetLedgerProbe();
  });

  beforeEach(async () => {
    await db.execute(sql`truncate budget_reservations`);
    await db.execute(sql`truncate ai_usage cascade`);
    clearBudgetLedgerProbe();
    vi.unstubAllGlobals();
  });

  afterAll(async () => { await close(); });

  async function createJob(capUsd: number): Promise<number> {
    const [req] = await db.insert(barterRequests).values({
      code: `AI-${randomBytes(4).toString("hex")}`,
      title: "تست AI",
      status: "open",
      kind: "purchase",
    }).returning({ id: barterRequests.id });
    const [job] = await db.insert(discoveryJobs).values({
      requestId: req!.id,
      status: "running",
      query: "q",
      estimate: { usdMax: capUsd, acceptedUsd: capUsd },
    }).returning({ id: discoveryJobs.id });
    return job!.id;
  }

  it("buildAiCallIdempotencyKey is stable per fingerprint and differs across operations", () => {
    const base = { purpose: "query_gen", jobId: 1, requestId: 1, webPluginResults: 0 };
    const a = buildAiCallIdempotencyKey({ ...base, fingerprint: "same" });
    const b = buildAiCallIdempotencyKey({ ...base, fingerprint: "same" });
    const c = buildAiCallIdempotencyKey({ ...base, fingerprint: "other" });
    expect(a).toBe(b);
    expect(c).not.toBe(a);
    expect(buildAiCallIdempotencyKey({ ...base, explicit: "custom-key", fingerprint: "x" })).toBe("custom-key");
  });

  it("two concurrent AI reserves cannot exceed the job cap", async () => {
    const jobId = await createJob(0.004);
    const floor = 0.003;
    const results = await Promise.allSettled([
      beginPaidAiCall(deps, { purpose: "discovery_score", jobId, webPluginResults: 0, marginalUsdFloor: floor, fingerprint: "a" }),
      beginPaidAiCall(deps, { purpose: "discovery_score", jobId, webPluginResults: 0, marginalUsdFloor: floor, fingerprint: "b" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled" && (r as PromiseFulfilledResult<Awaited<ReturnType<typeof beginPaidAiCall>>>).value.owner)).toHaveLength(1);
    const reserved = await db.select().from(budgetReservations).where(and(
      eq(budgetReservations.jobId, jobId),
      eq(budgetReservations.status, "in_progress"),
    ));
    expect(reserved).toHaveLength(1);
  });

  it("retry with the same explicit idempotency key replays without a second reserve", async () => {
    const key = `retry|${randomBytes(5).toString("hex")}`;
    const jobId = await createJob(1);
    const meta = {
      purpose: "query_gen",
      jobId,
      webPluginResults: 0,
      idempotencyKey: key,
      fingerprint: "fp",
    };
    const first = await beginPaidAiCall(deps, meta);
    const second = await beginPaidAiCall(deps, meta);
    expect(first.owner).toBe(true);
    expect(second.replay).toBe(true);
    expect(await db.select().from(budgetReservations).where(eq(budgetReservations.idempotencyKey, key))).toHaveLength(1);
    await first.release();
  });

  it("two independent calls with different keys can both reserve", async () => {
    const jobId = await createJob(0.02);
    await beginPaidAiCall(deps, { purpose: "a", jobId, webPluginResults: 0, fingerprint: "one", marginalUsdFloor: 0.003 });
    await beginPaidAiCall(deps, { purpose: "b", jobId, webPluginResults: 0, fingerprint: "two", marginalUsdFloor: 0.003 });
    const rows = await db.select().from(budgetReservations).where(eq(budgetReservations.jobId, jobId));
    expect(rows.filter((r) => r.status === "in_progress")).toHaveLength(2);
  });

  it("definite provider HTTP failure after dispatch stays uncertain (not released, no retry)", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async (input: string | URL) => {
      if (String(input).endsWith("/chat/completions")) {
        calls++;
        return new Response("err", { status: 500 });
      }
      return new Response("{}");
    });
    const jobId = await createJob(1);
    const key = `prov-fail|${randomBytes(4).toString("hex")}`;
    await expect(chatJsonDetailed(deps, "query_gen", "sys", "{\"u\":1}", {
      jobId,
      budgetIdempotencyKey: key,
    })).rejects.toThrow();
    expect(calls).toBe(1);
    const [row] = await db.select().from(budgetReservations).where(eq(budgetReservations.jobId, jobId));
    expect(row?.status).toBe("in_progress");
    expect(row?.providerDispatchedAt).not.toBeNull();
    expect(budgetReservationOutcomeUncertain(row)).toBe(true);
    const staleReleased = await releaseStaleBudgetReservations(deps);
    const [afterStale] = await db.select().from(budgetReservations).where(eq(budgetReservations.idempotencyKey, key));
    expect(afterStale?.status).toBe("in_progress");
    expect(staleReleased).toBe(0);
    await expect(chatJsonDetailed(deps, "query_gen", "sys", "{\"u\":1}", {
      jobId,
      budgetIdempotencyKey: key,
    })).rejects.toThrow(/نامشخص|هم‌نام|Provider/);
    expect(calls).toBe(1);
  });

  it("closed budget blocks before provider (zero fetch)", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async () => { calls++; return okChat(); });
    const jobId = await createJob(0.000001);
    await expect(chatJsonDetailed(deps, "query_gen", "sys", "user-body", { jobId })).rejects.toThrow(/بودجه|سقف/);
    expect(calls).toBe(0);
  });

  it("web plugin uses a single job_ai reservation per logical call", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async (input: string | URL) => {
      if (String(input).endsWith("/chat/completions")) { calls++; return okChat(0.005); }
      return new Response("{}");
    });
    const jobId = await createJob(1);
    const key = `web|${randomBytes(4).toString("hex")}`;
    const marginal = paidAiMarginalUsdFloor(8);
    expect(marginal).toBe(OPENROUTER_WEB_PLUGIN_USD_FLOOR * 8);
    await chatJsonDetailed(deps, "ai_search", "sys", "{\"q\":1}", {
      jobId,
      plugins: [{ id: "web", max_results: 8 }],
      budgetIdempotencyKey: key,
      jsonMode: false,
    });
    expect(calls).toBe(1);
    const rows = await db.select().from(budgetReservations).where(eq(budgetReservations.jobId, jobId));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.scope).toBe("job_ai");
    expect(rows[0]!.status).toBe("completed");
    expect(Number(rows[0]!.spentUsd)).toBeCloseTo(0.005, 6);
  });

  it("20 concurrent identical AI keys produce exactly one provider fetch", async () => {
    const n = 20;
    let calls = 0;
    vi.stubGlobal("fetch", async (input: string | URL) => {
      if (String(input).endsWith("/chat/completions")) {
        calls++;
        await new Promise((r) => setTimeout(r, 80));
        return okChat(0.002);
      }
      return new Response("{}");
    });
    const jobId = await createJob(2);
    const key = `ai-barrier|${randomBytes(4).toString("hex")}`;
    const barrier = createBarrier(n);
    const pools = Array.from({ length: n }, () => createDb(url!));
    const baseDeps = { secretKey: deps.secretKey, secureCookies: false };
    const results = await Promise.allSettled(pools.map(async ({ db: conn }) => {
      await barrier.sync();
      return chatJsonDetailed({ ...baseDeps, db: conn } as import("../context").AppDeps, "query_gen", "sys", "{\"x\":1}", {
        jobId,
        budgetIdempotencyKey: key,
      });
    }));
    await Promise.all(pools.map((p) => p.close()));
    expect(calls).toBe(1);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);
    const rows = await db.select().from(budgetReservations).where(eq(budgetReservations.idempotencyKey, key));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe("completed");
    const finalized = await db.select().from(budgetReservations).where(eq(budgetReservations.status, "completed"));
    expect(finalized.filter((r) => r.idempotencyKey === key)).toHaveLength(1);
  });

  it("completed retry serves cached result without a second provider call", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async (input: string | URL) => {
      if (String(input).endsWith("/chat/completions")) { calls++; return okChat(0.003); }
      return new Response("{}");
    });
    const jobId = await createJob(1);
    const key = `completed|${randomBytes(4).toString("hex")}`;
    await chatJsonDetailed(deps, "query_gen", "sys", "{\"a\":1}", { jobId, budgetIdempotencyKey: key });
    await chatJsonDetailed(deps, "query_gen", "sys", "{\"a\":1}", { jobId, budgetIdempotencyKey: key });
    expect(calls).toBe(1);
  });

  it("timeout keeps reservation in_progress and blocks unsafe immediate retry", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async (input: string | URL) => {
      if (String(input).endsWith("/chat/completions")) {
        calls++;
        await new Promise((_r, reject) => {
          const err = new Error("timeout");
          err.name = "TimeoutError";
          reject(err);
        });
      }
      return okChat();
    });
    const jobId = await createJob(1);
    const key = `timeout|${randomBytes(4).toString("hex")}`;
    await expect(chatJsonDetailed(deps, "query_gen", "sys", "u", {
      jobId,
      budgetIdempotencyKey: key,
      timeoutMs: 5,
    })).rejects.toMatchObject({ timedOut: true });
    expect(calls).toBe(1);
    const [row] = await db.select().from(budgetReservations).where(eq(budgetReservations.idempotencyKey, key));
    expect(row?.status).toBe("in_progress");
    await expect(chatJsonDetailed(deps, "query_gen", "sys", "u", {
      jobId,
      budgetIdempotencyKey: key,
      timeoutMs: 5,
    })).rejects.toThrow(/هم‌نام|نامشخص/);
    expect(calls).toBe(1);
  });

  it("double finalize cannot charge twice", async () => {
    const key = `double-fin|${randomBytes(4).toString("hex")}`;
    const acq = await beginPaidAiCall(deps, {
      purpose: "p",
      jobId: await createJob(1),
      webPluginResults: 0,
      fingerprint: "x",
      idempotencyKey: key,
      marginalUsdFloor: 0.002,
    });
    expect(acq.owner).toBe(true);
    expect(await finalizeBudgetReservation(deps, key, 0.002, acq.leaseToken)).toBe(true);
    expect(await finalizeBudgetReservation(deps, key, 0.009, acq.leaseToken)).toBe(false);
    const [row] = await db.select().from(budgetReservations).where(eq(budgetReservations.idempotencyKey, key));
    expect(Number(row?.spentUsd)).toBeCloseTo(0.002, 6);
  });

  it("chatJsonOnce and chatJsonDetailed share idempotency without double reserve under concurrency", async () => {
    const provider = await activeProvider(deps);
    if (provider) return;
    let calls = 0;
    vi.stubGlobal("fetch", async (input: string | URL) => {
      if (String(input).endsWith("/chat/completions")) { calls++; return okChat(); }
      return new Response("{}");
    });
    const jobId = await createJob(1);
    const key = `once-det|${randomBytes(4).toString("hex")}`;
    const barrier = createBarrier(2);
    const [poolA, poolB] = [createDb(url!), createDb(url!)];
    await Promise.allSettled([
      (async () => {
        await barrier.sync();
        return chatJsonOnce({ ...deps, db: poolA.db }, "query_gen", "s", "u", { jobId, budgetIdempotencyKey: key });
      })(),
      (async () => {
        await barrier.sync();
        return chatJsonDetailed({ ...deps, db: poolB.db }, "query_gen", "s", "u", { jobId, budgetIdempotencyKey: key });
      })(),
    ]);
    await poolA.close();
    await poolB.close();
    expect(calls).toBe(1);
    const rows = await db.select().from(budgetReservations).where(eq(budgetReservations.idempotencyKey, key));
    expect(rows).toHaveLength(1);
  });
});