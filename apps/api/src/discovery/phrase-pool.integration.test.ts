/**
 * مخزن عبارت — اتمیک dequeue و single-flight batch روی DB آزمایشی (بدون LLM).
 */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { createDb } from "../db/client";
import { runMigrations } from "../db/migrate";
import { seed } from "../db/seed";
import { barterRequests, discoveryPhrasePools } from "../db/schema";
import { _testAcquireBatchLock, _testReleaseBatchLock, dequeuePhraseAtomic } from "./phrase-pool";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("phrase pool concurrency", () => {
  const { db, close } = createDb(url!);
  const deps = { db } as import("../context").AppDeps;
  let requestId: number;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
  });

  beforeEach(async () => {
    await db.execute(sql`truncate discovery_phrase_pools cascade`);
    await db.execute(sql`truncate barter_requests cascade`);
    const [req] = await db.insert(barterRequests).values({
      code: `BC-${randomBytes(4).toString("hex")}`,
      title: "تست مخزن عبارت",
      status: "open",
      kind: "purchase",
    }).returning({ id: barterRequests.id });
    requestId = req!.id;
  });

  afterAll(async () => { await close(); });

  it("migration 0065 table supports batch_seq and refill lock", async () => {
    const cacheKey = "k-mig";
    await db.insert(discoveryPhrasePools).values({
      requestId,
      cacheKey,
      phrases: [],
      batchSeq: 2,
      refillLockedAt: new Date(),
    });
    const [row] = await db.select().from(discoveryPhrasePools)
      .where(and(eq(discoveryPhrasePools.requestId, requestId), eq(discoveryPhrasePools.cacheKey, cacheKey)));
    expect(row?.batchSeq).toBe(2);
    expect(row?.refillLockedAt).toBeTruthy();
  });

  it("parallel dequeue returns distinct phrases and drains pool", async () => {
    const cacheKey = "k-deq";
    const phrases = [
      { text: "عبارت الف", origin: "ai" as const },
      { text: "عبارت ب", origin: "ai" as const },
      { text: "عبارت پ", origin: "ai" as const },
    ];
    await db.insert(discoveryPhrasePools).values({ requestId, cacheKey, phrases });
    const visible = ["نمایشی"];
    const out = await Promise.all([
      dequeuePhraseAtomic(deps, requestId, cacheKey, visible),
      dequeuePhraseAtomic(deps, requestId, cacheKey, visible),
      dequeuePhraseAtomic(deps, requestId, cacheKey, visible),
    ]);
    const taken = out.filter(Boolean).map((x) => x!.entry.text);
    expect(taken.sort()).toEqual(phrases.map((p) => p.text).sort());
    const [left] = await db.select({ phrases: discoveryPhrasePools.phrases }).from(discoveryPhrasePools)
      .where(and(eq(discoveryPhrasePools.requestId, requestId), eq(discoveryPhrasePools.cacheKey, cacheKey)));
    expect(left?.phrases).toEqual([]);
  });

  it("batch lock single-flights concurrent acquire", async () => {
    const cacheKey = "k-lock";
    await db.insert(discoveryPhrasePools).values({ requestId, cacheKey, phrases: [], batchSeq: 0 });
    const [a, b] = await Promise.all([
      _testAcquireBatchLock(deps, requestId, cacheKey),
      _testAcquireBatchLock(deps, requestId, cacheKey),
    ]);
    const winners = [a, b].filter((x): x is { batchSeq: number } => !!x && "batchSeq" in x);
    const busy = [a, b].filter((x): x is { busy: true } => !!x && "busy" in x);
    expect(winners).toHaveLength(1);
    expect(busy).toHaveLength(1);
    expect(winners[0]!.batchSeq).toBe(1);
    const [row] = await db.select({ batchSeq: discoveryPhrasePools.batchSeq }).from(discoveryPhrasePools)
      .where(and(eq(discoveryPhrasePools.requestId, requestId), eq(discoveryPhrasePools.cacheKey, cacheKey)));
    expect(row?.batchSeq).toBe(0);
    await _testReleaseBatchLock(deps, requestId, cacheKey);
    const again = await _testAcquireBatchLock(deps, requestId, cacheKey);
    expect(again).toEqual({ batchSeq: 1 });
    await _testReleaseBatchLock(deps, requestId, cacheKey);
  });
});