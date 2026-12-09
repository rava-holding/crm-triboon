import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { classifyQueryDimension, cleanDiscoveryQueries, DISCOVERY_MAX_QUERIES, isNearDuplicatePhrase, squashKey } from "@triboon/shared";
import type { AppDeps } from "../context";
import type { Db } from "../db/client";

type DbTx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type DbHandle = Db | DbTx;
import { aiConfig, chatJsonDetailed, pendingAiReservationUsd, queryModelOverride, spentTodayAllProvidersUsd } from "../ai/llm";
import { discoveryPhrasePools } from "../db/schema";
import { readSetting } from "../routes/settings";
import { loadNeed, packNeedForAi, type NeedContext } from "../scoring/need";
import { inferNeedSearchProfile, strategyHintForPrompt } from "./need-strategy";
import { loadRequestForQuery, type QueryPlan, type RequestForQuery } from "./queries";

export type PhrasePoolEntry = { text: string; origin: "ai" | "rule" };

const BATCH_CHUNK = 4;
const LOW_WATER = 3;
/**
 * تماس موفق query_gen در ۱۷٫۸ ثانیه برگشت؛ company_profile روی همین مدل تا ۵۸ ثانیه.
 * سقف ۶۰ ثانیه بدنه را قبل از رسیدن قطع کرد (۶۰۰۳۲ms، صفر توکن). سقف ۹۰ ثانیه فقط مهلت انتظار است.
 */
const BATCH_TIMEOUT_MS = 90_000;
/** خروجی موفقِ چهارعبارتی ۵۶۴ توکن بود. سقف کمی بالاتر است تا قطع نشود، ولی تکمیل نامحدود بودجه را رد نکند. */
const BATCH_MAX_COMPLETION = 900;
/** اگر ماندهٔ سقف روزانه از این کمتر باشد، تماس تازه شروع نمی‌شود. */
const BATCH_USD_GUARD = 0.02;
const REFILL_LOCK_STALE_MS = 5 * 60_000;

function batchSystem(count: number): string {
  return `You generate Persian B2B supplier search phrases for Iranian trade discovery (manufacturers, importers, wholesalers, distributors, brand agents — not consumer shopping).

Reply JSON only: {"queries":["…",…],"specific":true}
Output exactly ${count} phrases in queries.
Rules:
- Diverse intents: core product wording, manufacturer, importer, wholesale, organisational B2B, specialized retailer, distribution — only roles that fit THIS need.
- Natural Persian; English brand/model terms when standard in Iran.
- Respect title, products, constraints; do not drift to adjacent product families.
- No near-duplicates, empty strings, or generic spam ("فروشگاه اینترنتی" alone).
- Honour searchProfile and strategyHint in the user JSON.
- If existingQueries is present, every new phrase must differ in meaning (not a paraphrase).
- Do not suggest installment buying (اقساط) or used, refurbished, or second-hand goods unless the need text explicitly asks for them.`;
}

const OFF_NEED_PHRASE = /اقساط|کارکرده|دست‌دوم|دست دوم|استوک/;

/** عبارت اقساط یا کالای کارکرده فقط وقتی نیاز خودش همان را خواسته باشد. */
export function phraseFitsNeed(text: string, needText: string): boolean {
  if (!OFF_NEED_PHRASE.test(text)) return true;
  return OFF_NEED_PHRASE.test(needText);
}

export type PhraseBatchFailure = "stuck_prior" | "dispatched_uncertain" | "pre_dispatch";

/** شکست قبل از fetch دوباره همان کلید را مجاز می‌کند؛ بعد از dispatch یا رزرو نامشخص هرگز. */
export function phraseBatchFailureOutcome(message: string): PhraseBatchFailure {
  if (/نامشخص|هم‌نام|کش‌شده|رزرو هم‌نام|فراخوانی مجدد متوقف|بدون محافظت/.test(message)) return "stuck_prior";
  if (/سقف|بودجه|وارد نشده|no_ai_config/.test(message)) return "pre_dispatch";
  return "dispatched_uncertain";
}

export function hiddenPoolCap(visiblePhraseCount: number): number {
  return Math.max(0, DISCOVERY_MAX_QUERIES - Math.max(0, visiblePhraseCount));
}

/** ماندهٔ سقف روزانه برای یک batch تازه کافی نیست. cap صفر یعنی سقف روزانه خاموش است. */
export function phraseBatchWouldExceedDailyCap(spentUsd: number, pendingUsd: number, capUsd: number, guardUsd = BATCH_USD_GUARD): boolean {
  if (!(capUsd > 0)) return false;
  return spentUsd + pendingUsd + guardUsd >= capUsd - 1e-9;
}

/**
 * پیشنهاد اولیه: اول عبارت استفاده‌نشدهٔ مخزن، بعد در صورت کمبود قالب قاعده‌ای.
 * منبع فقط وقتی ai است که هیچ عبارت قاعده‌ای در فهرست نمانده باشد.
 */
export function composeInitialPhraseList(
  entries: PhrasePoolEntry[],
  rulePhrases: string[],
  count: number,
): { queries: string[]; source: "ai" | "rule" } {
  const cap = Math.max(0, Math.min(count, DISCOVERY_MAX_QUERIES));
  const unused = filterUnusedPool(entries, []);
  const fromPool: string[] = [];
  for (let i = unused.length - 1; i >= 0 && fromPool.length < cap; i--) {
    const t = unused[i].text;
    if (fromPool.some((p) => squashKey(p) === squashKey(t) || isNearDuplicatePhrase(p, t))) continue;
    fromPool.push(t);
  }
  const rules = cleanDiscoveryQueries(rulePhrases, cap).filter((q) => !fromPool.some((p) => squashKey(p) === squashKey(q) || isNearDuplicatePhrase(p, q)));
  const queries = cleanDiscoveryQueries([...fromPool, ...rules], cap);
  const onlyPool = queries.length > 0 && queries.every((q) => fromPool.some((p) => squashKey(p) === squashKey(q)));
  return { queries, source: onlyPool ? "ai" : "rule" };
}

/** هویت نیاز — بدون وابستگی به لیست متغیر عبارت‌های UI */
export function phrasePoolNeedCacheKey(
  need: NeedContext,
  opts: { enhancedQueryGen: boolean; queryModel: string | null },
): string {
  const body = JSON.stringify({
    title: need.title.trim(),
    kind: need.kind ?? "",
    purpose: need.purposeKey ?? "",
    products: need.products.map((p) => p.name).sort(),
    category: need.category?.path ?? "",
    categoryExplicit: need.categoryExplicit,
    brief: need.brief.map((b) => `${b.question}:${b.answer}`).sort(),
    descriptionHead: (need.description ?? "").slice(0, 400),
    enhanced: opts.enhancedQueryGen,
    model: opts.queryModel ?? "",
  });
  return createHash("sha256").update(body).digest("hex").slice(0, 40);
}

export function filterUnusedPool(pool: PhrasePoolEntry[], visibleExisting: string[]): PhrasePoolEntry[] {
  const keys = new Set(visibleExisting.map((q) => squashKey(q.trim())).filter(Boolean));
  return pool.filter((e) => {
    const t = e.text.trim();
    if (!t) return false;
    if (keys.has(squashKey(t))) return false;
    return !visibleExisting.some((x) => isNearDuplicatePhrase(t, x));
  });
}

function trimPoolToCap(pool: PhrasePoolEntry[], visibleCount: number): PhrasePoolEntry[] {
  return pool.slice(0, hiddenPoolCap(visibleCount));
}

async function ensurePoolRow(tx: DbHandle, requestId: number, cacheKey: string) {
  await tx.insert(discoveryPhrasePools).values({
    requestId, cacheKey, phrases: [], batchSeq: 0,
  }).onConflictDoNothing();
}

type PoolRow = { phrases: PhrasePoolEntry[]; model: string | null; batchSeq: number; refillLockedAt: Date | null };

async function readPoolForUpdate(tx: DbHandle, requestId: number, cacheKey: string): Promise<PoolRow | null> {
  const [row] = await tx.select({
    phrases: discoveryPhrasePools.phrases,
    model: discoveryPhrasePools.model,
    batchSeq: discoveryPhrasePools.batchSeq,
    refillLockedAt: discoveryPhrasePools.refillLockedAt,
  }).from(discoveryPhrasePools)
    .where(and(eq(discoveryPhrasePools.requestId, requestId), eq(discoveryPhrasePools.cacheKey, cacheKey)))
    .for("update");
  if (!row) return null;
  return {
    phrases: row.phrases ?? [],
    model: row.model,
    batchSeq: row.batchSeq,
    refillLockedAt: row.refillLockedAt,
  };
}

/** pop یک عبارت — اتمیک (چند تب / کلیک سریع) */
export async function dequeuePhraseAtomic(
  deps: AppDeps,
  requestId: number,
  cacheKey: string,
  visibleExisting: string[],
): Promise<{ entry: PhrasePoolEntry; model: string | null } | null> {
  const visible = cleanDiscoveryQueries(visibleExisting);
  return deps.db.transaction(async (tx) => {
    await ensurePoolRow(tx, requestId, cacheKey);
    const row = await readPoolForUpdate(tx, requestId, cacheKey);
    if (!row) return null;
    const trimmed = trimPoolToCap(row.phrases, visible.length);
    const unused = filterUnusedPool(trimmed, visible);
    if (!unused.length) return null;
    const take = unused[0]!;
    const takeKey = squashKey(take.text);
    const remaining = trimmed.filter((e) => squashKey(e.text) !== takeKey);
    await tx.update(discoveryPhrasePools).set({
      phrases: remaining,
      updatedAt: new Date(),
    }).where(and(eq(discoveryPhrasePools.requestId, requestId), eq(discoveryPhrasePools.cacheKey, cacheKey)));
    return { entry: take, model: row.model };
  });
}

async function acquireBatchLock(
  deps: AppDeps,
  requestId: number,
  cacheKey: string,
): Promise<{ batchSeq: number } | { busy: true } | null> {
  return deps.db.transaction(async (tx) => {
    await ensurePoolRow(tx, requestId, cacheKey);
    const row = await readPoolForUpdate(tx, requestId, cacheKey);
    if (!row) return null;
    const stale = !row.refillLockedAt || Date.now() - row.refillLockedAt.getTime() > REFILL_LOCK_STALE_MS;
    if (row.refillLockedAt && !stale) return { busy: true };
    const batchSeq = row.batchSeq + 1;
    await tx.update(discoveryPhrasePools).set({
      refillLockedAt: new Date(),
      updatedAt: new Date(),
    }).where(and(eq(discoveryPhrasePools.requestId, requestId), eq(discoveryPhrasePools.cacheKey, cacheKey)));
    return { batchSeq };
  });
}

async function releaseBatchLock(deps: AppDeps, requestId: number, cacheKey: string) {
  await deps.db.update(discoveryPhrasePools).set({
    refillLockedAt: null,
    updatedAt: new Date(),
  }).where(and(eq(discoveryPhrasePools.requestId, requestId), eq(discoveryPhrasePools.cacheKey, cacheKey)));
}

async function mergeBatchIntoPool(
  deps: AppDeps,
  requestId: number,
  cacheKey: string,
  visible: string[],
  added: PhrasePoolEntry[],
  model: string | null,
) {
  await deps.db.transaction(async (tx) => {
    const row = await readPoolForUpdate(tx, requestId, cacheKey);
    const prev = row?.phrases ?? [];
    const known = new Set([...visible, ...prev.map((p) => p.text)].map((t) => squashKey(t.trim())).filter(Boolean));
    const next = [...prev];
    for (const e of added) {
      const t = e.text.trim();
      if (!t || known.has(squashKey(t))) continue;
      if (visible.some((x) => isNearDuplicatePhrase(t, x))) continue;
      if (next.some((x) => squashKey(x.text) === squashKey(t))) continue;
      next.push(e);
      known.add(squashKey(t));
    }
    const capped = trimPoolToCap(next, visible.length);
    await tx.update(discoveryPhrasePools).set({
      phrases: capped,
      model: model ?? row?.model ?? null,
      updatedAt: new Date(),
    }).where(and(eq(discoveryPhrasePools.requestId, requestId), eq(discoveryPhrasePools.cacheKey, cacheKey)));
  });
}

/** seq مصرف‌شده دیگر برای تماس تازه استفاده نمی‌شود. رزرو dispatch‌شده دوباره فرستاده نمی‌شود. */
async function commitBatchSeq(deps: AppDeps, requestId: number, cacheKey: string, batchSeq: number) {
  await deps.db.update(discoveryPhrasePools).set({
    batchSeq,
    updatedAt: new Date(),
  }).where(and(eq(discoveryPhrasePools.requestId, requestId), eq(discoveryPhrasePools.cacheKey, cacheKey)));
}

async function runOneBatch(
  deps: AppDeps,
  requestId: number,
  r: RequestForQuery,
  need: NeedContext,
  visible: string[],
  cacheKey: string,
  batchSeq: number,
  opts: { model?: string; jobId?: number },
): Promise<{ ok: boolean; reasonDetail?: string; outcome?: PhraseBatchFailure }> {
  const cfg = await aiConfig(deps);
  if (!cfg) return { ok: false, reasonDetail: "no_ai_config", outcome: "pre_dispatch" };
  const capUsd = Number(await readSetting(deps.db, "ai.dailyCostCapUsd"));
  const spent = await spentTodayAllProvidersUsd(deps.db);
  const pending = await pendingAiReservationUsd(deps.db);
  if (phraseBatchWouldExceedDailyCap(spent, pending, capUsd)) {
    return { ok: false, reasonDetail: "سقف هزینهٔ روزانهٔ هوش مصنوعی پر شده است", outcome: "pre_dispatch" };
  }
  const model = opts.model ?? (await queryModelOverride(deps)) ?? cfg.model;
  const profile = inferNeedSearchProfile(r, r.purpose);
  const row = await deps.db.select({ phrases: discoveryPhrasePools.phrases }).from(discoveryPhrasePools)
    .where(and(eq(discoveryPhrasePools.requestId, requestId), eq(discoveryPhrasePools.cacheKey, cacheKey)));
  const inPool = row[0]?.phrases ?? [];
  const cap = hiddenPoolCap(visible.length);
  if (inPool.length >= cap) return { ok: true };
  const chunk = Math.min(BATCH_CHUNK, cap - inPool.length);
  const existingForAi = cleanDiscoveryQueries([...visible, ...inPool.map((p) => p.text)]);
  const userPayload = {
    ...packNeedForAi(need),
    searchProfile: profile,
    strategyHint: strategyHintForPrompt(profile),
    targetCount: chunk,
    existingQueries: existingForAi,
  };
  const t0 = Date.now();
  try {
    const { reply, usage } = await chatJsonDetailed(deps, "query_gen", batchSystem(chunk), JSON.stringify(userPayload), {
      requestId,
      jobId: opts.jobId,
      timeoutMs: BATCH_TIMEOUT_MS,
      maxCompletionTokens: BATCH_MAX_COMPLETION,
      model,
      budgetIdempotencyKey: `ai|query_gen|batch|r${requestId}|${cacheKey}|b${batchSeq}`,
    });
    const out = reply as { queries?: unknown };
    const rawList = Array.isArray(out.queries) ? out.queries.filter((q): q is string => typeof q === "string") : [];
    const needText = `${need.title} ${need.description ?? ""} ${need.products.map((p) => p.name).join(" ")}`;
    const fresh = cleanDiscoveryQueries(rawList, chunk + 4).filter((text) => phraseFitsNeed(text, needText));
    const entries: PhrasePoolEntry[] = fresh.map((text) => ({ text, origin: "ai" as const }));
    await mergeBatchIntoPool(deps, requestId, cacheKey, visible, entries, usage.model || model);
    await commitBatchSeq(deps, requestId, cacheKey, batchSeq);
    return { ok: true };
  } catch (e) {
    const why = e instanceof Error ? e.message : "batch_failed";
    const outcome = phraseBatchFailureOutcome(why);
    return { ok: false, outcome, reasonDetail: `${why} | elapsedMs=${Date.now() - t0} | b=${batchSeq}` };
  }
}

export type WarmPoolResult = {
  complete: boolean;
  running?: boolean;
  poolSize: number;
  target: number;
  lowWater?: boolean;
  /** شکست بعد از dispatch یا رزرو نامشخص؛ همان کلید دوباره فرستاده نمی‌شود */
  batchHalted?: boolean;
};

/** حداکثر گام warm در یک نشست مودال (≈۴۳/۱۰ + حاشیه؛ جلوگیری از حلقهٔ بی‌پایان) */
export const PHRASE_POOL_MAX_WARM_STEPS = 8;

/** یک گام پر کردن مخزن — برای حلقهٔ warm پس‌زمینه (بدون Promise رهاشده در سرور) */
export async function warmPhrasePoolStep(
  deps: AppDeps,
  requestId: number,
  visibleExisting: string[],
  opts: { model?: string; jobId?: number } = {},
): Promise<WarmPoolResult> {
  const visible = cleanDiscoveryQueries(visibleExisting);
  const target = hiddenPoolCap(visible.length);
  const r = await loadRequestForQuery(deps, requestId);
  if (!r) return { complete: true, poolSize: 0, target };
  const need = await loadNeed(deps.db, requestId);
  const enhancedQ = (await readSetting(deps.db, "discovery.enhancedQueryGen")) === true;
  const queryModel = opts.model ?? (await queryModelOverride(deps)) ?? null;
  const cacheKey = phrasePoolNeedCacheKey(need, { enhancedQueryGen: enhancedQ, queryModel });

  const [snap] = await deps.db.select({ phrases: discoveryPhrasePools.phrases }).from(discoveryPhrasePools)
    .where(and(eq(discoveryPhrasePools.requestId, requestId), eq(discoveryPhrasePools.cacheKey, cacheKey)));
  const poolSize = snap?.phrases?.length ?? 0;
  if (poolSize >= target) {
    return { complete: true, poolSize, target, lowWater: filterUnusedPool(snap?.phrases ?? [], visible).length < LOW_WATER };
  }

  const lock = await acquireBatchLock(deps, requestId, cacheKey);
  if (!lock) return { complete: poolSize >= target, poolSize, target };
  if ("busy" in lock) return { complete: false, running: true, poolSize, target };

  try {
    let seq = lock.batchSeq;
    let batch = await runOneBatch(deps, requestId, r, need, visible, cacheKey, seq, opts);
    // کلید قبلی dispatch شده و نتیجه ندارد؛ همان درخواست فرستاده نمی‌شود. یک کلید تازه، فقط یک بار.
    if (!batch.ok && batch.outcome === "stuck_prior") {
      await commitBatchSeq(deps, requestId, cacheKey, seq);
      seq += 1;
      batch = await runOneBatch(deps, requestId, r, need, visible, cacheKey, seq, opts);
    }
    if (!batch.ok && (batch.outcome === "dispatched_uncertain" || batch.outcome === "stuck_prior")) {
      await commitBatchSeq(deps, requestId, cacheKey, seq);
    }
    const [after] = await deps.db.select({ phrases: discoveryPhrasePools.phrases }).from(discoveryPhrasePools)
      .where(and(eq(discoveryPhrasePools.requestId, requestId), eq(discoveryPhrasePools.cacheKey, cacheKey)));
    const size = after?.phrases?.length ?? poolSize;
    const halted = !batch.ok && batch.outcome !== "pre_dispatch";
    const complete = size >= target || !batch.ok;
    const unused = filterUnusedPool(after?.phrases ?? [], visible).length;
    return {
      complete,
      poolSize: size,
      target,
      lowWater: unused < LOW_WATER,
      batchHalted: halted || undefined,
      ...(batch.ok ? {} : { running: false }),
    };
  } finally {
    await releaseBatchLock(deps, requestId, cacheKey);
  }
}

/** خواندن مخزن بدون تماس Provider و بدون حذف عبارت. */
export async function unusedPoolEntries(
  deps: AppDeps,
  requestId: number,
  visibleExisting: string[],
  opts: { model?: string } = {},
): Promise<{ entries: PhrasePoolEntry[]; model: string | null }> {
  const visible = cleanDiscoveryQueries(visibleExisting);
  const need = await loadNeed(deps.db, requestId);
  const enhancedQ = (await readSetting(deps.db, "discovery.enhancedQueryGen")) === true;
  const queryModel = opts.model ?? (await queryModelOverride(deps)) ?? null;
  const cacheKey = phrasePoolNeedCacheKey(need, { enhancedQueryGen: enhancedQ, queryModel });
  const [snap] = await deps.db.select({ phrases: discoveryPhrasePools.phrases, model: discoveryPhrasePools.model }).from(discoveryPhrasePools)
    .where(and(eq(discoveryPhrasePools.requestId, requestId), eq(discoveryPhrasePools.cacheKey, cacheKey)));
  return { entries: filterUnusedPool(snap?.phrases ?? [], visible), model: snap?.model ?? null };
}

export async function readPoolStats(
  deps: AppDeps,
  requestId: number,
  visibleExisting: string[],
  opts: { model?: string } = {},
): Promise<WarmPoolResult> {
  const visible = cleanDiscoveryQueries(visibleExisting);
  const need = await loadNeed(deps.db, requestId);
  const enhancedQ = (await readSetting(deps.db, "discovery.enhancedQueryGen")) === true;
  const queryModel = opts.model ?? (await queryModelOverride(deps)) ?? null;
  const cacheKey = phrasePoolNeedCacheKey(need, { enhancedQueryGen: enhancedQ, queryModel });
  const [snap] = await deps.db.select({ phrases: discoveryPhrasePools.phrases }).from(discoveryPhrasePools)
    .where(and(eq(discoveryPhrasePools.requestId, requestId), eq(discoveryPhrasePools.cacheKey, cacheKey)));
  const pool = snap?.phrases ?? [];
  const target = hiddenPoolCap(visible.length);
  return {
    complete: pool.length >= target,
    poolSize: pool.length,
    target,
    lowWater: filterUnusedPool(pool, visible).length < LOW_WATER,
  };
}

/** یک عبارت از مخزن؛ در صورت خالی بودن یک گام warm هم‌زمان */
export async function appendOneFromPool(
  deps: AppDeps,
  requestId: number,
  _r: RequestForQuery,
  existingInput: string[],
  opts: { model?: string; jobId?: number; need?: NeedContext; nonce?: string } = {},
): Promise<QueryPlan> {
  const visible = cleanDiscoveryQueries(existingInput);
  const need = opts.need ?? await loadNeed(deps.db, requestId);
  const enhancedQ = (await readSetting(deps.db, "discovery.enhancedQueryGen")) === true;
  const queryModel = opts.model ?? (await queryModelOverride(deps)) ?? null;
  const cacheKey = phrasePoolNeedCacheKey(need, { enhancedQueryGen: enhancedQ, queryModel });

  let popped = await dequeuePhraseAtomic(deps, requestId, cacheKey, visible);
  if (!popped) {
    const [lockRow] = await deps.db.select({ refillLockedAt: discoveryPhrasePools.refillLockedAt }).from(discoveryPhrasePools)
      .where(and(eq(discoveryPhrasePools.requestId, requestId), eq(discoveryPhrasePools.cacheKey, cacheKey)));
    const busy = !!lockRow?.refillLockedAt && Date.now() - lockRow.refillLockedAt.getTime() < REFILL_LOCK_STALE_MS;
    if (busy) {
      return {
        queries: visible,
        dimensions: visible.map(classifyQueryDimension),
        specific: true,
        reason: "عبارت‌ها در حال آماده‌سازی‌اند؛ چند ثانیه بعد دوباره یک عبارت اضافه می‌شود.",
        reasonDetail: "pool_refill",
        source: "rule",
        added: [],
      };
    }
    const warm = await warmPhrasePoolStep(deps, requestId, visible, { model: opts.model, jobId: opts.jobId });
    if (!warm.running) popped = await dequeuePhraseAtomic(deps, requestId, cacheKey, visible);
  }

  if (!popped) {
    return {
      queries: visible,
      dimensions: visible.map(classifyQueryDimension),
      specific: true,
      reason: "ساخت عبارت با AI الان انجام نشد؛ دوباره تلاش کنید یا دستی بنویسید.",
      reasonDetail: "pool_dequeue_empty",
      source: "rule",
      added: [],
    };
  }

  const phrase = popped.entry.text.trim();
  const queries = cleanDiscoveryQueries([...visible, phrase]);
  const added = queries.length > visible.length ? [phrase] : [];

  return {
    queries,
    dimensions: queries.map(classifyQueryDimension),
    specific: true,
    reason: null,
    source: popped.entry.origin === "ai" ? "ai" : "rule",
    model: popped.model ?? undefined,
    added,
  };
}

export const _testFilterUnused = filterUnusedPool;
export const _testNeedCacheKey = phrasePoolNeedCacheKey;
export const _testHiddenCap = hiddenPoolCap;
/** @internal integration tests — single-flight batch lock */
export const _testAcquireBatchLock = acquireBatchLock;
export const _testReleaseBatchLock = releaseBatchLock;