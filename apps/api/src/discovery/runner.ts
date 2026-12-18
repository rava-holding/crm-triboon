import { scoreOffpage } from "./offpage-score";
import { kickOffpage } from "./offpage-worker";
import { createOfferVerifier } from "./offer-verification";
import { uniqueWebQueries } from "./query-phrases";
import { relevantOffer } from "./commercial";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { AppDeps } from "../context";
import { companyProfiles, discoveryCandidates, discoveryJobs, discoverySourceRuns, leads, seoChecks, siteTexts, suppliers } from "../db/schema";
import { getCrmAdapter } from "../integrations/crm";
import { readSetting } from "../routes/settings";
import { searchWeb, hitsToShops, discoveryWebSearchSupportsPagination, isSearchCreditExhaustedError } from "./websearch";
import { reachSearchGated } from "./reach-gated";
import { isForeignDomain, isMarketplace, searchEmalls, searchGenericPage, searchTorob, type FoundShop } from "./sources";
import { catalogKey, supplierBrand, aiCriteria, applyOverrides, discoveryEnrichPoolCap, discoveryInsightsTargetCap, discoveryOffpageInlineTargetRatio, discoveryOffpageInlineWaitMs, discoveryRunPledgeBullets, discoverySeoCheckTopForScoring, discoverySeoStageBudgetMs, discoverySeoStageOutcome, emptyDiscoveryRejectStats, formatDiscoverySeoStageDetail, isSmartDiscoveryAnalysisMode, needsSiteText, normalizeDiscoveryCandidateName, offpageSummary, parseSeoDiscoveryScoreWeights, prioritizeForSupplementalAnalysis, resolveDiscoverySeoSupplementFlags, resolveJobBudgetCapUsd, discoveryAllowsAutomaticSeo, sanitizeConfig, scoreCandidate, SCORING_ENGINE_VERSION, SEO_DISCOVERY_WEIGHT_SETTING_KEY, SEO_INSIGHT_TRACKS, stampScoringV3DiscoveryRun, effectiveSeoDiscoveryWeights, shouldRejectDiscoveryCandidate, type DiscoveryAnalysisExecution, type DiscoveryRejectStats, type DiscoverySeoPassSnapshot, type ScoringOverrides, type SeoInsightTrackId, faNum, formatJobSearchCredits } from "@triboon/shared";
import { attachScoreEngineV3ForRanked, isScoringEngineV3Enabled } from "../scoring/attach-score-engine-v3";
import { loadProfile } from "../scoring/profiles";
import { aiConfig, queryModelOverride } from "../ai/llm";
import { isProviderCircuitOpen, providerCircuitReason } from "../ai/provider-circuit";
import { providerModel } from "../ai/providers";
import { searchWithAiModel } from "./aisearch";
import { blockedSearchModels } from "./availability";
import { ProgressTracker } from "./progress";
import { MARKETPLACE_QUERIES, cleanQueries, loadRequestForQuery, mergeComplementQueries, resolveQueries, suggestQueries } from "./queries";
import { maybeExpandSavedBuyQueries } from "./expand-queries";
import { augmentQueriesForProfile, inferNeedSearchProfile } from "./need-strategy";
import { buildQueryUsagePlan, flattenReachSearches, formatGoogleSearchPhrase, pickAiSearchQueries, pickMarketplaceQueries } from "./query-phrases";
import { discoveryUserMessage } from "./discovery-errors";
import { type NeedContext } from "../scoring/need";
import { resolveJobNeed } from "../scoring/need-snapshot";
import { enrichManyNow, enrichSavedCandidatesForJob, loadProfileNames } from "./enrich";
import { collectInternalCandidates, INTERNAL_MAX } from "./history";
import { inferRequestProducts } from "../catalog/suggest";
import { attachSeoFacts } from "../scoring/seo";
import { createJobSearchDedupe } from "./job-search-dedupe";
import { patchRankedFacts, runPostRankSeoSupplement } from "./seo-post-rank";
import { runFreeFinalistChecks } from "./free-finalist-checks";
import { mapPool } from "./map-pool";
import { freezeAnalysisExecutionOnConfig, isAnalysisExecutionFrozen } from "./analysis-run-snapshot";
import { attachAiAnswers, attachSiteText, buildFacts, rankAll, type RawCandidate } from "../scoring/rank";
import { qualifyWebBatch } from "./qualify-web-batch";
import { discoveryScoreOnSavedSliceAfterInsert } from "./saved-slice-discovery-score";
import { filterRankedForPartialSaveAdmission, filterRankedForSmartAdmission, filterRankedForV2Admission } from "./v2-qualify-admission";
import { sortRankedForFinalistAdmission } from "../scoring/ranking";
import { applyPhase3Facts, sortByWeakEvidence } from "./supplier-evidence";
import { heartbeatMs, claimNextJob, enqueueJob, reclaimStaleJobs, type DiscoveryJob } from "./queue";
export { enqueueJob, requestCancel } from "./queue";
import { jobCostBreakdown, jobSpendUsd } from "./job-cost";
import { aiSearchPerCallFromEstimate, isDiscoveryJobBudgetError, jobWouldExceedBudgetCap, paidAiMarginalUsdFloor } from "./paid-budget-hub";
import { countQuotaDiscoveryCandidates, loadKnownDomainsForRequest } from "./known";
import { countSuccessfulSearchGroups, discoverySourceBucket, uniqueDiscoverySourceBuckets } from "./search-source-metrics";
import {
  analysisExecutionClampPaidSeo,
  discoveryScoreWallMs,
  effectivePreScoreCapV2,
  isDiscoveryPipelineV2,
  shouldSkipAiSearchForQuota,
  siteFetchEnabled,
} from "./pipeline-v2";
import { mergeDiscoveryRankedFactsForDbRefresh } from "./discovery-facts-merge";
import { queueEnrichmentForDiscoveryJob } from "./candidate-enrichment/queue-after-discovery";
import {
  evaluateSoftDeadline,
  JobSoftDeadline,
  jobDeadlineHardCapMs,
  jobDeadlineSoftMs,
  PROFESSIONAL_JOB_DEADLINE_HARD_CAP_MS,
  PROFESSIONAL_JOB_DEADLINE_SOFT_MS,
  progressSnapshotForDeadline,
} from "./soft-deadline";
import {
  applyRankedFreshYields,
  applySavedYields,
  complementCapForQuota,
  effectivePreScoreCap,
  paginationPageKey,
  pickNextGooglePagination,
  STALE_YIELD_ROUNDS_BEFORE_STOP,
  hasTimeForSupplementRound,
  initPhraseYields,
  marginalAiBreachesBudget,
  markMainSearchTried,
  pickNextSupplementPhrase,
  serializeAdaptiveCheckpoint,
  significantShortage,
  stopMessageFa,
  type AdaptiveCheckpoint,
  type AdaptiveStopCode,
} from "./adaptive";

export { JobConflict } from "./queue";

/** حداکثر زمان یک کشف خودکار؛ بعد از آن کار متوقف و «ناموفق» می‌شود تا دکمهٔ کشف قفل نماند. */
export const JOB_DEADLINE_MS = 8 * 60_000;
export const jobDeadlineMs = () => Number(process.env.JOB_DEADLINE_MS ?? JOB_DEADLINE_MS);
/** مهلت هر منبع؛ منبع کند فقط خودش قطع می‌شود و بقیه ادامه می‌دهند */
// در تست با DISCOVERY_SOURCE_MS کوتاه می‌شود
const sourceDeadlineMs = () => Number(process.env.DISCOVERY_SOURCE_MS ?? 3 * 60_000);

/** هر نمونهٔ سرور حداکثر این‌قدر کشف را هم‌زمان اجرا می‌کند */
const MAX_LOCAL_JOBS = 2;
/** بودجهٔ سخت: اگر هزینهٔ واقعی از سقف تأییدشده (acceptedUsd) یا برآورد گذشت، مرحله‌های هوشمند باقی‌مانده اجرا نمی‌شوند */

export class JobStopped extends Error { constructor(message: string, readonly cancelled: boolean) { super(message); } }
/** کارهایی که همین فرایند دارد؛ فقط برای لغوِ فوری (لغو بین نمونه‌ها از راه ستون cancel_requested می‌رسد) */
const owned = new Map<number, AbortController>();
/** پیشرفت زندهٔ کشف‌های در حال اجرای همین فرایند؛ برای ثبت شکست مرحله هنگام خطا */
const trackers = new Map<number, ProgressTracker>();
/** مهلت نرم با تمدید کنترل‌شده؛ runJob از budgetMsFromStart برای تکمیل تطبیقی استفاده می‌کند */
const jobSoftDeadlines = new Map<number, JobSoftDeadline>();

export function discoveryJobDeadlineBudgetMs(jobId: number): number {
  return jobSoftDeadlines.get(jobId)?.budgetMsFromStart() ?? jobDeadlineMs();
}

function seedSeoInsightTracks(tracker: ProgressTracker, exec: DiscoveryAnalysisExecution | undefined) {
  const set = (id: SeoInsightTrackId, state: "pending" | "active" | "done" | "skipped" | "failed" | "disabled", detail?: string) =>
    tracker.seoInsightTrack(id, { state, detail });
  if (!exec) {
    for (const id of SEO_INSIGHT_TRACKS) set(id, "disabled", "خارج از محدودهٔ این اجرا");
    return;
  }
  set("onPage", exec.multiPageOnPage || exec.enrichDepth !== "minimal" ? "pending" : "skipped", exec.multiPageOnPage ? `چندصفحه تا ${faNum(exec.multiPageMax)}` : "تک‌صفحه");
  set("technical", exec.technicalEnhance ? "pending" : "skipped", exec.technicalEnhance ? `حالت ${exec.modeLabel}` : "در این حالت خاموش");
  set("offPage", exec.offpagePhase5 || exec.offpageInitialQueries > 0 ? "pending" : "skipped", exec.offpageInitialQueries > 0 ? "جست‌وجوی اولیه" : "در این اجرا شامل نمی‌شود");
  set("backlinks", exec.offpageInitialQueries > 0 ? "pending" : "skipped", exec.seoCheckTop > 0 ? `تا ${faNum(exec.seoCheckTop)} کاندید` : undefined);
  set("brandMention", exec.brandMentionCheck ? "pending" : "disabled", exec.brandMentionCheck ? undefined : "غیرفعال در این اجرا");
  set("googleVisibility", exec.googleKeywordMax > 0 ? "pending" : "disabled", exec.googleKeywordMax > 0 ? undefined : "غیرفعال در این اجرا");
  set("openPageScore", exec.openPageScore ? "pending" : "disabled", exec.openPageScore ? undefined : "در این حالت خاموش");
  set("brokenLinks", exec.brokenLinks ? "pending" : "disabled", exec.brokenLinks ? undefined : "در این حالت خاموش");
}

/** لغو فوریِ کشفی که در همین فرایند اجرا می‌شود؛ false یعنی کار اینجا نیست (نمونهٔ دیگری آن را دارد یا تمام شده). */
export function cancelOwnedJob(jobId: number): boolean {
  const ctrl = owned.get(jobId);
  if (!ctrl) return false;
  ctrl.abort(new JobStopped("کشف لغو شد", true));
  return true;
}

/** هنگام بالا آمدن سرور: پروفایل‌های شرکتِ نیمه‌کاره دوباره قابل تحقیق می‌شوند. خودِ کشف‌ها را صف (reclaimStaleJobs) پس می‌گیرد. */
export async function sweepOrphanJobs(db: AppDeps["db"]) {
  await db.update(companyProfiles).set({ status: "failed", error: "ری‌استارت سرور", updatedAt: new Date() }).where(eq(companyProfiles.status, "pending"));
  await reclaimStaleJobs(db);
  const { reclaimStaleEnrichmentJobs, kickEnrichmentWorker } = await import("./candidate-enrichment/runner");
  await reclaimStaleEnrichmentJobs(db);
  await kickEnrichmentWorker({ db } as AppDeps);
  const { reclaimExpiredSectionRuns, isEnrichmentSectionLeasesEnabled } = await import("./candidate-enrichment/section-lease");
  if (await isEnrichmentSectionLeasesEnabled({ db } as AppDeps)) {
    await reclaimExpiredSectionRuns(db);
  }
  const { releaseStaleBudgetReservations, clearBudgetLedgerProbe } = await import("./paid-budget-hub");
  clearBudgetLedgerProbe();
  await releaseStaleBudgetReservations({ db } as AppDeps);
}

/** ورودی‌های `startDiscovery`: پروفایل/تغییرات همین اجرا و برآورد هزینه‌ای که کاربر دیده است. */
export interface StartOpts { profileId?: number | null; overrides?: ScoringOverrides | null; estimate?: Record<string, unknown> | null; models?: { scoring?: string; profile?: string } | null }

/** کشف خودکار یک نیاز را در صف می‌گذارد؛ یک کارگر (همین یا نمونهٔ دیگر) آن را برمی‌دارد و پیشرفت در discovery_jobs می‌نشیند. */
export async function startDiscovery(deps: AppDeps, requestId: number, userId: string, opts: StartOpts = {}): Promise<number> {
  const req = await loadRequestForQuery(deps, requestId);
  if (!req) throw new Error("نیاز پیدا نشد");
  const queries = resolveQueries(req);
  const profile = await loadProfile(deps.db, opts.profileId);
  const cfg = applyOverrides(sanitizeConfig(profile.config), opts.overrides);
  // ایندکس یکتای جزئی اجازه نمی‌دهد دو کار فعال برای یک نیاز بسازیم
  const id = await enqueueJob(deps.db, { requestId, query: queries[0] ?? req.title, startedBy: userId, profileId: profile.id, profileSnapshot: cfg, estimate: opts.estimate ?? null, runModels: opts.models ?? null });
  // برداشتن کار (نه اجرایش) را صبر می‌کنیم تا وقتی ظرفیت هست، پاسخ شروع بگوید «در حال اجرا» و نه «در صف»
  await kickWorker(deps);
  return id;
}

const fillQuery = (tpl: string, product: string) => tpl.replace(/\{product\}/g, product).trim();

/* ---------- کارگر ---------- */

/** صف را یک بار خالی می‌کند (تا سقف هم‌زمانیِ همین فرایند). */
// Reserve capacity before yielding to Postgres. Timer ticks, HTTP starts and
// finishing workers can all kick the queue during the same round trip.
let claiming = 0;
async function workOnce(deps: AppDeps) {
  while (owned.size + claiming < MAX_LOCAL_JOBS) {
    claiming++;
    try {
      const job = await claimNextJob(deps.db);
      if (!job) return;
      void processJob(deps, job); // registers in owned before its first await
    } finally {
      claiming--;
    }
  }
}

/** بعد از ثبت کار تازه صدا زده می‌شود تا نیازی به منتظر ماندن برای دور بعدیِ کارگر نباشد. */
export function kickWorker(deps: AppDeps): Promise<void> {
  return workOnce(deps).catch((e) => console.error("کارگر کشف:", e));
}

export type { DiscoveryJob };

/** حلقهٔ کارگر: رهاشده‌ها را پس می‌گیرد و کار تازه برمی‌دارد. با DISCOVERY_WORKER=0 خاموش می‌شود. تابع بازگشتی آن را متوقف می‌کند. */
export function startDiscoveryWorker(deps: AppDeps, pollMs = 5_000): () => void {
  if (process.env.DISCOVERY_WORKER === "0") return () => undefined;
  const timer = setInterval(() => {
    kickOffpage(deps);
    void reclaimStaleJobs(deps.db)
      .then(() => workOnce(deps))
      .then(() => import("./candidate-enrichment/runner").then((m) => m.reclaimStaleEnrichmentJobs(deps.db).then(() => m.kickEnrichmentWorker(deps))))
      .catch((e) => console.error("کارگر کشف:", e));
  }, pollMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

/** فقط برای تست‌ها: کارهای در صف را اجرا می‌کند و تا پایان همهٔ کارهای این فرایند منتظر می‌ماند. */
export async function drainQueue(deps: AppDeps, timeoutMs = 30_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    await workOnce(deps);
    if (!owned.size && !claiming) {
      const [q] = await deps.db.select({ id: discoveryJobs.id }).from(discoveryJobs).where(and(eq(discoveryJobs.status, "queued"), eq(discoveryJobs.kind, "builtin"))).limit(1);
      if (!q) return;
    }
    if (Date.now() > until) throw new Error("drainQueue: مهلت تمام شد");
    await new Promise((r) => setTimeout(r, 25));
  }
}

function discoveryJobDeadlineConfig(job: DiscoveryJob): { soft: number; hard: number } {
  const mode = (job.profileSnapshot as { discoveryRun?: { analysisExecution?: { mode?: string } } } | null)?.discoveryRun?.analysisExecution?.mode;
  if (mode === "professional") {
    return {
      soft: Number(process.env.JOB_DEADLINE_PRO_SOFT_MS ?? PROFESSIONAL_JOB_DEADLINE_SOFT_MS),
      hard: Number(process.env.JOB_DEADLINE_PRO_HARD_MS ?? PROFESSIONAL_JOB_DEADLINE_HARD_CAP_MS),
    };
  }
  return { soft: jobDeadlineSoftMs(), hard: jobDeadlineHardCapMs() };
}

async function processJob(deps: AppDeps, job: DiscoveryJob) {
  const { db } = deps;
  const ctrl = new AbortController();
  owned.set(job.id, ctrl);
  // «attempts» نقش نشانهٔ حصار را دارد: اگر کار رهاشده و به کارگر دیگری داده شده باشد، نوشتن‌های این کارگر اثری ندارد
  const mine = and(eq(discoveryJobs.id, job.id), eq(discoveryJobs.attempts, job.attempts), eq(discoveryJobs.status, "running"));
  const wallStart = Date.now();
  const jobDeadline = discoveryJobDeadlineConfig(job);
  const softClock = new JobSoftDeadline(wallStart, async () => {
    const tracker = trackers.get(job.id);
    const snap = progressSnapshotForDeadline(tracker?.p);
    const budgetUsd = resolveJobBudgetCapUsd((job.estimate as { usdMax?: number; acceptedUsd?: number } | null) ?? null);
    const spend = await jobSpendUsd(db, job.id);
    const budgetOk = !(budgetUsd > 0 && spend > budgetUsd);
    const decision = evaluateSoftDeadline({
      startedAt: wallStart,
      currentEndsAt: softClock.endsAtMs(),
      extensionsUsed: softClock.extensions(),
      lastProgressAt: snap.lastProgressAt || wallStart,
      saved: snap.saved,
      requested: snap.requested,
      budgetOk,
    });
    if (decision.action === "extend") {
      softClock.extend(decision.extensionMs);
      tracker?.note(`تمدید مهلت (+${faNum(Math.round(decision.extensionMs / 1000))} ث) — ${decision.reason}`, "save");
      await tracker?.flush();
      return;
    }
    ctrl.abort(new JobStopped(`زمان کشف تمام شد (${decision.reason})`, false));
  }, jobDeadline.soft, jobDeadline.hard);
  jobSoftDeadlines.set(job.id, softClock);
  softClock.arm();
  const beat = setInterval(() => {
    void (async () => {
      const [row] = await db.update(discoveryJobs).set({ heartbeatAt: new Date() }).where(mine).returning({ cancel: discoveryJobs.cancelRequested });
      if (!row) ctrl.abort(new JobStopped("کشف به کارگر دیگری رسید یا بسته شد", true));
      else if (row.cancel) ctrl.abort(new JobStopped("کشف لغو شد", true));
    })().catch(() => undefined);
  }, heartbeatMs());
  try {
    await runJob(deps, job, ctrl.signal);
  } catch (e) {
    const stop = e instanceof JobStopped ? e : null;
    let cancelled = stop?.cancelled === true;
    if (!cancelled) {
      const [cancelRow] = await db.select({ cancel: discoveryJobs.cancelRequested }).from(discoveryJobs).where(eq(discoveryJobs.id, job.id)).limit(1);
      if (cancelRow?.cancel) cancelled = true;
    }
    await trackers.get(job.id)?.abort(!stop && !cancelled, e instanceof Error ? e.message.slice(0, 160) : undefined).catch(() => undefined);
    try {
      const detail = cancelled ? "کشف لغو شد" : stop ? stop.message : `خطا: ${e instanceof Error ? e.message : String(e)}`;
      const userLine = discoveryUserMessage(e, { cancelled });
      await db.update(discoveryJobs).set({ status: cancelled ? "cancelled" : "failed", finishedAt: new Date(), log: sql`${discoveryJobs.log} || ${JSON.stringify([detail, userLine])}::jsonb` }).where(mine);
    } catch (err) { console.error("ثبت پایان کشف ناموفق بود:", err); }
  } finally {
    softClock.dispose();
    jobSoftDeadlines.delete(job.id);
    clearInterval(beat);
    owned.delete(job.id);
    trackers.delete(job.id);
    void kickWorker(deps);
  }
}

export { jobSpendUsd } from "./job-cost";

/** یک سیگنال لغو را به وعده تبدیل می‌کند تا کار بدون پشتیبانی از signal (مثل CLI) هم با لغو/مهلت رها شود. */
function raceAbort<T>(signal: AbortSignal, p: Promise<T>): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const on = () => reject(signal.reason);
    signal.addEventListener("abort", on, { once: true });
    p.then(resolve, reject).finally(() => signal.removeEventListener("abort", on));
  });
}

interface SourceTask { key: string; group: string; label: string; timeoutMs: number | null; run: (signal: AbortSignal, onCost: (usd: number) => void) => Promise<FoundShop[]> }
type Checkpoint = { sources?: Record<string, { found: FoundShop[]; ms: number }>; adaptive?: AdaptiveCheckpoint };

async function runJob(deps: AppDeps, job: DiscoveryJob, signal: AbortSignal) {
  const { db } = deps;
  const jobId = job.id, requestId = job.requestId;
  const mineEarly = and(eq(discoveryJobs.id, jobId), eq(discoveryJobs.attempts, job.attempts), eq(discoveryJobs.status, "running"));
  const jobNeed = await resolveJobNeed(deps, job, requestId, mineEarly);
  const req = await loadRequestForQuery(deps, requestId, { need: jobNeed });
  if (!req) throw new Error("نیاز پیدا نشد");
  const confirmed = job.checkpoint?.confirmedQueries;
  if (Array.isArray(confirmed) && confirmed.length && confirmed.every(q => typeof q === "string")) {
    req.searchQueries = confirmed;
  }
  let queries = resolveQueries(req);
  if ((await readSetting(db, "discovery.expandSavedBuyQuery")) === true && req.searchQueries.length) {
    const expanded = maybeExpandSavedBuyQueries(cleanQueries(req.searchQueries), req);
    if (expanded.length > queries.length) queries = expanded;
  }
  const needProfile = inferNeedSearchProfile(req, req.purpose);
  let needAwareNote: string | null = null;
  if ((await readSetting(db, "discovery.needAwareQueries")) === true) {
    const augmented = augmentQueriesForProfile(req, queries, needProfile);
    if (augmented.length > queries.length) {
      needAwareNote = `نوع نیاز: ${needProfile} — ${faNum(augmented.length - queries.length)} عبارت مکمل به جست‌وجو اضافه شد (عبارت‌های کاربر بدون تغییر).`;
      queries = cleanQueries(augmented);
    }
  }
  let rankedSnapshot: ReturnType<typeof rankAll> | null = null;
  let snapshotAiScored = false;
  const searchDedupe = createJobSearchDedupe();
  let cfg = sanitizeConfig(job.profileSnapshot);
  if (!isAnalysisExecutionFrozen(cfg.discoveryRun)) {
    cfg = await freezeAnalysisExecutionOnConfig(deps, cfg);
    await db.update(discoveryJobs).set({ profileSnapshot: cfg }).where(mineEarly);
  }
  if ((await readSetting(deps.db, "discovery.scoringEngineV3")) === true && cfg.discoveryRun?.scoringEngineVersion !== SCORING_ENGINE_VERSION) {
    const weightsRaw = await readSetting(deps.db, SEO_DISCOVERY_WEIGHT_SETTING_KEY);
    const globalWeights = parseSeoDiscoveryScoreWeights(weightsRaw);
    const { weights: scoreWeights, disabled } = effectiveSeoDiscoveryWeights(cfg.discoveryRun, globalWeights);
    cfg = stampScoringV3DiscoveryRun(cfg, scoreWeights, [...disabled]);
    await db.update(discoveryJobs).set({ profileSnapshot: cfg }).where(mineEarly);
  }
  const pipelineV2 = await isDiscoveryPipelineV2(deps);
  if (pipelineV2 && cfg.discoveryRun?.analysisExecution) {
    const clamped = analysisExecutionClampPaidSeo(cfg.discoveryRun.analysisExecution);
    if (clamped) {
      cfg = { ...cfg, discoveryRun: { ...cfg.discoveryRun, analysisExecution: clamped } };
      await db.update(discoveryJobs).set({ profileSnapshot: cfg }).where(mineEarly).catch(() => undefined);
    }
  }
  /** تعداد تأمین‌کنندهٔ تازهٔ هدف این اجرا (نه سقف تجمعی صف نیاز). تکمیل کسری از API با maxResults=gap همان snapshot را می‌رساند. */
  const requestedTotal = cfg.maxResults;
  const queuedAtStart = await countQuotaDiscoveryCandidates(db, requestId);
  const saveTarget = Math.max(0, requestedTotal);
  const resolvePreScoreCap = (gap: number, pool: number, rate: number | null) =>
    pipelineV2
      ? effectivePreScoreCapV2(requestedTotal, gap, pool, rate)
      : effectivePreScoreCap(requestedTotal, gap, pool, rate);
  const title = req.title;
  const mine = and(eq(discoveryJobs.id, jobId), eq(discoveryJobs.attempts, job.attempts), eq(discoveryJobs.status, "running"));

  const tracker = new ProgressTracker(db, jobId, mine);
  trackers.set(jobId, tracker);
  const resumed = job.attempts > 1 ? await savedForJob(db, jobId) : [];
  const resumedCount = tracker.recordFinalized(resumed, requestedTotal);
  const priorQueued = Math.max(0, queuedAtStart - resumedCount);
  const runExecSnap = cfg.discoveryRun?.analysisExecution;
  if (runExecSnap) {
    const enrichTopCfg = Number(await readSetting(db, "discovery.enrichTop")) || 0;
    tracker.setRunContext({
      analysisMode: runExecSnap.mode,
      analysisModeLabel: runExecSnap.modeLabel,
      insightsTarget: runExecSnap.insightsTarget,
      multiPageOnPage: runExecSnap.multiPageOnPage,
      multiPageMax: runExecSnap.multiPageMax,
      enrichDepth: runExecSnap.enrichDepth,
      professionalSalesBrief: runExecSnap.professionalSalesBrief,
      technicalEnhance: runExecSnap.technicalEnhance,
      fetchSites: runExecSnap.fetchSites,
      seoCheckTop: runExecSnap.seoCheckTop,
      openPageScore: runExecSnap.openPageScore,
      brokenLinks: runExecSnap.brokenLinks,
      pledgeFa: discoveryRunPledgeBullets(runExecSnap, requestedTotal, enrichTopCfg),
    });
  }
  const lines: string[] = [...job.log];
  // لاگ حین اجرا ذخیره می‌شود تا کاربر پیشرفت را ببیند و با خرابی سرور از بین نرود
  let writing: Promise<unknown> = Promise.resolve();
  const log = (m: string) => {
    lines.push(m);
    tracker.note(m);
    const snapshot = [...lines];
    writing = writing.then(() => db.update(discoveryJobs).set({ log: snapshot }).where(mine)).catch(() => undefined);
  };
  const checkpoint = () => { if (signal.aborted) throw signal.reason; };
  const src = cfg.sources;
  const query = queries[0] ?? title;
  const budgetUsd = resolveJobBudgetCapUsd((job.estimate as { usdMax?: number; acceptedUsd?: number } | null) ?? null);
  /** بودجهٔ هوش مصنوعی تمام شده؟ (فقط وقتی کاربر برآورد را دیده و پذیرفته است) */
  const syncCost = async () => {
    const b = await jobCostBreakdown(deps, jobId);
    tracker.cost(b.displayUsd, b);
    return b;
  };
  const overBudget = async () => budgetUsd > 0 && (await jobSpendUsd(db, jobId)) > budgetUsd;
  if (job.attempts > 1) log(`ادامهٔ کشف (تلاش ${faNum(job.attempts)})`);
  if (needAwareNote) log(needAwareNote);
  log(`عبارت‌های جست‌وجو (${faNum(queries.length)}): ${queries.join("، ")}`);
  if (priorQueued > 0 && saveTarget > 0) {
    log(`در صف از کشف‌های قبل: ${faNum(priorQueued)} · هدف این اجرا: ${faNum(saveTarget)} دامنهٔ تازه`);
  }

  const jobWallStart = Date.now();
  let drainPasses = 0;
  const maxDrainPasses = 24;
  const userQueries = queries;
  const ck0 = (job.checkpoint ?? {}) as Checkpoint;
  const ckA = ck0.adaptive;
  let ephemeralQueries: string[] = ckA?.ephemeralQueries ?? [];
  let complementGenerated = !!ckA?.complementGenerated;
  let supplementRound = ckA?.supplementRound ?? 0;
  let staleYieldRounds = ckA?.staleYieldRounds ?? 0;
  const complementCap = complementCapForQuota(cfg.maxResults, userQueries.length);
  const phraseYields = initPhraseYields(cleanQueries([...userQueries, ...ephemeralQueries]), new Set(ephemeralQueries));
  const triedSupplementKeys = new Set<string>(ckA?.triedSupplement ?? []);
  const triedPaginationKeys = new Set<string>(ckA?.triedPagination ?? []);
  const deepScoredDomains = new Set<string>(ckA?.deepScoredDomains ?? []);
  const runStats = {
    reject: emptyDiscoveryRejectStats() as DiscoveryRejectStats,
    rawHits: 0,
    uniqueDomains: 0,
    searchPhrasesMain: 0,
    searchPhrasesSupplement: 0,
    searchPagesExtra: 0,
  };
  let adaptiveStop: AdaptiveStopCode | null = null;
  const marginalAiUsd = Number((job.estimate as { usdTypical?: number } | null)?.usdTypical ?? 0.008) * 0.25;
  const persistAdaptiveCk = () =>
    db.update(discoveryJobs).set({
      checkpoint: sql`jsonb_set(coalesce(${discoveryJobs.checkpoint}, '{}'::jsonb), '{adaptive}', ${JSON.stringify(serializeAdaptiveCheckpoint({
        complementGenerated, ephemeralQueries, supplementRound, staleYieldRounds, triedSupplementKeys, triedPaginationKeys, deepScoredDomains,
      }))}::jsonb, true)`,
    }).where(mine).catch(() => undefined);

  const pushAdaptiveMeta = (supplementRound = 0) => {
    tracker.adaptive({
      ephemeralQueries: [...ephemeralQueries],
      complementCount: ephemeralQueries.length,
      supplementRound,
      stopCode: adaptiveStop,
      stopMessage: adaptiveStop ? stopMessageFa(adaptiveStop, { saved: 0, requested: cfg.maxResults }) : null,
    });
  };

  const runComplementOnce = async (reason: string): Promise<boolean> => {
    if (complementGenerated || ephemeralQueries.length >= complementCap) return false;
    if (await overBudget()) return false;
    if (marginalAiBreachesBudget(await jobSpendUsd(db, jobId), budgetUsd, marginalAiUsd)) {
      log("بودجهٔ باقی‌مانده برای تولید عبارت مکمل کافی نیست");
      return false;
    }
    const capLeft = complementCap - ephemeralQueries.length;
    if (capLeft <= 0) return false;
    try {
      complementGenerated = true;
      const plan = await suggestQueries(deps, requestId, req, { mode: "complement", existing: userQueries, jobId, need: jobNeed });
      const added = plan.added?.length
        ? plan.added
        : plan.source === "ai"
          ? mergeComplementQueries(userQueries, plan.queries).slice(userQueries.length)
          : [];
      if (!added.length) {
        if (plan.source !== "ai") log(`تولید عبارت مکمل: ${plan.reason ?? "هوش مصنوعی پاسخی نداد"}`);
        return false;
      }
      const slice = cleanQueries(added, capLeft).slice(0, capLeft);
      if (!slice.length) return false;
      ephemeralQueries.push(...slice);
      for (const p of slice) {
        if (!phraseYields.has(p)) phraseYields.set(p, initPhraseYields([p], new Set([p])).get(p)!);
      }
      log(`${reason}: ${faNum(slice.length)} عبارت مکمل فقط برای این اجرا — عبارت‌های ذخیره‌شده بدون تغییر`);
      pushAdaptiveMeta();
      await persistAdaptiveCk();
      return true;
    } catch (e) {
      log(`تولید عبارت مکمل: ${e instanceof Error ? e.message : "خطا"}`);
      return false;
    }
  };

  try {
  /* ---- مرحلهٔ اول: تأمین‌کننده‌های قبلی (تهاتر با ما یا یکتانت) پیش از هر جست‌وجوی بیرونی ---- */
  // متن پرسشی که از مدل می‌شود (همان معیار هوشمند پروفایل)، تا کاربر ببیند دقیقاً چه پرسیده می‌شود
  const aiQuestion = aiCriteria(cfg)[0];
  const askLabel = aiQuestion ? `از مدل می‌پرسیم: «${(aiQuestion.params.prompt || aiQuestion.label).slice(0, 140)}» (هر دسته تا ۲۰ فروشگاه)` : "پرسش هوشمند از مدل";
  // نیاز بی‌محصول: محصول را از روی عنوان کاتالوگ بگیر تا تطابق دقیق شود
  try {
    const inferred = await inferRequestProducts(deps, requestId);
    if (inferred.length) log(`محصول نیاز از روی عنوان تشخیص داده شد: ${inferred.join("، ")}`);
  } catch { /* تشخیص محصول اختیاری است */ }
  tracker.start("history", "بررسی تأمین‌کننده‌های داخلی");
  let internalRaws: RawCandidate[] = [];
  try {
    const h = await collectInternalCandidates(deps, { requestId, cfg, log, need: jobNeed });
    internalRaws = h.raws;
    if (h.raws.length) tracker.finish("history", `${faNum(h.raws.length)} تأمین‌کنندهٔ داخلی به نیاز نزدیک است${h.barter ? ` (${faNum(h.barter)} با سابقهٔ تهاتر)` : ""}`);
    else tracker.skip("history", "تأمین‌کنندهٔ داخلیِ نزدیک به نیاز و بررسی‌نشده‌ای نبود");
  } catch (e) {
    if (signal.aborted) throw signal.reason;
    log(`تأمین‌کننده‌های داخلی: ${e instanceof Error ? e.message : "خطا"}`);
    tracker.fail("history", "بررسی تأمین‌کننده‌های داخلی خطا داد؛ کشف ادامه دارد");
  }
  checkpoint();
  tracker.start("search", "آماده‌سازی منبع‌ها");

  const products = src.products ?? Number(await readSetting(db, "discovery.torobProducts"));
  const shopsPerProduct = src.shopsPerProduct ?? Number(await readSetting(db, "discovery.shopsPerProduct"));
  const knownDomains = await loadKnownDomainsForRequest(db, requestId);
  const smartMode = isSmartDiscoveryAnalysisMode(cfg.discoveryRun?.analysisMode ?? cfg.discoveryRun?.analysisExecution?.mode);
  if (!smartMode && knownDomains.length > 0 && complementCap > 0 && !signal.aborted) {
    await runComplementOnce("کشف مجدد");
  }
  // Keep the search text stable across pages. Negative site operators can
  // suppress relevant results. qualify() filters known and hidden domains locally.
  const localExcludes = smartMode && needProfile !== "service";
  const runQueries = cleanQueries([...userQueries, ...ephemeralQueries]);
  if (ephemeralQueries.length) {
    log(`جست‌وجوی این اجرا: ${faNum(userQueries.length)} عبارت ذخیره‌شده + ${faNum(ephemeralQueries.length)} مکمل موقت`);
    phraseYields.clear();
    for (const p of runQueries) phraseYields.set(p, initPhraseYields([p], new Set(ephemeralQueries.includes(p) ? [p] : [])).get(p)!);
  }
  // عبارت‌های جست‌وجوی وب: خود نیاز + مکمل موقت + عبارت‌های اضافهٔ پروفایل
  const webQueries = uniqueWebQueries([...runQueries, ...cfg.extraQueries.map((t) => fillQuery(t, query)).filter(Boolean)], needProfile);
  const extra = String(await readSetting(db, "discovery.extraSearchUrl") ?? "").trim();
  const marketplaceQs = pickMarketplaceQueries(userQueries, req, MARKETPLACE_QUERIES);
  const aiQueries = pickAiSearchQueries(runQueries);
  markMainSearchTried(phraseYields, [...(src.google ? webQueries : []), ...(src.ai ? aiQueries : [])]);
  const reachEnabled = !!(await readSetting(db, "reach.enabled"));
  const usagePlan = buildQueryUsagePlan(runQueries, webQueries, req, {
    torob: !!src.torob, emalls: !!(src.emalls && (await readSetting(db, "discovery.emallsEnabled"))), google: !!src.google, reach: !!(src.web && reachEnabled), ai: !!(src.ai && src.aiModels.length),
  });
  runStats.searchPhrasesMain = usagePlan.google + usagePlan.ai + usagePlan.torob + usagePlan.emalls + usagePlan.reach;
  if (runQueries.length !== usagePlan.ai && src.ai) log(`جست‌وجوی هوش مصنوعی: ${faNum(usagePlan.ai)} عبارت منتخب از ${faNum(runQueries.length)} (${usagePlan.aiPhrases.join("، ")})`);
  if (src.torob && marketplaceQs.length) log(`ترب: ${faNum(marketplaceQs.length)} عبارت (${marketplaceQs.join("، ")})`);
  if (src.emalls && marketplaceQs.length) log(`ایمالز: ${faNum(marketplaceQs.length)} عبارت (${marketplaceQs.join("، ")})`);
  pushAdaptiveMeta();

  /* ---- منبع‌ها: هر کدام یک کار مستقل با مهلت خودش ---- */
  const tasks: SourceTask[] = [];
  let aiNeed: NeedContext | null = null;
  const trackAiPhrase = (phrase: string) => {
    const phrases = tracker.p.runContext?.aiSearch?.phrases ?? [];
    if (!phrases.includes(phrase)) tracker.setRunContext({ ...tracker.p.runContext, aiSearch: { phrases: [...phrases, phrase] } });
  };
  const aiTask = (m: string): SourceTask => ({
    key: `ai:${m}`, group: "ai", label: `هوش مصنوعی «${m}»`, timeoutMs: null,
    run: (sig, onCost) => searchWithAiModel(deps, m, aiNeed!, aiQueries, requestId, log, {
      signal: sig, jobId, onCost, webResults: src.webResults, resultTarget: Math.max(saveTarget, 1),
      knownDomains, onPhrase: trackAiPhrase, onShops: (shops) => { if (!verifyOffers) showLive(shops, `ai:${m}`); },
    }),
  });
  if (src.torob) tasks.push({ key: "torob", group: "torob", label: "ترب", timeoutMs: sourceDeadlineMs(), run: async (sig) => {
    const out: FoundShop[] = [];
    for (const q of marketplaceQs) {
      try { out.push(...await searchTorob(q, { products, shopsPerProduct, category: req.torobRef, signal: sig }, log)); }
      catch (e) { if (sig.aborted) throw sig.reason; log(`ترب: ${e instanceof Error ? e.message : "خطا"}`); }
    }
    return out;
  } });
  if (src.emalls && (await readSetting(db, "discovery.emallsEnabled"))) tasks.push({ key: "emalls", group: "emalls", label: "ایمالز", timeoutMs: sourceDeadlineMs(), run: async (sig) => {
    const out: FoundShop[] = [];
    for (const q of marketplaceQs) {
      try { out.push(...await searchEmalls(q, { products, shopsPerProduct, category: req.emallsRef, signal: sig }, log)); }
      catch (e) { if (sig.aborted) throw sig.reason; log(`ایمالز: ${e instanceof Error ? e.message : "خطا"}`); }
    }
    return out;
  } });
  if (src.google) tasks.push({ key: "google", group: "google", label: "گوگل", timeoutMs: sourceDeadlineMs(), run: async (sig) => {
    const out: FoundShop[] = [];
    const checks: Promise<FoundShop[]>[] = [];
    await mapPool(smartMode ? 5 : 3, webQueries, async (q) => {
      if (sig.aborted) return;
      try {
        const hits = await searchWeb(deps, q, log, sig, { requestId, jobId, excludeDomains: localExcludes ? [] : knownDomains, searchText: formatGoogleSearchPhrase(q, needProfile), searchDedupe });
        hits.forEach((x, i) => { x.rank = i; });
        out.push(...hits);
        if (verifyOffers) {
          checks.push(verifyOffers(hits.filter(h => !previousDomains.has(h.domain)), shop => showLive([shop], "google")));
        }
        noteRaw(hits.length);
        if (!verifyOffers) showLive(hits, "google");
      }
      catch (e) { if (sig.aborted) return; log(`گوگل «${q}»: ${e instanceof Error ? e.message : "خطا"}`); }
    });
    const verified = (await Promise.all(checks)).flat();
    if (verifyOffers) log(`گوگل · شاهد عرضه در ${faNum(new Set(verified.map(s => s.domain)).size)} دامنه از ${faNum(new Set(out.map(s => s.domain)).size)} دامنه`);
    // Keep successful phrases on a source deadline. A cancelled job still aborts.
    if (signal.aborted || (sig.aborted && !out.length)) throw sig.reason;
    if (sig.aborted) log(`مهلت گوگل تمام شد؛ ${faNum(out.length)} نتیجهٔ دریافت‌شده بررسی می‌شود`);
    return verifyOffers ? verified : out;
  } });
  if (src.web && reachEnabled) tasks.push({ key: "web", group: "web", label: "جست‌وجوی وب", timeoutMs: sourceDeadlineMs(), run: async (sig) => {
    const out: FoundShop[] = [];
    const reachList = flattenReachSearches(webQueries, needProfile);
    log(`جست‌وجوی وب (Exa): ${faNum(reachList.length)} جست‌وجو از ${faNum(webQueries.length)} عبارت`);
    for (const rq of reachList) {
      try {
        const hits = (await raceAbort(sig, reachSearchGated(deps, rq, 8, { jobId, requestId, purpose: "discovery" }))).filter((h) => h.url).map((h) => ({ link: h.url!, title: h.title ?? "" }));
        const shops = hitsToShops(hits, "web", rq);
        log(`جست‌وجوی وب (Exa) «${rq}»: ${faNum(shops.length)} دامنه`);
        out.push(...shops);
      } catch (e) { if (sig.aborted) throw sig.reason; log(`جست‌وجوی وب: ${e instanceof Error ? e.message : "خطا"}`); }
    }
    return out;
  } });
  if (extra && src.custom) tasks.push({ key: "custom", group: "custom", label: "منبع سفارشی", timeoutMs: sourceDeadlineMs(), run: async (sig) => {
    try { return await searchGenericPage(extra, query, "custom", log, sig); }
    catch (e) { if (sig.aborted) throw sig.reason; log(`منبع سفارشی: ${e instanceof Error ? e.message : "خطا"}`); return []; }
  } });
  const markAiBudgetStop = () => {
    adaptiveStop = "budget";
    log("جست‌وجوی هوش مصنوعی: بودجهٔ هزینهٔ این کشف تمام شده است");
    log(stopMessageFa("budget"));
  };
  const aiCfgEarly = await aiConfig(deps);
  if (src.ai) {
    if (!src.aiModels.length && !aiCfgEarly?.provider) log("جست‌وجوی هوش مصنوعی روشن است ولی مدلی انتخاب نشده");
    else if (!aiCfgEarly) log("جست‌وجوی هوش مصنوعی: کلید یا مدل هوش مصنوعی در تنظیمات وارد نشده است");
    else if (aiCfgEarly.provider && isProviderCircuitOpen(aiCfgEarly.provider.id, "ai_search")) {
      const why = providerCircuitReason(aiCfgEarly.provider.id, "ai_search");
      log(`جست‌وجوی هوش مصنوعی (${aiCfgEarly.provider.name}) موقتاً قطع است${why ? `: ${why}` : ""}؛ جست‌وجوی Serper/Google و تحلیل‌های مستقل ادامه می‌یابند`);
    } else if (await overBudget()) markAiBudgetStop();
    else if (await jobWouldExceedBudgetCap(deps, jobId, aiSearchPerCallFromEstimate(job.estimate) ?? paidAiMarginalUsdFloor(0))) markAiBudgetStop();
    else if (marginalAiBreachesBudget(await jobSpendUsd(db, jobId), budgetUsd, marginalAiUsd)) markAiBudgetStop();
    else {
      aiNeed = { ...jobNeed, searchQueries: runQueries };
      // با ارائه‌دهندهٔ سفارشی فعال همهٔ مدل‌ها به یک مدل جست‌وجوی او می‌رسند؛ چند اجرای یکسان فقط هزینه است
      // و نام منبع (که روی کارت‌ها و کشو دیده می‌شود) همان مدل واقعی جست‌وجوی ارائه‌دهنده است، نه شناسهٔ OpenRouter پروفایل
      const pv = aiCfgEarly.provider;
      const models = pv ? [providerModel(pv, "search")] : src.aiModels;
      for (const m of models) tasks.push(aiTask(m));
    }
  }
  if (saveTarget <= 0) tasks.length = 0;
  // «یافت‌شدن در چند منبع» فقط وقتی معنا دارد که دست‌کم دو منبع واقعاً پاسخ داده باشند؛ همهٔ مدل‌های AI یک گروه‌اند
  let searched = 0;
  tracker.step("search", 0, tasks.length, "جست‌وجوی سایت‌های مرتبط با نیاز");
  let searchDone = 0;
  /** پس از پایان هر منبع: پیشرفت، شمار یافته‌ها و چند فروشگاه برای تیکر زنده */

  const previousDomains = new Set(knownDomains);
  const verifyOffers = smartMode && needProfile !== "service" ? createOfferVerifier(title, signal) : null;
  const qualify = async (shops: FoundShop[], known = previousDomains) => {
    if (!verifyOffers) return shops;
    const fresh = shops.filter(s => !known.has(s.domain));
    const verified = await verifyOffers(fresh);
    checkpoint();
    if (fresh.length) log(`شاهد عرضهٔ کالا در ${faNum(new Set(verified.map(s => s.domain)).size)} دامنه از ${faNum(new Set(fresh.map(s => s.domain)).size)} دامنه پیدا شد`);
    return verified;
  };
  const eligibleSearchResult = (s: FoundShop) => !previousDomains.has(s.domain)
    && (!smartMode || verifyOffers != null || !s.pageUrl || relevantOffer(title, s.evidence, s.pageUrl, s.snippet))
    && !isMarketplace(s.domain) && !isForeignDomain(s.domain) && !shouldRejectDiscoveryCandidate(s.domain, s.evidence);
  const liveSeen = new Set<string>();
  /** فروشگاه‌هایی که تازه رسیده‌اند: هم به شمارنده و هم به تیکر زنده؛ هر دامنه فقط یک بار شمرده می‌شود */
  const noteRaw = (n: number) => {
    if (n <= 0) return;
    runStats.rawHits += n;
    tracker.counts({ rawHits: runStats.rawHits });
  };
  const showLive = (shops: FoundShop[], key: string) => {
    const fresh = shops.filter((s) => {
      if (liveSeen.has(s.domain) || !eligibleSearchResult(s)) return false;
      liveSeen.add(s.domain);
      return true;
    });
    if (!fresh.length) return;
    tracker.counts({ found: tracker.p.counts.found + fresh.length, rawHits: runStats.rawHits });
    tracker.recent(fresh.slice(0, 4).map((s) => ({ name: s.name, domain: s.domain, source: key })));
  };
  const tick = async (t: SourceTask, shops: FoundShop[]) => {
    if (t.key !== "google") noteRaw(shops.length);
    tracker.step("search", ++searchDone, Math.max(tasks.length, searchDone));
    showLive(shops, t.key);
    await syncCost();
  };

  /** منبع‌های برنامه‌ریزی‌شدهٔ این کشف؛ صفحه از روی آن‌ها چیپ «در حال اجرا» می‌سازد */
  const publishPlanned = () => db.update(discoveryJobs).set({ checkpoint: sql`coalesce(${discoveryJobs.checkpoint}, '{}'::jsonb) || ${JSON.stringify({ planned: tasks.map((t) => t.key) })}::jsonb` }).where(mine).catch(() => undefined);
  await publishPlanned();
  const checkpointed = ((job.checkpoint ?? {}) as Checkpoint).sources ?? {};
  /** خطای هر منبع در همین اجرا (null = سالم)؛ برای جایگزینی مدل مسدود */
  const outcomes = new Map<string, string | null>();
  const runTask = async (t: SourceTask): Promise<FoundShop[]> => {
    const saved = checkpointed[t.key];
    if (saved) { outcomes.set(t.key, null); log(`${t.label}: نتیجهٔ اجرای قبلی استفاده شد (${faNum(saved.found.length)} فروشگاه)`); const verified = await qualify(saved.found); await tick(t, verified); return verified; }
    const t0 = Date.now();
    // Keep an auxiliary model from holding verified Google results for minutes.
    const supplementalAi = smartMode && t.group === "ai" && src.google;
    const timeout = supplementalAi ? (liveSeen.size ? 12_000 : 25_000) : t.timeoutMs;
    const sig = timeout == null ? signal : AbortSignal.any([signal, AbortSignal.timeout(timeout)]);
    let found: FoundShop[] = [], error: string | null = null, cost = 0;
    // خودِ منبع اگر وسط مهلت نتیجهٔ آماده‌شده داشته باشد آن را برمی‌گرداند؛ race با abort همان نتیجه را دور می‌ریخت
    const runP = t.run(sig, (usd) => { cost += usd; });
    try { found = t.key === "google" ? await runP : await qualify(await runP); }
    catch (e) {
      if (signal.aborted) throw signal.reason; // لغو یا مهلت کلِ کشف
      error = sig.aborted && timeout != null ? `مهلت منبع تمام شد (${faNum(Math.round(timeout / 1000))} ثانیه)` : e instanceof Error ? e.message : "خطا";
      log(`${t.label}: ${error}`);
    }
    if (signal.aborted) throw signal.reason;
    if (error && found.length) {
      log(`${t.label}: ${faNum(found.length)} نتیجهٔ آماده‌شده نگه داشته شد`);
      error = null;
    }
    const ms = Date.now() - t0;
    outcomes.set(t.key, error);
    await tick(t, found);
    await db.insert(discoverySourceRuns).values({ jobId, source: t.key, found: found.length, ms, error, costUsd: String(cost) }).catch(() => undefined);
    // فقط منبع سالم ذخیره می‌شود؛ منبعی که خطا داد در تلاش بعدی دوباره امتحان می‌شود
    if (!error) await db.update(discoveryJobs).set({ checkpoint: sql`jsonb_set(coalesce(${discoveryJobs.checkpoint}, '{"sources":{}}'::jsonb), ARRAY['sources', ${t.key}]::text[], ${JSON.stringify({ found, ms })}::jsonb, true)` }).where(mine).catch(() => undefined);
    return found;
  };
  const nonAiTasks = tasks.filter((t) => t.group !== "ai");
  const aiTasksList = tasks.filter((t) => t.group === "ai");
  const found: FoundShop[] = [];
  const collect = (settled: PromiseSettledResult<FoundShop[]>[]) => {
    for (const r of settled) if (r.status === "fulfilled") found.push(...r.value);
  };
  if (nonAiTasks.length) collect(await Promise.allSettled(nonAiTasks.map(runTask)));
  checkpoint();
  const googleLive = src.google && outcomes.get("google") === null;
  let runAiTasks = aiTasksList.length > 0;
  if ((pipelineV2 || smartMode) && runAiTasks && src.google) {
    // Include resumed Google results. A repeated or filtered host cannot help fill the quota.
    const googleDomains = new Set(found
      .filter((s) => (s.source === "google" || s.source === "serpapi") && eligibleSearchResult(s))
      .map((s) => s.domain));
    if ((smartMode && googleDomains.size >= saveTarget) || shouldSkipAiSearchForQuota({
      saveTarget,
      googleTaskOk: outcomes.get("google") === null,
      googleUniqueDomains: googleDomains.size,
    })) {
      runAiTasks = false;
      tracker.setRunContext({ ...tracker.p.runContext, aiSearch: { phrases: [], skippedForQuota: true } });
      // Dropped model tasks should not keep the tracker waiting for a source that will never run.
      tasks.splice(0, tasks.length, ...nonAiTasks);
      tracker.step("search", searchDone, tasks.length);
      await publishPlanned();
      log(`گوگل ${faNum(googleDomains.size)} دامنهٔ تازه آورد؛ جست‌وجوی AI برای تکمیل سهمیه اجرا نمی‌شود`);
    }
  }
  if (runAiTasks) {
    tracker.detail("search", "بررسی پیشنهادهای جست‌وجوی هوش مصنوعی");
    if (googleLive) log("نتایج گوگل آماده است؛ جست‌وجوی هوش مصنوعی برای تکمیل نتایج ادامه دارد");
    collect(await Promise.allSettled(aiTasksList.map(runTask)));
  }
  const aiTasks = tasks.filter((t) => t.group === "ai");
  const nonAiOk = tasks.some((t) => t.group !== "ai" && outcomes.get(t.key) === null);
  const blockedKeys = aiTasks.filter((t) => /403|۴۰۳/.test(outcomes.get(t.key) ?? ""));
  if (aiNeed && blockedKeys.length && !aiTasks.some((t) => outcomes.get(t.key) === null)) {
    if (nonAiOk) log("جست‌وجوی هوش مصنوعی ناموفق بود؛ نتایج Serper/Google و منابع دیگر نگه داشته می‌شوند");
    else if (aiCfgEarly?.provider) log("جست‌وجوی هوش مصنوعی ارائه‌دهندهٔ فعال ناموفق بود؛ بدون جایگزین ناسازگار تکرار نمی‌شود");
    else if (!(await overBudget())) {
      const known = await blockedSearchModels(db);
      const tried = new Set(aiTasks.map((t) => t.key.slice(3)));
      const options = [...new Set([await queryModelOverride(deps), (await aiConfig(deps))?.model].filter((m): m is string => !!m && !tried.has(m) && !known.has(m)))];
      for (const fb of options) {
        checkpoint();
        log(`مدل «${blockedKeys[0]!.key.slice(3)}» از این سرور مسدود بود؛ با «${fb}» دوباره جست‌وجو می‌شود`);
        const task = aiTask(fb);
        tasks.push(task);
        await publishPlanned();
        found.push(...await runTask(task));
        if (outcomes.get(task.key) === null) break;
      }
    }
  }

  searched = countSuccessfulSearchGroups(tasks, outcomes);
  const okSources = tasks.filter((t) => outcomes.get(t.key) === null).length;
  const budgetSearchFail = tasks.length > 0 && !okSources && tasks.every((t) => isDiscoveryJobBudgetError(outcomes.get(t.key) ?? ""));
  if (!tasks.length) {
    tracker.fail("search", adaptiveStop === "budget" ? "بودجهٔ هزینهٔ این کشف تمام شده است" : "هیچ منبع فعالی برای جست‌وجو نبود");
  } else if (!okSources) {
    tracker.fail("search", budgetSearchFail || adaptiveStop === "budget" ? "بودجهٔ هزینهٔ این کشف تمام شده است" : "همهٔ منبع‌ها خطا دادند");
    if (budgetSearchFail) adaptiveStop = "budget";
  } else tracker.finish("search", `${faNum(okSources)} از ${faNum(tasks.length)} منبع پاسخ داد`);
  await tracker.flush();
  // مهم‌ترین مرحله شکست خورد (همهٔ منبع‌ها خطا دادند): ادامه دادن فقط هزینه می‌کند و نتیجهٔ نصفه می‌دهد؛ کشف همین‌جا متوقف می‌شود
  if (tasks.length && !okSources && !budgetSearchFail && adaptiveStop !== "budget") {
    const aiOnly403 = aiTasks.length > 0
      && nonAiTasks.length === 0
      && aiTasks.every((t) => /403|۴۰۳/.test(outcomes.get(t.key) ?? ""));
    if (aiOnly403) {
      await db.update(discoveryJobs).set({
        checkpoint: sql`coalesce(${discoveryJobs.checkpoint}, '{}'::jsonb) || '{"providerSearchFatal":true}'::jsonb`,
      }).where(mine).catch(() => undefined);
    }
    log("همهٔ منبع‌های جست‌وجوی فعال برای این اجرا ناموفق بودند؛ جزئیات فنی در گزارش همین منبع است.");
    throw new Error("جست‌وجوی وب در همهٔ منبع‌ها خطا داد؛ کشف متوقف شد.");
  }

  /* ---- یکتاسازی بر اساس دامنه؛ منبع‌ها و رتبه‌ها ادغام می‌شوند ---- */
  tracker.start("merge", "یکتاسازی بر اساس دامنه");
  const byDomain = new Map<string, RawCandidate>();
  let marketplaces = 0, foreign = 0;
  for (const s of found) {
    if (smartMode && !verifyOffers && s.pageUrl && !relevantOffer(title, s.evidence, s.pageUrl, s.snippet)) continue;
    if (isMarketplace(s.domain) || shouldRejectDiscoveryCandidate(s.domain, s.evidence)) { marketplaces++; runStats.reject.marketplace++; continue; }
    if (isForeignDomain(s.domain)) { foreign++; runStats.reject.foreign++; continue; }
    // «رتبه در نتایج» فقط از گوگل؛ ترتیب فروشگاه‌ها در ترب/ایمالز/هوش مصنوعی رتبهٔ جست‌وجو نیست
    const rank: number | null = (s.source === "google" || s.source === "serpapi") && s.rank != null ? s.rank : null;
    const cur = byDomain.get(s.domain);
    const by = (s.queries?.length ? s.queries : [title]).map((query) => ({ source: s.source, query, title: s.evidence?.slice(0, 200), url: s.pageUrl, rank: rank == null ? undefined : rank + 1 }));
    const displayName = normalizeDiscoveryCandidateName(s.name, s.domain);
    if (!cur) byDomain.set(s.domain, { name: displayName, domain: s.domain, city: s.city, sources: [s.source], rank, evidence: s.evidence ? [s.evidence] : [], foundBy: by });
    else {
      for (const b of by) if (!(cur.foundBy ??= []).some((x) => x.source === b.source && x.query === b.query)) cur.foundBy.push(b);
      const bucket = discoverySourceBucket(s.source);
      if (!cur.sources.some((x) => discoverySourceBucket(x) === bucket)) cur.sources.push(s.source);
      if (rank != null) cur.rank = Math.min(cur.rank ?? rank, rank);
      if (s.evidence && !cur.evidence.includes(s.evidence)) cur.evidence.push(s.evidence);
      if (!cur.city && s.city) cur.city = s.city;
    }
  }
  for (const c of byDomain.values()) {
    c.searchedSources = searched;
    c.sources = uniqueDiscoverySourceBuckets(c.sources);
  }
  if (marketplaces) log(`${faNum(marketplaces)} نتیجه از بازارچه‌ها (باسلام، دیجی‌کالا…) کنار گذاشته شد`);
  if (foreign) log(`${faNum(foreign)} نتیجه از سایت‌های خارجی کنار گذاشته شد`);
  const domains = [...byDomain.keys()];
  const existing = domains.length ? await db.select({ id: suppliers.id, domain: suppliers.domain, name: suppliers.name, dnc: suppliers.doNotContact }).from(suppliers).where(inArray(suppliers.domain, domains)) : [];
  const existingBy = new Map(existing.map((s) => [s.domain!, s]));
  const alreadyLead = new Set(existing.length
    ? (await db.select({ sid: leads.supplierId }).from(leads).where(and(eq(leads.requestId, requestId), inArray(leads.supplierId, existing.map((e) => e.id))))).map((l) => l.sid)
    : []);
  // دامنه‌ای که برای همین نیاز قبلاً پیشنهاد شده (در صف، تأییدشده یا ردشده) دوباره امتیاز/سایت‌خوانی نمی‌شود
  const known = byDomain.size ? new Set((await db.select({ d: discoveryCandidates.domain }).from(discoveryCandidates).where(and(eq(discoveryCandidates.requestId, requestId), inArray(discoveryCandidates.domain, [...byDomain.keys()])))).map((x) => x.d)) : new Set<string>();
  const webFresh = [...byDomain.values()].filter((s) => {
    if (known.has(s.domain)) { runStats.reject.priorCandidate++; return false; }
    const ex = existingBy.get(s.domain);
    if (ex && (ex.dnc || alreadyLead.has(ex.id))) { runStats.reject.dncOrPipeline++; return false; }
    return true;
  });
  runStats.uniqueDomains = byDomain.size;
  for (const r of webFresh) r.existingSupplierId = existingBy.get(r.domain)?.id ?? null;
  const internalOnly = internalRaws.filter((i) => !byDomain.has(i.domain));
  const fresh = [...webFresh];
  if (smartMode) {
    const names = await loadProfileNames(deps, fresh.map(r => r.domain));
    for (const raw of fresh) {
      for (const name of [existingBy.get(raw.domain)?.name, names.get(raw.domain)]) {
        if (name && supplierBrand(name, raw.domain) !== raw.domain) {
          raw.name = name;
          break;
        }
      }
    }
  }
  const seenBefore = [...byDomain.keys()].filter((d) => known.has(d)).length;
  log(`${faNum(fresh.length)} فروشگاه وب تازه (از ${faNum(byDomain.size)} یافت‌شده${seenBefore ? `؛ ${faNum(seenBefore)} مورد قبلاً برای این نیاز پیشنهاد شده بود` : ""})`);
  if (internalOnly.length) log(`${faNum(internalOnly.length)} تأمین‌کنندهٔ داخلی جدا از سهمیهٔ ${faNum(cfg.maxResults)} نتیجهٔ وب`);
  if (internalOnly.length) {
    await db.update(discoveryJobs).set({
      checkpoint: sql`coalesce(${discoveryJobs.checkpoint}, '{}'::jsonb) || ${JSON.stringify({ internals: internalOnly.map((r) => ({ name: r.name, domain: r.domain, city: r.city ?? null })) })}::jsonb`,
    }).where(mine).catch(() => undefined);
  }

  const phase4SiteTextMatchEarly = (await readSetting(db, "discovery.rankIncludeSiteInTextMatch")) === true;
  const buildOpts = { includeRelevantSiteInTextMatch: phase4SiteTextMatchEarly, need: jobNeed };

  /* ---- امتیازدهی ---- */
  // پیش‌رتبه‌بندی با داده‌ای که همین حالا داریم؛ سایت‌خوانی و پرسش هوشمند (کند/گران) اول سراغ بهترین‌ها می‌رود، نه اولین‌های یافته‌شده
  const wantsDeep = fresh.length > 1;
  if (wantsDeep) {
    const pre = rankAll(cfg, fresh, await buildFacts(deps, requestId, fresh, buildOpts), { keepExcluded: true });
    const order = new Map(pre.map((t, i) => [t.raw, t.excluded ? i + 1e6 : i]));
    fresh.sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity));
  }
  tracker.counts({ found: byDomain.size, fresh: fresh.length, internal: internalOnly.length, requested: requestedTotal });
  tracker.finish("merge", `${faNum(fresh.length)} فروشگاه وب تازه از ${faNum(byDomain.size)} یافت‌شده`);
  checkpoint();
  const phase3Labels = !!(await readSetting(db, "discovery.supplierDataLabels"));
  const phase3Check = !!(await readSetting(db, "discovery.supplierEvidenceCheck"));
  const phase3WeakFirst = !!(await readSetting(db, "discovery.prioritizeEnrichWeak"));
  const phase4TieBreak = (await readSetting(db, "discovery.rankTieBreakers")) === true;
  const gapBeforeScore = Math.max(0, saveTarget);
  const MAX_PRE = resolvePreScoreCap(gapBeforeScore, fresh.length, null);
  let pre = fresh.length
    ? prioritizeForSupplementalAnalysis(cfg, rankAll(cfg, fresh, await buildFacts(deps, requestId, fresh, buildOpts), { keepExcluded: true }).filter((t) => !t.excluded)).slice(0, MAX_PRE)
    : [];
  for (const t of pre) deepScoredDomains.add(t.raw.domain);
  /** در موتور v2 کار سنگین فقط روی فینالیست‌های ذخیره‌شده است، نه کل استخر پیش‌امتیاز. */
  let savedFinalists: ReturnType<typeof rankAll> | null = null;
  let lastDiscoverySeoPass: DiscoverySeoPassSnapshot | null = null;

  const restampLocal = (list: ReturnType<typeof rankAll>) => {
    for (const t of list) {
      t.facts = {
        ...t.facts,
        external: t.raw.external,
        seo: t.raw.seo ?? t.facts.seo,
        seoAnalysis: t.raw.seoAnalysis ?? t.facts.seoAnalysis,
        discoveryScores: t.raw.discoveryScores ?? t.facts.discoveryScores,
        seoPanelAiReview: t.raw.seoPanelAiReview ?? t.facts.seoPanelAiReview,
        professionalSalesBrief: t.raw.professionalSalesBrief ?? t.facts.professionalSalesBrief,
        professionalSalesBriefSource: t.raw.professionalSalesBriefSource ?? t.facts.professionalSalesBriefSource,
        smartSalesRecommendation: t.raw.smartSalesRecommendation ?? t.facts.smartSalesRecommendation,
      };
      const r = scoreCandidate(cfg, t.facts);
      if (r.excluded) continue;
      t.score = r.score;
      t.breakdown = r.breakdown;
      if (r.confidence != null) t.confidence = r.confidence;
    }
  };

  // Include supplemental batches in the job-level stage, not just the last batch.
  const runSitesSeoEnrich = async () => {
    const work = savedFinalists ?? pre;
    const exec = cfg.discoveryRun?.analysisExecution;
    const phase2Scoring = (await readSetting(db, "discovery.seoInsightsPhase2")) === true;
    const v3Scoring = await isScoringEngineV3Enabled(deps, cfg);
    const scoringDepthRequired = phase2Scoring || v3Scoring;
    const insightsCap = discoveryInsightsTargetCap(cfg.maxResults, exec);
  const siteOn =
      siteFetchEnabled(pipelineV2, exec, needsSiteText(cfg)) ||
      (scoringDepthRequired && work.length > 0 && needsSiteText(cfg));
    const sitePool = pipelineV2 || smartMode ? work.map((t) => t.raw) : fresh;
    if (sitePool.length && siteOn) {
      tracker.start("sites", "خواندن صفحهٔ اصلی سایت‌ها");
      const siteOrder = phase3WeakFirst && sitePool.length > 1 ? sortByWeakEvidence(sitePool, (r) => r) : sitePool;
      const siteLimit = pipelineV2 ? Math.min(sitePool.length, MAX_PRE + 8) : INTERNAL_MAX + 40;
      await attachSiteText(cfg, siteOrder, log, siteLimit, (done, total) => tracker.step("sites", done, total));
      tracker.finish("sites");
    } else tracker.skip("sites", sitePool.length ? `خواندن سایت در حالت ${exec?.modeLabel ?? "کشف"} خاموش است` : "فروشگاهی برای ادامه نبود");
    checkpoint();
    if (work.length) {
      const ds = work.map((t) => t.raw.domain), cut = new Date(Date.now() - 30 * 86_400_000);
      const [st, sk, cp] = await Promise.all([
        db.select({ n: sql<number>`count(*)::int` }).from(siteTexts).where(and(inArray(siteTexts.domain, ds), sql`${siteTexts.fetchedAt} > ${cut}`)),
        db.select({ n: sql<number>`count(*)::int` }).from(seoChecks).where(and(inArray(seoChecks.domain, ds), sql`${seoChecks.checkedAt} > ${cut}`)),
        db.select({ n: sql<number>`count(*)::int` }).from(companyProfiles).where(and(inArray(companyProfiles.domain, ds), eq(companyProfiles.status, "done"), sql`${companyProfiles.updatedAt} > ${cut}`)),
      ]).catch(() => [[{ n: 0 }], [{ n: 0 }], [{ n: 0 }]] as { n: number }[][]);
      log(`از حافظهٔ ۳۰روزهٔ کشف‌های قبلی: متن سایت ${faNum(st[0].n)}، بک‌لینک ${faNum(sk[0].n)}، پروفایل شرکت ${faNum(cp[0].n)} از ${faNum(work.length)} کاندید (دوباره گرفته نمی‌شود)`);
    }
    const runSeo = async () => {
      if (!discoveryAllowsAutomaticSeo()) {
        tracker.skip("seo", "تحلیل سئو فقط با درخواست روی کارت انجام می‌شود");
        return;
      }
      if (!work.length) { tracker.skip("seo", "فروشگاهی برای بررسی نبود"); return; }
      if (!cfg.criteria.some((c) => c.enabled && c.kind === "seo_activity")) { tracker.skip("seo", "این معیار در پروفایل امتیازدهی خاموش است"); return; }
      if (signal?.aborted) { tracker.skip("seo", "کشف لغو شد"); return; }
      const settingSeoTop = Number(await readSetting(db, "seo.checkTop"));
      const seoTop = discoverySeoCheckTopForScoring(exec, work.length, insightsCap, scoringDepthRequired, settingSeoTop);
      if (!(seoTop > 0)) {
        tracker.skip("seo", exec?.mode === "fast" && !scoringDepthRequired ? "در حالت سریع بررسی بک‌لینک جداگانه انجام نمی‌شود" : "تعداد کاندید برای بررسی صفر است");
        return;
      }
      tracker.start("seo", `بک‌لینک و رپورتاژ · تا ${faNum(Math.min(seoTop, work.length))} کاندید${exec?.modeLabel ? ` · ${exec.modeLabel}` : ""}`);
      const seoPre = work.slice(0, Math.max(0, seoTop));
      const r = await attachSeoFacts(deps, seoPre.map((t) => ({
        domain: t.raw.domain, name: t.raw.name,
        set: (s) => { t.raw.seo = s; },
        fail: (why) => { t.raw.seoNote = why; },
        setStatus: (st) => { t.raw.seoActivityStatus = st; },
      })), signal, (done, total) => tracker.step("seo", done, total, "جست‌وجوی رپورتاژ و بک‌لینک"), {
        jobId, requestId, searchDedupe,
        phase5: cfg.discoveryRun?.analysisExecution?.offpagePhase5 ?? (await readSetting(db, "discovery.seoPhase5")) === true,
        stageBudgetMs: discoverySeoStageBudgetMs(exec, seoPre.length),
      });
      const counts = { total: r.total, ok: r.ok, budgetSkipped: r.budgetSkipped, failedCount: r.failed.length };
      const seoOutcome = discoverySeoStageOutcome(counts);
      const why = [...new Set(r.failed.map(f => f.reason))].join("؛ ");
      lastDiscoverySeoPass = { at: new Date().toISOString(), ...counts };
      const seoDetail = formatDiscoverySeoStageDetail({
        ...counts,
        withSignal: r.withSignal,
        cacheHits: r.cacheHits,
        failedReasons: r.failed.map((f) => f.reason),
      });
      const budgetSec = Math.round(discoverySeoStageBudgetMs(exec, seoPre.length) / 1000);
      if (r.noSearch) tracker.skip("seo", "جست‌وجوی وب در تنظیمات فعال نیست؛ رپورتاژ بررسی نشد");
      else if (r.total && !r.ok) tracker.fail("seo", `هیچ‌کدام از ${faNum(r.total)} فروشگاه بررسی نشد: ${why}`);
      else {
        for (const reason of [...new Set(r.failed.map((f) => f.reason))]) tracker.note(`خطای سرویس: ${reason}`, "seo");
        tracker.finish("seo", seoDetail, { outcome: seoOutcome });
      }
      if (r.failed.length) log(`بک‌لینک و رپورتاژ: ${faNum(r.failed.length)} از ${faNum(r.total)} فروشگاه خطای سرویس داشت (${why})`);
      if (r.budgetSkipped) log(`بک‌لینک: ${faNum(r.budgetSkipped)} فروشگاه به‌خاطر اتمام بودجهٔ ${faNum(budgetSec)}ثانیه شروع نشد`);
    };
    const runEnrich = async () => {
      if (!work.length) { tracker.skip("enrich", "شرکتی برای تحقیق نبود"); return; }
      if (signal?.aborted) { tracker.skip("enrich", "کشف لغو شد"); return; }
      const enrichTop = Number(await readSetting(db, "discovery.enrichTop"));
      if (!(enrichTop > 0)) { tracker.skip("enrich", "تحقیق شرکت‌ها در تنظیمات خاموش است"); return; }
      const enrichCap = discoveryEnrichPoolCap(work.length, cfg.maxResults, exec, enrichTop);
      if (enrichCap <= 0) { tracker.skip("enrich", "سقف تحقیق شرکت برای این حالت کشف صفر است"); return; }
      const modeNote = exec?.modeLabel ? ` · ${exec.modeLabel}` : "";
      tracker.start("enrich", `تحقیق شرکت با هوش مصنوعی${modeNote}`);
      tracker.step("enrich", 0, enrichCap);
      const enrichPool = phase3WeakFirst ? sortByWeakEvidence(work, (t) => t.raw) : work;
      const enrichOrder = enrichPool.slice(0, enrichCap);
      const siteTextByDomain = new Map<string, string>();
      for (const t of enrichOrder) {
        const st = t.raw.siteText?.trim();
        if (st && st.length >= 50) siteTextByDomain.set(t.raw.domain, st);
      }
      const enrichBudgetMs = Math.min(600_000, Math.max(exec?.mode === "professional" || exec?.mode === "smart" ? 280_000 : 150_000, enrichCap * 35_000));
      const done = await enrichManyNow(deps, enrichOrder.map((t) => ({ domain: t.raw.domain, name: t.raw.name })), {
        requestId, jobId, model: job.runModels?.profile, signal, budgetMs: enrichBudgetMs, siteTextByDomain,
        onProgress: (d) => tracker.step("enrich", d, enrichCap),
      });
      log(done ? `تحقیق دربارهٔ ${faNum(done)} شرکت انجام شد` : "پروفایل همهٔ شرکت‌ها از قبل تازه بود");
      tracker.finish("enrich", done ? `${faNum(done)} شرکت تحقیق شد` : "همه قبلاً تحقیق شده بودند");
      if (enrichOrder.length) {
        const profileNames = await loadProfileNames(deps, enrichOrder.map((t) => t.raw.domain));
        for (const t of enrichOrder) {
          const n = profileNames.get(t.raw.domain);
          if (n) t.raw.name = normalizeDiscoveryCandidateName(n, t.raw.domain);
        }
        for (const r of fresh) {
          const n = profileNames.get(r.domain);
          if (n) r.name = normalizeDiscoveryCandidateName(n, r.domain);
        }
      }
    };
    if (exec?.mode === "smart") {
      try { await runEnrich(); }
      finally { if (!signal.aborted) await runSeo(); }
    } else {
      await Promise.all([runSeo(), runEnrich()]);
    }
    const profileNames = await loadProfileNames(deps, fresh.map((r) => r.domain));
    for (const r of fresh) r.name = profileNames.get(r.domain) ?? r.name;
  };

  const insertBatch = async (list: ReturnType<typeof rankAll>, cap: number) => {
    const remaining = Math.max(0, saveTarget - (tracker.p.finalized?.length ?? 0));
    const slice = list.slice(0, Math.min(cap, remaining));
    if (!slice.length) return { saved: 0, conflicts: 0, inserted: [] };
    try {
      const rows = await db.transaction(async tx => {
      const created = await tx.insert(discoveryCandidates).values(slice.map(({ raw, score, reason, breakdown, facts: f }) => ({
        jobId, requestId, name: supplierBrand(raw.name, raw.domain, raw.evidence[0]), domain: raw.domain, city: raw.city ?? null, source: raw.sources.join("+"), evidence: raw.evidence[0]?.slice(0, 300) ?? null,
        score, aiReason: reason, breakdown, facts: { ...f, ...(smartMode ? { seo: { ...f.seo, scan: { status: "queued", deep: false } } } : {}), evaluationInitial: { score, breakdown, at: new Date().toISOString() }, siteText: f.siteText ? f.siteText.slice(0, 12000) : null } as unknown as Record<string, unknown>,
        existingSupplierId: raw.existingSupplierId ?? null,
      }))).onConflictDoNothing().returning({ id: discoveryCandidates.id, domain: discoveryCandidates.domain, name: discoveryCandidates.name });
      if (smartMode && created.length) await tx.execute(sql`insert into offpage_tasks(candidate_id)
        values ${sql.join(created.map(r => sql`(${r.id})`),sql`,`)}`);
      return created;
      });
      if (smartMode && rows.length) kickOffpage(deps);
      const accepted = new Map(rows.map((r) => [r.domain, r]));
      const inserted = slice.filter(({ raw }) => accepted.has(raw.domain));
      if (rows.length) {
        tracker.recordFinalized(inserted.map(({ raw }) => accepted.get(raw.domain)!), requestedTotal);
        await tracker.flush();
      }
      const conflicts = slice.length - rows.length;
      if (conflicts > 0) runStats.reject.saveConflict += conflicts;
      return { saved: rows.length, conflicts, inserted };
    } catch (e) {
      runStats.reject.saveConflict += slice.length;
      adaptiveStop = adaptiveStop ?? "save_error";
      log(`ذخیرهٔ کاندید: ${e instanceof Error ? e.message : "خطا"}`);
      return { saved: 0, conflicts: slice.length, inserted: [] };
    }
  };

  // Commit before publishing a domain. A conflict consumes no slot and triggers no research.
  const votes = smartMode ? await db.execute<{domain: string; total: number}>(sql`
    select domain, sum(vote)::int as total from (
      select distinct on (v.domain, v.user_id) v.domain, v.vote
      from discovery_votes v join barter_requests r on r.id = v.request_id
      join barter_requests current_req on current_req.id = ${requestId}
      where v.subject = ${catalogKey(title)}
        and (r.id = current_req.id or r.organization_id = current_req.organization_id)
      order by v.domain, v.user_id, v.voted_at desc, v.candidate_id desc
    ) latest group by domain`) : [];
  const boost = new Map(votes.map(v => [v.domain, Math.max(-6, Math.min(6, v.total * 2))]));
  const insertRanked: typeof insertBatch = async (list, cap) => {
    if (!smartMode) return insertBatch(list, cap);
    const inserted: typeof list = [];
    let conflicts = 0;
    // Retain original scores and eligibility. Votes can reorder only close contenders.
    const priority = (t: typeof list[number]) => t.score + (boost.get(t.raw.domain) ?? 0);
    const ordered = boost.size ? [...list].sort((a, b) => priority(b) - priority(a)) : list;
    for (const item of ordered) {
      if (signal.aborted || inserted.length >= cap || (tracker.p.finalized?.length ?? 0) >= saveTarget) break;
      if (item.facts.evidenceReview?.hardReject) continue;
      if (item.raw.evidence.length && item.raw.evidence.every(e => /کاربردهای|چیست|راهنمای خرید|آموزش استفاده/u.test(e))) continue;
      const result = await insertBatch([item], 1);
      conflicts += result.conflicts;
      inserted.push(...result.inserted);
      if (adaptiveStop === "save_error") break;
    }
    return { saved: inserted.length, conflicts, inserted };
  };

  const refreshSavedRows = async (list: ReturnType<typeof rankAll>, cap: number) => {
    for (const t of list.slice(0, cap)) {
      await db.transaction(async tx => {
        const [existing] = await tx.select({ facts: discoveryCandidates.facts }).from(discoveryCandidates)
          .where(and(eq(discoveryCandidates.jobId, jobId), eq(discoveryCandidates.domain, t.raw.domain))).for("update");
        const incoming = {
          ...t.facts,
          siteText: t.facts.siteText ? t.facts.siteText.slice(0, 12000) : null,
          seoNote: t.raw.seoNote ?? t.facts.seoNote ?? null,
          seoActivityStatus: t.raw.seoActivityStatus ?? t.facts.seoActivityStatus ?? undefined,
          seo: t.raw.seo ?? t.facts.seo ?? undefined,
          discoverySeoPass: lastDiscoverySeoPass ?? (t.facts as { discoverySeoPass?: DiscoverySeoPassSnapshot }).discoverySeoPass ?? undefined,
        } as Record<string, unknown>;
        const facts = mergeDiscoveryRankedFactsForDbRefresh((existing?.facts ?? null) as Record<string, unknown> | null, incoming);
        if (!existing) return;
        if (smartMode) {
          for (const key of ["seo", "seoNote", "seoActivityStatus"]) facts[key] = existing.facts?.[key];
        }
        const updated = smartMode ? scoreOffpage(facts as unknown as import("@triboon/shared").CandidateFacts, cfg) : undefined;
        await tx.update(discoveryCandidates).set({
          name: smartMode ? undefined : supplierBrand(t.raw.name, t.raw.domain, t.raw.evidence[0]),
          score: updated?.score ?? t.score,
          aiReason: updated?.aiReason ?? t.reason,
          breakdown: updated?.breakdown ?? t.breakdown,
          facts,
        }).where(and(eq(discoveryCandidates.jobId, jobId), eq(discoveryCandidates.domain, t.raw.domain)));
      });
    }
  };

  if (smartMode) {
    tracker.skip("sites", "تطابق با شواهد جست‌وجو");
    tracker.skip("enrich", "تحقیق شرکت با درخواست کاربر");
  } else if (!pipelineV2) await runSitesSeoEnrich();
  checkpoint();
  const scoreCapHint = runExecSnap?.insightsTarget ?? cfg.maxResults;
  if (fresh.length) {
    tracker.start("score", `امتیازدهی و تحلیل فرصت فروش${runExecSnap?.modeLabel ? ` · ${runExecSnap.modeLabel}` : ""}`);
    if (pipelineV2 && scoreCapHint > 0) tracker.step("score", 0, Math.min(scoreCapHint, saveTarget || cfg.maxResults));
  }
  else tracker.skip("score", "فروشگاهی برای امتیازدهی نبود");
  let aiScored = false;
  if (pipelineV2 || smartMode) log("امتیاز اولیه با شواهد موجود ثبت می‌شود؛ پرسش هوشمند بعد از ذخیره فقط برای فینالیست‌هاست");
  else if (await overBudget()) log("بودجهٔ هزینهٔ این کشف تمام شده است؛ امتیازدهی هوشمند انجام نشد");
  else {
    const preRaw = new Set(pre.map((t) => t.raw));
    const aiOrder = pre.length ? [...pre.map((t) => t.raw), ...fresh.filter((r) => !preRaw.has(r))] : fresh;
    aiScored = await attachAiAnswers(deps, cfg, jobNeed, aiOrder, log, requestId, {
      jobId, signal, model: job.runModels?.scoring, maxStores: MAX_PRE,
      wallMs: pipelineV2 ? discoveryScoreWallMs(requestedTotal) : undefined,
      onProgress: (done, total) => tracker.step("score", done, total, askLabel),
    });
  }
  checkpoint();
  const facts = await buildFacts(deps, requestId, fresh, buildOpts);
  if (phase3Labels || phase3Check) {
    fresh.forEach((raw, i) => applyPhase3Facts(raw, facts[i], jobNeed, { labels: phase3Labels, check: phase3Check }));
  }

  // سابقه در CRM تریبون فقط برای ۱۵ کاندید برتر پرسیده می‌شود (هر کدام یک تماس شبکه)؛ نتیجه معیار عادی پروفایل است و در ریز امتیاز می‌آید
  if (cfg.criteria.some((c) => c.enabled && c.kind === "crm_history")) {
    const crm = await getCrmAdapter(deps);
    for (let i = 0; i < facts.length; i++) facts[i].crmIntegrationActive = crm.enabled;
    if (crm.enabled) {
      const smartModeCrm = isSmartDiscoveryAnalysisMode(cfg.discoveryRun?.analysisMode);
      const crmSlice = smartModeCrm ? Math.max(1, saveTarget) : 15;
      const top = rankAll(cfg, fresh, facts, { keepExcluded: true, tieBreakers: phase4TieBreak }).filter((t) => !t.excluded).slice(0, crmSlice);
      await Promise.all(top.map(async (t) => {
        const i = fresh.indexOf(t.raw);
        try {
          const q = { domain: t.raw.domain, businessName: t.raw.name };
          if (crm.lookup) {
            const r = await crm.lookup(q);
            if (r.status === "not_found" || r.status === "no_purchases_confirmed") facts[i].crmCustomer = false;
            else if (r.customer?.externalId && r.status !== "ambiguous"
              && r.status !== "authentication_failed" && r.status !== "service_unavailable") {
              facts[i].crmCustomer = true;
            }
          } else {
            facts[i].crmCustomer = !!(await crm.findCustomer(q));
          }
        } catch { /* CRM در دسترس نیست */ }
      }));
    }
  }
  // نمرهٔ مرحلهٔ «امتیازدهی» اینجا تمام می‌شود؛ بک‌لینک و رپورتاژ مرحلهٔ جدا و پیدای خودش را دارد
  const rankOpts = { tieBreakers: phase4TieBreak };
  if (fresh.length) {
    const audit = rankAll(cfg, fresh, facts, { ...rankOpts, keepExcluded: true });
    for (const t of audit) {
      if (t.excluded) runStats.reject.profileExcluded++;
      else if (t.score < cfg.minScore) runStats.reject.lowScore++;
    }
  }
  if (fresh.length) tracker.finish("score", `${faNum(rankAll(cfg, fresh, facts, rankOpts).length)} کاندید با امتیاز`);

  const rankedAll = rankAll(cfg, fresh, facts, { ...rankOpts, keepExcluded: true });
  let ranked = smartMode
    ? sortRankedForFinalistAdmission(filterRankedForSmartAdmission(cfg, rankedAll), phase4TieBreak)
    : pipelineV2
      ? filterRankedForV2Admission(cfg, rankedAll)
      : rankAll(cfg, fresh, facts, rankOpts);
  if (phase3Check) {
    const before = ranked.length;
    ranked = ranked.filter((t) => !facts[fresh.indexOf(t.raw)]?.evidenceReview?.hardReject);
    const droppedHard = before - ranked.length;
    runStats.reject.hardReject += droppedHard;
    if (droppedHard) log(`${faNum(droppedHard)} کاندید بازارچه پس از اعتبارسنجی کنار گذاشته شد`);
  }
  const qualifiedCount = ranked.length;
  if (fresh.length) tracker.counts({ ranked: qualifiedCount, qualified: qualifiedCount });
  const acceptanceRate = fresh.length ? qualifiedCount / fresh.length : null;
  /** اسنپ‌شات قبل از تحلیل تکمیلی؛ برای partial save و deadline حفظ امتیاز رتبه‌بندی‌شده */
  rankedSnapshot = ranked;
  snapshotAiScored = aiScored;
  let pipelineEarlySaved = 0;
  if (smartMode && ranked.length && saveTarget > 0) {
    const admitted = await insertRanked(ranked, saveTarget - resumedCount);
    pipelineEarlySaved = admitted.saved;
    applySavedYields(admitted.inserted, phraseYields);
    // Scoring can reorder the committed finalists, but must not replace them with unresearched rows.
    ranked = admitted.inserted;
    rankedSnapshot = ranked;
    try {
      ranked = await patchRankedFacts(deps, ranked, requestId, buildOpts);
      if (phase3Labels || phase3Check) {
        ranked.forEach((t) => {
          const i = fresh.indexOf(t.raw);
          if (i >= 0) applyPhase3Facts(t.raw, t.facts, jobNeed, { labels: phase3Labels, check: phase3Check });
        });
      }
    } catch (e) {
      log(`مسیر کشف هوشمند: ${e instanceof Error ? e.message : "خطا"}؛ با امتیاز موجود ادامه می‌یابد`);
    }
    rankedSnapshot = ranked;
    snapshotAiScored = aiScored;
    if (pipelineEarlySaved) tracker.start("save", "به‌روزرسانی نتایج نهایی");
  }
  if (pipelineV2 && ranked.length && saveTarget > 0 && !smartMode) {
    tracker.start("save", "ذخیرهٔ سریع نتایج معتبر");
    const ins = await insertRanked(ranked, saveTarget);
    pipelineEarlySaved = ins.saved;
    if (pipelineEarlySaved > 0) {
      tracker.counts({ saved: resumedCount + pipelineEarlySaved, ranked: qualifiedCount, qualified: qualifiedCount });
      tracker.pulse("save", pipelineEarlySaved, saveTarget, `${faNum(pipelineEarlySaved)} در صف · ادامه تحلیل تخصصی`);
      log(`موتور سریع: ${faNum(pipelineEarlySaved)} تأمین‌کنندهٔ معتبر پیش از تحلیل‌های تخصصی ذخیره شد`);
    } else tracker.skip("save", "کاندیدی برای ذخیرهٔ سریع نبود");
    try {
      savedFinalists = ranked.slice(0, pipelineEarlySaved || saveTarget);
      await runSitesSeoEnrich();
      ranked = await patchRankedFacts(deps, ranked, requestId, buildOpts);
      if (phase3Labels || phase3Check) {
        ranked.forEach((t) => {
          const i = fresh.indexOf(t.raw);
          if (i >= 0) applyPhase3Facts(t.raw, t.facts, jobNeed, { labels: phase3Labels, check: phase3Check });
        });
      }
      const finals = ranked.slice(0, pipelineEarlySaved || saveTarget);
      restampLocal(finals);
      await refreshSavedRows(ranked, pipelineEarlySaved || saveTarget);
      if (!(await overBudget()) && finals.length) {
        const scored = await attachAiAnswers(deps, cfg, jobNeed, finals.map((t) => t.raw), log, requestId, {
          jobId, signal, model: job.runModels?.scoring, maxStores: finals.length,
          wallMs: discoveryScoreWallMs(finals.length),
          onProgress: (done, total) => tracker.step("score", done, total, askLabel),
        });
        if (scored) aiScored = true;
        else if (aiCriteria(cfg).length) log("هشدار: امتیازدهی هوشمند برای فینالیست‌ها کامل نشد؛ تطابق نیاز بدون پاسخ مدل باقی مانده است");
        restampLocal(finals);
        await refreshSavedRows(ranked, pipelineEarlySaved || saveTarget);
        ranked = sortRankedForFinalistAdmission(ranked, phase4TieBreak);
        const phase2Scoring = (await readSetting(db, "discovery.seoInsightsPhase2")) === true;
        if (await isScoringEngineV3Enabled(deps, cfg)) {
          await attachScoreEngineV3ForRanked(deps, requestId, finals, cfg, { includeLegacyPhase2: phase2Scoring }).catch(() => undefined);
        }
      }
    } catch (e) {
      log(`تحلیل پس از ذخیرهٔ سریع: ${e instanceof Error ? e.message : "خطا"}؛ نتایج ذخیره‌شده حفظ شدند`);
    }
  }
  const insightExec = cfg.discoveryRun?.analysisExecution;
  const insightsTopSetting = insightExec?.insightsTarget ?? (Number(await readSetting(db, "seo.insightsTop")) || 0);
  const supplementFlags = resolveDiscoverySeoSupplementFlags({
    phase1Setting: (await readSetting(db, "discovery.seoInsightsPhase1")) === true,
    phase2Setting: (await readSetting(db, "discovery.seoInsightsPhase2")) === true,
    phase3Setting: (await readSetting(db, "discovery.seoInsightsPhase3")) === true,
    scoringEngineV3: await isScoringEngineV3Enabled(deps, cfg),
    insightsTarget: insightsTopSetting,
    analysisExecution: insightExec,
  });
  if (!discoveryAllowsAutomaticSeo()) tracker.skip("insights", "تحلیل سئو فقط با درخواست روی کارت انجام می‌شود");
  else if (!fresh.length) tracker.skip("insights", "فروشگاهی برای تحلیل نبود");
  else if (signal?.aborted) tracker.skip("insights", "کشف لغو شد");
  else if (!supplementFlags.runPostRankSupplement || !(insightsTopSetting > 0)) tracker.skip("insights", "تحلیل تکمیلی سئو در تنظیمات خاموش است");
  else {
    const insightsTop = insightsTopSetting;
    tracker.start("insights", `تحلیل جامع سئو${insightExec?.modeLabel ? ` · ${insightExec.modeLabel}` : ""}`);
    if (insightsTop > 0) tracker.step("insights", 0, Math.min(insightsTop, cfg.maxResults));
    seedSeoInsightTracks(tracker, insightExec);
    try {
      const headCount = pipelineV2 && pipelineEarlySaved > 0 ? pipelineEarlySaved : ranked.length;
      const head = ranked.slice(0, headCount);
      const tail = ranked.slice(headCount);
      const [nextHead, free] = await Promise.all([
        runPostRankSeoSupplement(deps, {
          ranked: head, cfg, requestId, jobId, signal, jobNeed, buildOpts, scoringModel: job.runModels?.scoring, log, searchDedupe,
          onInsightsProgress: (d, t, detail) => tracker.step("insights", d, t, detail ?? "تحلیل جامع سئو"),
          onSeoInsightTrack: (id, patch) => tracker.seoInsightTrack(id, patch),
        }),
        runFreeFinalistChecks(deps, head, cfg.discoveryRun?.analysisExecution, signal, (id, patch) => tracker.seoInsightTrack(id, patch)),
      ]);
      ranked = [...nextHead, ...tail];
      const stampedAt = new Date().toISOString();
      for (const t of ranked.slice(0, headCount)) {
        const extra = free.get(t.raw.domain);
        if (t.raw.discoveryScores) t.facts.discoveryScores = t.raw.discoveryScores;
        t.facts = {
          ...t.facts,
          ...(extra ?? {}),
          evaluationSupplemental: { at: stampedAt, score: t.score, discoveryScores: t.facts.discoveryScores ?? t.raw.discoveryScores ?? null },
        };
      }
      const persistAfterInsights = pipelineV2 ? Math.max(pipelineEarlySaved, headCount) : headCount;
      if (persistAfterInsights > 0) {
        restampLocal(ranked.slice(0, persistAfterInsights));
        try {
          await refreshSavedRows(ranked, persistAfterInsights);
        } catch {
          /* به‌روزرسانی امتیاز پس از insights اختیاری است */
        }
      }
      tracker.finalizeSeoInsightTracks();
      const itop = insightsTopSetting || 0;
      tracker.finish("insights", `برای ${faNum(Math.min(itop, ranked.filter((t) => !t.excluded).length))} کاندید نهایی (${cfg.discoveryRun?.analysisExecution?.modeLabel ?? "پیش‌فرض"})`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      log(`تحلیل تکمیلی سئو متوقف شد (${msg})؛ ذخیره با امتیاز رتبه‌بندی ادامه می‌یابد`);
      tracker.fail("insights", `قطع شد: ${msg.slice(0, 80)}`);
      ranked = await patchRankedFacts(deps, ranked, requestId, buildOpts).catch(() => ranked);
    }
  }
  if (pipelineV2 && pipelineEarlySaved > 0) {
    tracker.pulse("save", pipelineEarlySaved, saveTarget, `${faNum(pipelineEarlySaved)} در صف · نهایی‌سازی پس از سئو`);
  }
  if (fresh.length) {
    ranked = smartMode
      ? sortRankedForFinalistAdmission(ranked.filter((t) => !t.excluded), phase4TieBreak)
      : sortRankedForFinalistAdmission(ranked, phase4TieBreak);
    tracker.counts({ ranked: qualifiedCount, qualified: qualifiedCount });
    tracker.top(ranked.slice(0, 3).map((r) => ({ name: r.raw.name, domain: r.raw.domain, score: r.score })));
    await syncCost();
  }
  const dropped = fresh.length - ranked.length;
  if (dropped > 0) log(`${faNum(dropped)} کاندید طبق فیلترهای پروفایل (حداقل امتیاز ${faNum(cfg.minScore)}، شرط‌های الزامی، فهرست حذف) کنار گذاشته شد`);

  const supplementalFinalists: typeof ranked = [];
  const ingestSupplementRaws = async (supplementRaws: RawCandidate[], label: string): Promise<number> => {
    if (!supplementRaws.length) return 0;
    runStats.rawHits += supplementRaws.length;
    tracker.counts({ rawHits: runStats.rawHits, found: tracker.p.counts.found + supplementRaws.length });
    tracker.recent(
      supplementRaws
        .filter((r) => !isMarketplace(r.domain) && !isForeignDomain(r.domain))
        .slice(0, 4)
        .map((r) => ({ name: r.name, domain: r.domain, source: r.sources[0] ?? "supplement" })),
    );
    for (const d of supplementRaws) deepScoredDomains.add(d.domain);
    for (const d of supplementRaws) knownLive.add(d.domain);
    const gapNow = saveTarget - savedCount;
    const maxPre = resolvePreScoreCap(gapNow, supplementRaws.length, acceptanceRate);
    const supRanked = await qualifyWebBatch(deps, {
      raws: supplementRaws, cfg, requestId, jobId, job, signal, log, buildOpts, rankOpts,
      phase3Labels, phase3Check, phase3WeakFirst, overBudget, maxPre, jobNeed, searchDedupe,
      deferDiscoveryScore: smartMode || pipelineV2,
    });
    if (!supRanked.length) return 0;
    applyRankedFreshYields(supRanked, phraseYields, cfg.minScore);
    const { saved: added, inserted: savedSlice } = await insertRanked(supRanked, saveTarget - savedCount);
    if (smartMode) supplementalFinalists.push(...savedSlice);
    else await discoveryScoreOnSavedSliceAfterInsert({
      pipelineV2,
      added,
      savedSlice,
      overBudget,
      deps,
      cfg,
      jobNeed,
      requestId,
      jobId,
      job,
      signal,
      log,
      buildOpts,
      phase3Labels,
      phase3Check,
      restampLocal,
      refreshSavedRows,
      fullRankedList: supRanked,
    });
    applySavedYields(savedSlice, phraseYields);
    if (added > 0) {
      const nextSaved = savedCount + added;
      tracker.counts({
        saved: nextSaved,
        ranked: Math.max(tracker.p.counts.ranked ?? 0, nextSaved),
        qualified: (tracker.p.counts.qualified ?? qualifiedCount) + supRanked.length,
      });
      log(`${label}: ${faNum(added)} کاندید تازه ذخیره شد (جمع این اجرا ${faNum(nextSaved)} از ${faNum(saveTarget)})`);
    }
    return added;
  };

  const tryDrainUnscoredFresh = async (): Promise<number> => {
    if (savedCount >= saveTarget || signal.aborted) return 0;
    if (++drainPasses > maxDrainPasses) return 0;
    const backlog = fresh.filter((r) => !deepScoredDomains.has(r.domain));
    if (!backlog.length) return 0;
    const gapNow = saveTarget - savedCount;
    const take = Math.min(backlog.length, resolvePreScoreCap(gapNow, backlog.length, acceptanceRate));
    if (take <= 0) return 0;
    log(`پردازش ${faNum(take)} کاندید بررسی‌نشدهٔ باقی‌مانده پیش از جست‌وجوی جدید`);
    return ingestSupplementRaws(backlog.slice(0, take), "کاندیدهای باقی‌مانده");
  };

  const knownLive = new Set([...knownDomains, ...fresh.map((r) => r.domain)]);

  checkpoint();
  applyRankedFreshYields(ranked, phraseYields, cfg.minScore);
  let savedCount = resumedCount + pipelineEarlySaved;
  if (!pipelineV2 && !smartMode) {
    if (ranked.length) tracker.start("save", "ذخیره در صف تأیید");
    else tracker.skip("save", "کاندیدی برای ذخیره نبود");
    if (ranked.length) {
      const ins = await insertRanked(ranked, saveTarget);
      savedCount += ins.saved;
      applySavedYields(ins.inserted, phraseYields);
      if (savedCount > 0) tracker.counts({ saved: savedCount, ranked: qualifiedCount, qualified: qualifiedCount });
    }
  } else if (!smartMode && pipelineEarlySaved === 0 && savedCount < saveTarget && ranked.length) {
    tracker.start("save", "ذخیره در صف تأیید");
    const ins = await insertRanked(ranked, saveTarget);
    savedCount += ins.saved;
    applySavedYields(ins.inserted, phraseYields);
    if (savedCount > 0) {
      tracker.counts({ saved: savedCount, ranked: qualifiedCount, qualified: qualifiedCount });
      tracker.pulse("save", savedCount, saveTarget, `${faNum(savedCount)} در صف · جمع‌بندی نهایی`);
    } else tracker.skip("save", "کاندیدی برای ذخیره نبود");
  }
  if (savedCount > 0 && tracker.p.stages.save.state === "active") {
    const gap = Math.max(0, saveTarget - savedCount);
    tracker.pulse(
      "save",
      savedCount,
      saveTarget,
      gap > 0 ? `${faNum(savedCount)} از ${faNum(saveTarget)} در صف · ${faNum(gap)} باقی‌مانده` : `${faNum(savedCount)} در صف · به‌روزرسانی جزئیات`,
    );
  }
  if ((pipelineV2 || smartMode) && savedCount > 0) {
    try { await refreshSavedRows(ranked, savedCount); } catch { /* به‌روزرسانی جزئیات اختیاری است */ }
  }
  if (savedCount > 0) tracker.counts({ saved: savedCount, ranked: Math.max(tracker.p.counts.ranked ?? 0, qualifiedCount), qualified: qualifiedCount });
  savedCount += await tryDrainUnscoredFresh();

  if (saveTarget > 0 && significantShortage(savedCount, saveTarget) && !signal.aborted && adaptiveStop !== "budget") {
    await runComplementOnce("پس از جست‌وجوی اصلی");
    for (const p of ephemeralQueries) {
      if (!phraseYields.has(p)) phraseYields.set(p, initPhraseYields([p], new Set([p])).get(p)!);
    }
  }

  const recoveredModels = new Set<string>();
  if (savedCount > 0 && saveTarget > savedCount && tracker.p.stages.save.state === "active") {
    tracker.pulse("save", savedCount, saveTarget, `تکمیل سهمیه · بررسی مسیرهای باقی‌مانده`);
  }

  const shopsToSupplementRaws = (extraFound: FoundShop[], q: string): RawCandidate[] => {
    const extraBy = new Map<string, RawCandidate>();
    for (const s of extraFound) {
      if (isMarketplace(s.domain) || shouldRejectDiscoveryCandidate(s.domain, s.evidence)) { runStats.reject.marketplace++; continue; }
      if (isForeignDomain(s.domain)) { runStats.reject.foreign++; continue; }
      if (knownLive.has(s.domain)) continue;
      if (smartMode && !verifyOffers && s.pageUrl && !relevantOffer(title, s.evidence, s.pageUrl, s.snippet)) continue;
      const tagged = { ...s, queries: [q, ...(s.queries ?? [])] };
      const rank: number | null = (s.source === "google" || s.source === "serpapi") && s.rank != null ? s.rank : null;
      const cur = extraBy.get(s.domain);
      const by = (tagged.queries ?? []).map((query) => ({ source: s.source, query, title: s.evidence?.slice(0, 200), url: s.pageUrl, rank: rank == null ? undefined : rank + 1 }));
      if (!cur) extraBy.set(s.domain, { name: s.name, domain: s.domain, city: s.city, sources: [s.source], rank, evidence: s.evidence ? [s.evidence] : [], foundBy: by });
      else {
        for (const b of by) if (!(cur.foundBy ??= []).some((x) => x.source === b.source && x.query === b.query)) cur.foundBy.push(b);
        if (!cur.sources.includes(s.source)) cur.sources.push(s.source);
      }
    }
    return [...extraBy.values()];
  };

  const webPagOk = src.google && (await discoveryWebSearchSupportsPagination(deps));

  const maxPage = smartMode && webQueries.length >= 4 ? 4 : webPagOk && await readSetting(db, "discovery.webSearchProvider") === "google_cse" ? 10 : 20;
  const dryPages = new Map<string, number>();
  let lastExtensionCount = 0;
  let preferPhrase = false;
  // Every search consumes a unique page or phrase. Round estimates are for pricing only.
  while (savedCount < saveTarget && !signal.aborted && !adaptiveStop) {
    if (await overBudget()) {
      adaptiveStop = "budget";
      log(stopMessageFa("budget"));
      break;
    }
    if (!hasTimeForSupplementRound(jobWallStart, discoveryJobDeadlineBudgetMs(jobId))) {
      const clock = jobSoftDeadlines.get(jobId);
      if (clock && clock.remainingMs() > 0 && savedCount > lastExtensionCount) {
        const decision = evaluateSoftDeadline({
          startedAt: clock.startedAt, currentEndsAt: clock.endsAtMs(), extensionsUsed: clock.extensions(),
          saved: savedCount, requested: saveTarget, lastProgressAt: tracker.p.updatedAt ?? 0, budgetOk: true,
        });
        if (decision.action === "extend") {
          lastExtensionCount = savedCount;
          clock.extend(decision.extensionMs);
          log("تمدید زمان تکمیل نتایج با حفظ فرصت بررسی بک‌لینک‌ها");
          continue;
        }
      }
      adaptiveStop = "time_reserve";
      log(stopMessageFa("time_reserve"));
      break;
    }
    const gap = saveTarget - savedCount;
    if (gap <= 0) break;
    if (tracker.p.stages.save.state === "active") {
      tracker.pulse("save", savedCount, saveTarget, `تکمیل سهمیه · ${faNum(gap)} باقی‌مانده`);
    }
    const drained = await tryDrainUnscoredFresh();
    if (drained > 0) {
      staleYieldRounds = 0;
      savedCount += drained;
      if (tracker.p.stages.save.state === "active") {
        tracker.pulse("save", savedCount, saveTarget, `${faNum(savedCount)} از ${faNum(saveTarget)} در صف`);
      }
      if (savedCount >= saveTarget) break;
      await persistAdaptiveCk();
      continue;
    }
    // Give both pagination and alternate phrases a chance before stopping a dry tail.
    if (smartMode && staleYieldRounds >= 2 * STALE_YIELD_ROUNDS_BEFORE_STOP) {
      adaptiveStop = "yield_collapsed";
      log(stopMessageFa(adaptiveStop));
      break;
    }
    const nextPage = webPagOk ? pickNextGooglePagination(phraseYields, triedPaginationKeys, gap, dryPages, maxPage) : null;
    if (nextPage && !preferPhrase) {
      const pag = nextPage;
      if (pag && !(marginalAiBreachesBudget(await jobSpendUsd(db, jobId), budgetUsd, marginalAiUsd))) {
        supplementRound++;
        preferPhrase = true;
        runStats.searchPagesExtra++;
        triedPaginationKeys.add(paginationPageKey(pag.phrase, pag.page));
        pushAdaptiveMeta(supplementRound);
        log(`صفحه‌بندی گوگل (دور ${faNum(supplementRound)}) · «${pag.phrase}» صفحه ${faNum(pag.page)} — ${pag.reason}`);
        const extraFound: FoundShop[] = [];
        try {
          extraFound.push(
            ...await searchWeb(deps, pag.phrase, log, signal, {
              requestId, jobId, page: pag.page, excludeDomains: localExcludes ? [] : [...knownLive], searchText: formatGoogleSearchPhrase(pag.phrase, needProfile), searchDedupe,
            }),
          );
        } catch (e) {
          if (signal.aborted) throw signal.reason;
          if (isSearchCreditExhaustedError(e)) {
            adaptiveStop = "search_credit";
            log(stopMessageFa("search_credit"));
            break;
          }
          log(`صفحهٔ بعدی گوگل: ${e instanceof Error ? e.message : "خطا"}`);
        }
        dryPages.set(pag.phrase, (dryPages.get(pag.phrase) ?? 0) + 1);
        const supplementRaws = shopsToSupplementRaws(await qualify(extraFound, knownLive), pag.phrase);
        if (!supplementRaws.length) {
          log("صفحهٔ بعدی گوگل دامنهٔ تازهٔ قابل‌ذخیره نیاورد");
          staleYieldRounds++;
          await persistAdaptiveCk();
          continue;
        }
        const added = await ingestSupplementRaws(supplementRaws, "صفحهٔ بعدی گوگل");
        savedCount += added;
        if (added > 0) dryPages.set(pag.phrase, 0);
        if (added > 0 && tracker.p.stages.save.state === "active") {
          tracker.pulse("save", savedCount, saveTarget, `${faNum(savedCount)} از ${faNum(saveTarget)} در صف`);
        }
        if (added === 0) staleYieldRounds++;
        else if (added > 0) staleYieldRounds = 0;
        await persistAdaptiveCk();
        continue;
      }
    }
    if (nextPage && !preferPhrase) { adaptiveStop = "budget"; break; }
    const deferred = preferPhrase && nextPage;
    preferPhrase = false;
    const pick = pickNextSupplementPhrase(phraseYields, triedSupplementKeys, needProfile, gap, !localExcludes || !src.google);
    if (!pick) {
      if (!complementGenerated && ephemeralQueries.length < complementCap && gap >= 2) {
        const ok = await runComplementOnce("پیش از تکمیلی");
        if (ok) continue;
      }
      if (deferred) continue;
      if (!adaptiveStop) {
        adaptiveStop = staleYieldRounds >= STALE_YIELD_ROUNDS_BEFORE_STOP ? "yield_collapsed" : "no_paths";
        log(stopMessageFa(adaptiveStop));
      }
      break;
    }
    if (marginalAiBreachesBudget(await jobSpendUsd(db, jobId), budgetUsd, marginalAiUsd) && (src.ai || src.google)) {
      adaptiveStop = "budget";
      log("بودجهٔ باقی‌مانده برای جست‌وجوی تکمیلی کافی نیست");
      break;
    }
    supplementRound++;
    runStats.searchPhrasesSupplement++;
    pushAdaptiveMeta(supplementRound);
    const q = pick.phrase;
    triedSupplementKeys.add(q);
    const y = phraseYields.get(q) ?? [...phraseYields.values()].find((x) => x.phrase === q);
    if (y) y.triedSupplement++;
    log(`جست‌وجوی تکمیلی (دور ${faNum(supplementRound)}) · «${q}» — ${pick.reason}`);
    const extraFound: FoundShop[] = [];
    if (src.google) {
      try {
        extraFound.push(...await searchWeb(deps, q, log, signal, { requestId, jobId, excludeDomains: localExcludes ? [] : [...knownLive], searchText: formatGoogleSearchPhrase(q, needProfile), searchDedupe }));
      } catch (e) {
        if (signal.aborted) throw signal.reason;
        if (isSearchCreditExhaustedError(e)) {
          adaptiveStop = "search_credit";
          log(stopMessageFa("search_credit"));
          break;
        }
        log(`تکمیلی گوگل: ${e instanceof Error ? e.message : "خطا"}`);
      }
    }
    if (src.ai && aiNeed && (!smartMode || !src.google || found.some(h => h.source.startsWith("ai"))) && !(await overBudget())) {
      try {
        const pv = (await aiConfig(deps))?.provider;
        const configured = pv ? [providerModel(pv, "search")] : src.aiModels;
        const healthy = configured.filter(model => outcomes.get(`ai:${model}`) === null && !recoveredModels.has(model));
        // Prefer responsive models. Only give a timed-out model a new phrase when
        // no healthy alternative exists, once per run and within the approved budget.
        const m = healthy.length ? healthy[(supplementRound - 1) % healthy.length]
          : configured.find(model => !recoveredModels.has(model)
            && /مهلت|زمان مجاز|timed? ?out/i.test(outcomes.get(`ai:${model}`) ?? ""));
        if (m && !healthy.length) {
          recoveredModels.add(m);
          log(`جست‌وجوی تکمیلی «${m}» با عبارت جدید پس از تأخیر منبع`);
        }
        if (m) {
          if (smartMode && src.google) recoveredModels.add(m);
          extraFound.push(
            ...await searchWithAiModel(deps, m, aiNeed, [q], requestId, log, {
              signal: smartMode && src.google ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : signal,
              jobId, webResults: src.webResults, resultTarget: gap, knownDomains: [...knownLive],
            }),
          );
        }
      } catch (e) {
        if (signal.aborted) throw signal.reason;
        log(`تکمیلی هوش مصنوعی: ${e instanceof Error ? e.message : "خطا"}`);
      }
    }
    const supplementRaws = shopsToSupplementRaws(await qualify(extraFound, knownLive), q);
    if (!supplementRaws.length) {
      log("جست‌وجوی تکمیلی دامنهٔ تازهٔ قابل‌ذخیره نیاورد");
      staleYieldRounds++;
      await persistAdaptiveCk();
      continue;
    }
    const added = await ingestSupplementRaws(supplementRaws, "تکمیلی");
    savedCount += added;
    if (added > 0 && tracker.p.stages.save.state === "active") {
      tracker.pulse("save", savedCount, saveTarget, `${faNum(savedCount)} از ${faNum(saveTarget)} در صف`);
    }
    if (added === 0) staleYieldRounds++;
    else if (added > 0) staleYieldRounds = 0;
    await persistAdaptiveCk();
  }

  if (saveTarget <= 0 || savedCount >= saveTarget) adaptiveStop = adaptiveStop ?? "target_met";

  // Score committed rows together so each extra search page does not wait on a model call.
  if (smartMode && !signal.aborted && (ranked.length || supplementalFinalists.length)) {
    const finals = [...ranked, ...supplementalFinalists];
    try {
      if (!(await overBudget())) {
        aiScored = await discoveryScoreOnSavedSliceAfterInsert({
          pipelineV2: true, added: finals.length, savedSlice: finals, fullRankedList: finals,
          overBudget, deps, cfg, jobNeed, requestId, jobId, job, signal, log, buildOpts,
          phase3Labels, phase3Check, restampLocal, refreshSavedRows,
        });
        snapshotAiScored = aiScored;
      }
    } catch (e) {
      if (signal.aborted) throw signal.reason;
      log("امتیازدهی هوشمند کامل نشد؛ امتیاز اولیه و شواهد ذخیره شدند");
    }
  }

  // Wait for supplemental rounds as well. Conflicts and earlier runs must never consume this budget.
  if (smartMode && !savedCount) tracker.skip("seo", "سایت تازه‌ای برای بررسی نبود");
  if (smartMode && savedCount && !signal.aborted) {
    try {
      tracker.start("seo", "بررسی مستقل رسانه‌ها و بک‌لینک‌ها");
      const ratioSetting = await readSetting(db, "discovery.offpageInlineTargetRatio");
      const offpageTarget = discoveryOffpageInlineTargetRatio(
        typeof ratioSetting === "number" || typeof ratioSetting === "string" ? ratioSetting : null,
      );
      const offpageDeadline = Date.now() + discoveryOffpageInlineWaitMs(savedCount);
      let pendingTasks = 0;
      do {
        const slice = await db.select({ id: discoveryCandidates.id, jobId: discoveryCandidates.jobId, facts: discoveryCandidates.facts })
          .from(discoveryCandidates).where(eq(discoveryCandidates.jobId, jobId));
        const scanRows = slice.map(row => {
          const facts = row.facts as unknown as import("@triboon/shared").CandidateFacts;
          return { id: row.id, jobId: row.jobId, seoFacts: facts.seo };
        });
        const offpage = offpageSummary(scanRows, jobId);
        if (offpage.total > 0 && offpage.processed / offpage.total >= offpageTarget) break;
        if (offpage.total > 0 && !offpage.pending.length) break;
        const [count] = await db.execute<{n: number}>(sql`select count(*)::int as n from offpage_tasks t
          join discovery_candidates c on c.id=t.candidate_id where c.job_id=${jobId}`);
        pendingTasks = count.n;
        if (!pendingTasks && !offpage.pending.length) break;
        if (signal.aborted) break;
        kickOffpage(deps);
        const remain = offpage.total > 0 ? Math.max(0, Math.ceil(offpageTarget * offpage.total) - offpage.processed) : pendingTasks;
        tracker.pulse("seo", offpage.processed, offpage.total || savedCount,
          offpage.total ? `بک‌لینک و رپورتاژ · ${faNum(offpage.processed)} از ${faNum(offpage.total)}` : `در صف بررسی · ${faNum(pendingTasks)}`);
        const sleepMs = remain > 8 ? 500 : 300;
        await new Promise(resolve => setTimeout(resolve, sleepMs));
      } while (Date.now() < offpageDeadline);
      const rows = await db.select().from(discoveryCandidates).where(eq(discoveryCandidates.jobId, jobId));
      const work = rows.map(row => {
        const facts = row.facts as unknown as import("@triboon/shared").CandidateFacts;
        const raw: RawCandidate = {
          domain: row.domain, name: row.name, city: row.city, sources: row.source.split("+"),
          evidence: row.evidence ? [row.evidence] : [], rank: null, seo: facts.seo, seoAnalysis: facts.seoAnalysis,
        };
        return { raw, facts };
      });
      const ok = work.filter(t => t.facts.seo?.scan?.status === "done" && !t.facts.seo.authorityPending);
      const failed = work.filter(t => ["partial", "failed"].includes(t.facts.seo?.scan?.status ?? ""));
      const counts = { total: work.length, ok: ok.length, budgetSkipped: 0, failedCount: failed.length, cacheHits: 0,
        withSignal: work.filter(t => t.facts.seo?.referringHosts).length };
      if (signal.aborted) throw signal.reason;
      const seoOutcome = discoverySeoStageOutcome(counts);
      lastDiscoverySeoPass = { at: new Date().toISOString(), ...counts };
      const seoDetail = formatDiscoverySeoStageDetail({
        ...counts,
        failedReasons: failed.map(t => t.facts.seoNote || "گزارش ناقص"),
      });
      const rescored = rankAll(cfg, work.map(t => t.raw), work.map(t => ({
        ...t.facts, seo: t.raw.seo, seoNote: t.raw.seoNote, seoActivityStatus: t.raw.seoActivityStatus,
      })), { keepExcluded: true, tieBreakers: phase4TieBreak });
      try {
        const includeLegacyPhase2 = (await readSetting(db, "discovery.seoInsightsPhase2")) === true;
        await attachScoreEngineV3ForRanked(deps, requestId, rescored, cfg, { includeLegacyPhase2 });
      } catch {
        log("به‌روزرسانی امتیازهای تکمیلی انجام نشد. شواهد و امتیاز معیارهای پروفایل ذخیره می‌شوند.");
      }
      await refreshSavedRows(rescored, rescored.length);
      tracker.top(rescored.slice(0, 3).map(({ raw, score }) => ({ name: raw.name, domain: raw.domain, score })));
      const finalScanRows = rows.map(row => {
        const facts = row.facts as unknown as import("@triboon/shared").CandidateFacts;
        return { id: row.id, jobId: row.jobId, seoFacts: facts.seo };
      });
      const finalOffpage = offpageSummary(finalScanRows, jobId);
      const [taskCount] = await db.execute<{ n: number }>(sql`select count(*)::int as n from offpage_tasks t
        join discovery_candidates c on c.id=t.candidate_id where c.job_id=${jobId}`);
      const backgroundWork = finalOffpage.pending.length > 0 || (taskCount?.n ?? 0) > 0;
      if (backgroundWork) {
        const remain = Math.max(finalOffpage.pending.length, taskCount?.n ?? 0);
        tracker.finish("seo", `بررسی ${faNum(remain)} سایت در پس‌زمینه ادامه دارد. گزارش هر سایت در کارت آن به‌روز می‌شود.`, { outcome: "partial" });
      } else if (finalOffpage.issues.length || finalOffpage.limited) {
        tracker.finish("seo", `${faNum(finalOffpage.processed)} سایت بررسی شد · ${faNum(finalOffpage.completed)} کامل · ${faNum(finalOffpage.limited)} با دادهٔ محدود · ${faNum(finalOffpage.issues.length)} نیازمند پیگیری`, { outcome: "partial" });
      } else if (!counts.ok && counts.total > 0) tracker.fail("seo", seoDetail);
      else tracker.finish("seo", seoDetail, { outcome: seoOutcome });
    } catch (e) {
      if (signal.aborted) throw signal.reason;
      tracker.fail("seo", "بررسی بک‌لینک و رپورتاژ کامل نشد");
      log(e instanceof Error ? e.message : "خطای بررسی بک‌لینک");
    }
  }

  let shortageReason: string | null = null;
  if (saveTarget > 0 && savedCount < saveTarget) {
    const stop = adaptiveStop as AdaptiveStopCode | null;
    if (stop) {
      shortageReason = stopMessageFa(stop, { saved: savedCount, requested: saveTarget });
    } else if (ranked.length === 0 && supplementRound === 0 && savedCount === 0) {
      shortageReason = "جست‌وجو نتیجهٔ وب واجد شرایط نیاورد";
    } else if (dropped > 0) {
      shortageReason = `پس از فیلتر پروفایل فقط ${faNum(savedCount)} از ${faNum(saveTarget)} هدف این اجرا ذخیره شد (حداقل امتیاز ${faNum(cfg.minScore)})`;
    } else {
      shortageReason = "با جست‌وجوی اصلی و تکمیلی به تعداد درخواستی این اجرا نرسیدیم";
    }
    log(`این اجرا: ${faNum(savedCount)} از ${faNum(saveTarget)} تازه — ${shortageReason}`);
  } else if (ranked.length < 3 && saveTarget > 0) log("نتیجهٔ وب کم بود؛ برای دامنه‌های بیشتر دوباره کشف بزنید");

  let queuedEnrichment = 0;
  if (!smartMode && savedCount > 0 && job.startedBy) {
    queuedEnrichment = await queueEnrichmentForDiscoveryJob(deps, {
      jobId,
      requestId,
      userId: job.startedBy,
      limit: savedCount,
    }).catch(() => 0);
    if (queuedEnrichment > 0) log(`تکمیل خودکار پس از کشف برای ${faNum(queuedEnrichment)} کاندید در صف پس‌زمینه`);
  }
  if (savedCount > 0) {
    const saveDetail = queuedEnrichment > 0
      ? `${faNum(savedCount)} در صف · تکمیل خودکار ${faNum(queuedEnrichment)} کاندید`
      : `${faNum(savedCount)} کاندید وب در صف تأیید`;
    tracker.finish("save", saveDetail);
  } else if (ranked.length) tracker.finish("save", "همهٔ کاندیدها از قبل در صف بودند یا تکراری بودند");
  tracker.counts({ saved: savedCount, ranked: Math.max(ranked.length, savedCount) });
  pushAdaptiveMeta(supplementRound);
  runStats.searchPagesExtra = Math.max(runStats.searchPagesExtra, triedPaginationKeys.size);
  const telemetry = {
    uniqueDomains: runStats.uniqueDomains,
    rawHits: runStats.rawHits,
    qualified: tracker.p.counts.qualified ?? qualifiedCount,
    reject: runStats.reject,
    searchPhrasesMain: runStats.searchPhrasesMain,
    searchPhrasesSupplement: runStats.searchPhrasesSupplement,
    searchPagesExtra: runStats.searchPagesExtra,
    gap: Math.max(0, saveTarget - savedCount),
    priorQueued,
    savedThisRun: savedCount,
  };
  tracker.adaptive({
    ephemeralQueries: [...ephemeralQueries],
    complementCount: ephemeralQueries.length,
    supplementRound,
    stopCode: adaptiveStop,
    stopMessage: adaptiveStop ? stopMessageFa(adaptiveStop, { saved: savedCount, requested: saveTarget }) : null,
    searchPagesExtra: runStats.searchPagesExtra,
  });
  const insightsStage = tracker.p.stages.insights?.state;
  const supplementalAnalysisIncomplete = insightsStage === "failed" || insightsStage === "active";
  const quotaMet = savedCount >= saveTarget && saveTarget > 0;
  tracker.outcome({
    requested: requestedTotal,
    saved: savedCount,
    shortageReason: quotaMet && supplementalAnalysisIncomplete ? null : shortageReason,
    stopCode: adaptiveStop,
    telemetry,
    quotaMet,
    supplementalAnalysisIncomplete: supplementalAnalysisIncomplete || undefined,
  });
  checkpoint();

  const cost = await syncCost();
  const estimated = (job.estimate as { usdTypical?: number } | null)?.usdTypical;
  const detail = cost.aiUnknownTokens ? ` · ${faNum(cost.aiUnknownTokens)} توکن بدون قیمت دلاری` : "";
  const searchNote = formatJobSearchCredits(cost) ? ` · جست‌وجوی وب: ${formatJobSearchCredits(cost)}` : "";
  if (cost.displayUsd > 0 || cost.aiUnknownTokens || estimated) {
    log(`هزینهٔ هوش مصنوعی این کشف $${cost.displayUsd.toFixed(4)}${estimated ? ` (برآورد ≈ $${estimated.toFixed(2)})` : ""}${searchNote}${detail}`);
  }
  const enrichTopFinal = Number(await readSetting(db, "discovery.enrichTop"));
  if (!smartMode && savedCount > 0 && enrichTopFinal > 0 && !signal.aborted) {
    const supplementalLabel = "تکمیل تحقیق تماس و معرفی";
    try {
      const reportSupplemental = (done: number, total: number) => {
        const detail = `${supplementalLabel} · ${faNum(done)} از ${faNum(total)}`;
        if (tracker.p.stages.save.state === "active") tracker.pulse("save", done, total, detail);
        else tracker.detail("save", detail);
      };
      reportSupplemental(0, savedCount);
      const profileDone = await enrichSavedCandidatesForJob(deps, {
        jobId,
        requestId,
        maxResults: saveTarget,
        model: job.runModels?.profile,
        signal,
        onProgress: (done, total) => reportSupplemental(done, total),
      });
      const enrichMsg = profileDone > 0 ? `${faNum(profileDone)} شرکت تحقیق شد` : "همه از قبل آماده بودند";
      reportSupplemental(profileDone > 0 ? profileDone : savedCount, savedCount);
      tracker.note(`${supplementalLabel}: ${enrichMsg}`, "save");
      if (profileDone > 0) log(`تماس و معرفی: ${faNum(profileDone)} شرکت در این اجرا تکمیل شد`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "خطا";
      log(`تحقیق تماس و معرفی: ${msg}`);
      tracker.note(`${supplementalLabel}: ${msg}`, "save");
    }
  }
  await tracker.flush();
  await writing;
  await db.update(discoveryJobs).set({ status: "done", finishedAt: new Date(), log: lines, aiScored, costUsd: String(cost.budgetAiUsd || cost.displayUsd) }).where(mine);
  } catch (e) {
    if (await savePartialOnDeadline(deps, { e, signal, jobId, requestId, mine, ranked: rankedSnapshot, aiScored: snapshotAiScored, cfg, lines, log, tracker, writing, pipelineV2 })) return;
    throw e;
  }
}

function savedForJob(db: AppDeps["db"], jobId: number) {
  return db.select({ domain: discoveryCandidates.domain, name: discoveryCandidates.name })
    .from(discoveryCandidates).where(eq(discoveryCandidates.jobId, jobId)).orderBy(discoveryCandidates.id);
}

/** ذخیرهٔ کاندیدهای امتیازدار وقتی مهلت کل کشف تمام شده (نه لغو). */
export async function savePartialOnDeadline(
  deps: AppDeps,
  ctx: {
    e: unknown; signal: AbortSignal; jobId: number; requestId: number; mine: ReturnType<typeof and>;
    ranked: ReturnType<typeof rankAll> | null; aiScored: boolean; cfg: ReturnType<typeof sanitizeConfig>;
    lines: string[]; log: (m: string) => void; tracker: ProgressTracker; writing: Promise<unknown>;
    pipelineV2?: boolean;
  },
): Promise<boolean> {
  const { db } = deps;
  if (!(ctx.e instanceof JobStopped) || ctx.e.cancelled || !/زمان کشف تمام شد/.test(ctx.e.message)) return false;
  if ((await readSetting(db, "discovery.savePartialOnDeadline")) !== true) return false;
  if (!ctx.ranked?.length) return false;
  const ranked = filterRankedForPartialSaveAdmission(ctx.cfg, ctx.ranked, ctx.pipelineV2 === true);
  if (!ranked.length) return false;
  ctx.log("زمان کشف تمام شد؛ کاندیدهای آمادهٔ این مرحله ذخیره می‌شوند (اجرای جزئی).");
  ctx.log(discoveryUserMessage(ctx.e, { partialSaved: true }));
  const existing = new Set((await savedForJob(db, ctx.jobId)).map((r) => r.domain));
  const pending = ranked.filter((r) => !existing.has(r.raw.domain)).slice(0, Math.max(0, ctx.cfg.maxResults - existing.size));
  const smart = isSmartDiscoveryAnalysisMode(ctx.cfg.discoveryRun?.analysisMode ?? ctx.cfg.discoveryRun?.analysisExecution?.mode);
  if (pending.length) await db.transaction(async tx => {
    const created = await tx.insert(discoveryCandidates).values(pending.map(({ raw, score, reason, breakdown, facts: f }) => ({
    jobId: ctx.jobId, requestId: ctx.requestId, name: smart ? supplierBrand(raw.name, raw.domain, raw.evidence[0]) : raw.name.slice(0, 200), domain: raw.domain, city: raw.city ?? null, source: raw.sources.join("+"), evidence: raw.evidence[0]?.slice(0, 300) ?? null,
    score, aiReason: reason, breakdown, facts: { ...f, siteText: f.siteText ? f.siteText.slice(0, 12000) : null, partialRun: true, ...(smart ? { seo: { ...f.seo, scan: { status: "queued", deep: false } } } : {}) } as unknown as Record<string, unknown>,
    existingSupplierId: raw.existingSupplierId ?? null,
  }))).onConflictDoNothing().returning({ id: discoveryCandidates.id });
    if (smart && created.length) await tx.execute(sql`insert into offpage_tasks(candidate_id)
      values ${sql.join(created.map(r => sql`(${r.id})`),sql`,`)}`);
  });
  if (smart && pending.length) kickOffpage(deps);
  const saved = ctx.tracker.recordFinalized(await savedForJob(db, ctx.jobId), ctx.cfg.maxResults);
  ctx.tracker.outcome({
    requested: ctx.cfg.maxResults,
    saved,
    shortageReason: "زمان کشف تمام شد؛ ذخیرهٔ جزئی",
    stopCode: "deadline",
    quotaMet: saved >= ctx.cfg.maxResults,
  });
  ctx.tracker.counts({ saved, ranked: ranked.length });
  const cost = await jobCostBreakdown(deps, ctx.jobId);
  ctx.tracker.cost(cost.displayUsd, cost);
  await ctx.tracker.flush();
  await ctx.writing;
  await db.update(discoveryJobs).set({
    status: "done", finishedAt: new Date(), log: ctx.lines, aiScored: ctx.aiScored,
    costUsd: String(cost.budgetAiUsd || cost.displayUsd),
    checkpoint: sql`coalesce(${discoveryJobs.checkpoint}, '{}'::jsonb) || '{"partial":true,"partialReason":"deadline"}'::jsonb`,
  }).where(ctx.mine);
  return true;
}

export const latestJob = (db: AppDeps["db"], requestId: number) =>
  db.select().from(discoveryJobs).where(eq(discoveryJobs.requestId, requestId)).orderBy(desc(discoveryJobs.id)).limit(1);
