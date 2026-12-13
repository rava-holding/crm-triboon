import { and, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import type { AppDeps } from "../context";
import type { JobCostDetail } from "@triboon/shared";
import { aiUsage, discoveryJobs, searchUsage } from "../db/schema";
import { readSetting } from "../routes/settings";

const PRE_JOB_PURPOSES = ["query_gen", "clarify"] as const;
const LEGACY_PREJOB_BEFORE_MS = 15_000;
const LEGACY_PREJOB_AFTER_MS = 180_000;
/** وقتی هزینهٔ دلاری ثبت نشده؛ برای سقف بودجه حداقل فرض می‌شود تا صفر حساب نشود */
const UNKNOWN_TOKEN_USD_FLOOR = 0.000002;

/**
 * پرسش‌های query_gen/clarify را به job وصل می‌کند.
 * اولویت: شناسهٔ همان ردیف ai_usage (بدون اتکا به بازهٔ زمانی)؛ بعد fallback باریک برای دادهٔ قدیمی.
 */
export async function attachPreJobAiUsage(deps: AppDeps, jobId: number, requestId: number, recordIds?: number[]): Promise<number> {
  if (recordIds?.length) {
    const rows = await deps.db.update(aiUsage).set({ jobId }).where(and(
      inArray(aiUsage.id, recordIds),
      eq(aiUsage.requestId, requestId),
      isNull(aiUsage.jobId),
    )).returning({ id: aiUsage.id });
    return rows.length;
  }
  const [job] = await deps.db.select({ startedAt: discoveryJobs.startedAt }).from(discoveryJobs).where(eq(discoveryJobs.id, jobId));
  if (!job) return 0;
  const from = new Date(job.startedAt.getTime() - LEGACY_PREJOB_BEFORE_MS);
  const to = new Date(job.startedAt.getTime() + LEGACY_PREJOB_AFTER_MS);
  const rows = await deps.db
    .update(aiUsage)
    .set({ jobId })
    .where(and(
      eq(aiUsage.requestId, requestId),
      isNull(aiUsage.jobId),
      sql`${aiUsage.purpose} in (${sql.join(PRE_JOB_PURPOSES.map((p) => sql`${p}`), sql`, `)})`,
      gte(aiUsage.at, from),
      lte(aiUsage.at, to),
    ))
    .returning({ id: aiUsage.id });
  return rows.length;
}

export interface JobCostBreakdown extends JobCostDetail {
  /** برای سقف بودجه: فقط هزینهٔ ثبت‌شده (معتبر) + حداقل فرض برای توکن بدون قیمت */
  budgetAiUsd: number;
  displayUsd: number;
}

export async function jobCostBreakdown(deps: AppDeps, jobId: number): Promise<JobCostBreakdown> {
  const { db } = deps;
  const [known] = await db.select({ t: sql<string>`coalesce(sum(${aiUsage.costUsd}) filter (where ${aiUsage.costUsd}::numeric > 0), 0)::text` })
    .from(aiUsage).where(eq(aiUsage.jobId, jobId));
  const [unknown] = await db.select({
    tokens: sql<number>`coalesce(sum(${aiUsage.promptTokens} + ${aiUsage.completionTokens}) filter (where ${aiUsage.costUsd}::numeric = 0), 0)::int`,
    calls: sql<number>`count(*) filter (where ${aiUsage.costUsd}::numeric = 0 and (${aiUsage.promptTokens} + ${aiUsage.completionTokens}) > 0)::int`,
  }).from(aiUsage).where(eq(aiUsage.jobId, jobId));
  const purposeRows = await db.select({
    purpose: aiUsage.purpose,
    cost: sql<string>`coalesce(sum(${aiUsage.costUsd}) filter (where ${aiUsage.costUsd}::numeric > 0), 0)::text`,
  }).from(aiUsage).where(eq(aiUsage.jobId, jobId)).groupBy(aiUsage.purpose);
  const aiByPurpose: Record<string, number> = {};
  for (const r of purposeRows) aiByPurpose[r.purpose] = Number(r.cost ?? 0);

  const [search] = await db.select({
    credits: sql<string>`coalesce(sum(${searchUsage.credits}), 0)::text`,
  }).from(searchUsage).where(eq(searchUsage.jobId, jobId));
  const searchPurposeRows = await db.select({
    purpose: searchUsage.purpose,
    credits: sql<string>`coalesce(sum(${searchUsage.credits}), 0)::text`,
  }).from(searchUsage).where(eq(searchUsage.jobId, jobId)).groupBy(searchUsage.purpose);

  const [job] = await db.select({ estimate: discoveryJobs.estimate, startedAt: discoveryJobs.startedAt, finishedAt: discoveryJobs.finishedAt, requestId: discoveryJobs.requestId }).from(discoveryJobs).where(eq(discoveryJobs.id, jobId));
  const est = (job?.estimate as { usdTypical?: number } | null)?.usdTypical;
  const aiKnownUsd = Number(known?.t ?? 0);
  const aiUnknownTokens = unknown?.tokens ?? 0;
  const searchCredits = Number(search?.credits ?? 0);
  let searchCreditsDiscovery = 0;
  let searchCreditsDiscoveryBacklink = 0;
  let searchCreditsSeo = 0;
  let searchCreditsSeoInsights = 0;
  let searchCreditsEnrichmentOffpage = 0;
  for (const r of searchPurposeRows) {
    const c = Number(r.credits ?? 0);
    if (r.purpose === "discovery") searchCreditsDiscovery += c;
    else if (r.purpose === "discovery_backlink") searchCreditsDiscoveryBacklink += c;
    else if (r.purpose === "seo") searchCreditsSeo += c;
    else if (r.purpose === "seo_insights") searchCreditsSeoInsights += c;
    else if (r.purpose === "enrichment_offpage") searchCreditsEnrichmentOffpage += c;
  }
  const [cacheRow] = await db.select({
    n: sql<number>`count(*)::int`,
  }).from(searchUsage).where(and(eq(searchUsage.jobId, jobId), eq(searchUsage.cacheHit, true)));
  let searchUnattributedCredits = 0;
  if (job) {
    const end = job.finishedAt ?? new Date();
    const [unlinked] = await db.select({ c: sql<string>`coalesce(sum(${searchUsage.credits}), 0)::text` }).from(searchUsage).where(and(
      eq(searchUsage.requestId, job.requestId),
      isNull(searchUsage.jobId),
      gte(searchUsage.at, job.startedAt),
      lte(searchUsage.at, end),
      sql`${searchUsage.purpose} in ('discovery', 'discovery_backlink', 'seo', 'enrichment_offpage')`,
    ));
    searchUnattributedCredits = Number(unlinked?.c ?? 0);
  }
  const provider = String(await readSetting(db, "discovery.webSearchProvider"));
  const unknownUsdFloor = aiUnknownTokens > 0 ? aiUnknownTokens * UNKNOWN_TOKEN_USD_FLOOR : 0;
  return {
    aiKnownUsd,
    aiUnknownUsd: unknownUsdFloor,
    aiUnknownTokens,
    aiEstimatedUsd: est != null && Number.isFinite(est) ? est : null,
    searchCredits,
    searchCreditsDiscovery,
    searchCreditsDiscoveryBacklink,
    searchCreditsSeo,
    searchCreditsSeoInsights,
    searchCreditsEnrichmentOffpage,
    searchCacheHits: cacheRow?.n ?? 0,
    searchUnattributedCredits,
    searchProvider: provider === "none" ? null : provider,
    aiByPurpose,
    budgetAiUsd: aiKnownUsd + unknownUsdFloor,
    displayUsd: aiKnownUsd + unknownUsdFloor,
  };
}

/** مجموع هزینهٔ ثبت‌شده برای سقف بودجه (با حداقل فرض برای توکن‌های بدون قیمت). */
export async function jobSpendUsd(db: AppDeps["db"], jobId: number): Promise<number> {
  const [r] = await db.select({
    known: sql<string>`coalesce(sum(${aiUsage.costUsd}) filter (where ${aiUsage.costUsd}::numeric > 0), 0)::text`,
    unknownTok: sql<number>`coalesce(sum(${aiUsage.promptTokens} + ${aiUsage.completionTokens}) filter (where ${aiUsage.costUsd}::numeric = 0), 0)::int`,
  }).from(aiUsage).where(eq(aiUsage.jobId, jobId));
  const known = Number(r?.known ?? 0);
  const unknownTok = r?.unknownTok ?? 0;
  return known + unknownTok * UNKNOWN_TOKEN_USD_FLOOR;
}

/** جمع ai_known بر اساس purpose؛ برای بررسی اختلاف با cost_usd ذخیره‌شده (مثلاً job قدیمی بدون query_gen). */
export function sumPurposeBreakdown(byPurpose: Record<string, number>): number {
  return Object.values(byPurpose).reduce((a, b) => a + b, 0);
}