import { reviewDirectoryEvidence, discoveryMaxResultsForbidden, DISCOVERY_MIN_RESULTS_ADMIN_ONLY } from "@triboon/shared";
import { assertRequestAccess, guardRequest, leadScope, requestScope } from "../auth/request-scope";
import { supplierBrand, scoresForSupplierCard, stampAnalysisExecutionOnRun } from "@triboon/shared";
import { searchCreditsEstimate, SERPER_FUEL_BLOCK_MESSAGE } from "../discovery/search-usage";
import { plannedSearchCredits } from "../discovery/search-cost-plan";
import { Hono } from "hono";
import { and, desc, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { aiCriteria, applyOverrides, can, isDiscoveryLandingFresh, normalizeOpsQueryDomain, sanitizeConfig, squashKey, type BarterOrg, type ScoringOverrides, type SeoFacts, type SupplierDataSource, type SupplierEvidenceReview } from "@triboon/shared";
import { applyBudgetReservationSettle } from "../discovery/budget-settle";
import { barterRequests, companyProfiles, discoveryCandidates, discoveryJobs, discoverySourceRuns, leads, products, suppliers } from "../db/schema";
import { assertCanManageDiscoveryResults, hideDiscoveryResults, hiddenDomainsForRequest, listHiddenDiscoveryResults, unhideDiscoveryByKeys } from "../lib/discovery-hide";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { intParam } from "../lib/validate";
import { requireAuth, requirePerm } from "../auth/middleware";
import { ensureActiveLead } from "../lib/lead-pipeline";
import { JobConflict, cancelOwnedJob, enqueueJob, kickWorker } from "../discovery/runner";
import { requestCancel } from "../discovery/queue";
import { attachPreJobAiUsage, jobCostBreakdown } from "../discovery/job-cost";
import { classifyCandidateOrigin, discoveryAllowsAutomaticSeo, discoveryJobBudgetCapUsd, discoveryStartNeedsReconfirm, mergeAcceptedUsdIntoEstimate } from "@triboon/shared";
import { countQuotaDiscoveryCandidates } from "../discovery/known";
import { loadDiscoveryFeed } from "../discovery/feed";
import { discoveryRunsForRequest, loadDiscoveryJobsContext } from "../discovery/job-history";
import { loadDiscoverySupplierContext } from "../discovery/supplier-context";
import { ensureCatalogAnchorCandidate } from "../discovery/catalog-anchor";
import { searchModelProblems, sourcesAvailable, usableSources } from "../discovery/availability";
import { isForeignDomain, isMarketplace } from "../discovery/sources";
import { readSecret, readSetting } from "./settings";
import { normalizeDomain, WEB_RESULTS_DEFAULT } from "@triboon/shared";
import { loadProfile } from "../scoring/profiles";
import { scoringProfiles as scoringProfilesT } from "../db/schema";
import { loadNeed } from "../scoring/need";
import { loadNeedForManualRescore, needChangedSubstantially, readJobNeedSnapshot } from "../scoring/need-snapshot";
import { suggestFromLeads } from "../catalog/tagging";
import { MAX_QUERIES } from "../discovery/queries";
import { prepareDiscoveryJobSnapshot } from "../discovery/analysis-run-snapshot";
import { analysisExecutionClampPaidSeo } from "../discovery/pipeline-v2";
import { aiCredentialsHealth } from "../ai/credentials";
import { applyDiscoverySourceDefaults } from "../discovery/source-defaults";
import { reconcileOffpageFactsForRequest } from "../discovery/reconcile-offpage-facts";
import { attachSeoFacts } from "../scoring/seo";
import { attachSeoDiscoveryScores } from "../scoring/seo-discovery-scores";
import { attachScoreEngineV3ForRanked } from "../scoring/attach-score-engine-v3";
import { effectiveSeoDiscoveryWeights, parseSeoDiscoveryScoreWeights, SEO_DISCOVERY_WEIGHT_SETTING_KEY, stampScoringV3DiscoveryRun, type SeoDiscoveryScores } from "@triboon/shared";
import { attachAiAnswers, attachSiteText, buildFacts, rankAll, type RawCandidate } from "../scoring/rank";
import { asc } from "drizzle-orm";
import { ARCHIVED_MSG } from "./requests";
import { HTTPException } from "hono/http-exception";
import { enrichMany, loadProfileNames, loadProfiles, syncProfileContacts } from "../discovery/enrich";
import { candidateEnrichmentRoutes } from "../discovery/candidate-enrichment/routes";
import { loadBrokenLinkCheckFields, refreshBrokenLinkCheckForDomain } from "../scoring/seo-broken-links-service";
import { opsEnabled, loadOpenPageScoreFields, refreshOpenPageScoreForDomain } from "../scoring/seo-open-page-score-service";
import type { SeoBrokenLinkCheckField, SeoOpenPageScoreField } from "@triboon/shared";
import { normalizeBrokenLinkDomain } from "@triboon/shared";
import { suggestSupplierProducts } from "../catalog/tagging";
import { cleanQueries, loadRequestForQuery, prepareQueries, resolveQueries, suggestQueries } from "../discovery/queries";
import { buildQueryUsagePlan } from "../discovery/query-phrases";
import { OverridesSchema } from "../scoring/schema";
import { estimateDiscovery, dailyCapRemainingUsd } from "../discovery/estimate";
import { generateQuestions } from "../discovery/clarify";
import { aiConfig, queryModelOverride } from "../ai/llm";
import { providerModel, roleForPurpose } from "../ai/providers";
import type { DiscoveryAnalysisExecution, ScoringConfig } from "@triboon/shared";

/** مدل مرحلهٔ آماده‌سازی (عبارت‌ها و سوال‌های روشن‌ساز) که کاربر کنار دکمهٔ پیشنهاد انتخاب کرده؛ خالی = تنظیمات سیستم. روی جست‌وجوی فروشگاه و امتیازدهی اثری ندارد. */
const QueryModel = z.string().trim().regex(/^[\w.\-:/@]{3,100}$/).optional();
/** مدل امتیازدهی هوشمند و تحقیق شرکت فقط برای همین اجرا؛ خالی = مدل اصلی. */
const RunModels = z.object({ scoring: QueryModel, profile: QueryModel }).optional();

/**
 * نام تأمین‌کننده‌ای که از کشف ساخته می‌شود: نام فروشگاه، اگر منبعش معتبر است (ترب، ایمالز، ایجنت یا مدل هوش مصنوعی که نام را از صفحه می‌آورد)؛
 * وگرنه دامنه. نتیجهٔ گوگل و جست‌وجوی وب عنوان صفحه است و نام برند نیست.
 */
const shopName = (source: string, name: string, domain: string, verifiedName?: string) => {
  if (verifiedName) return verifiedName.slice(0, 120);
  const n = name.trim();
  return /(^|\+)(torob|emalls|agent:|ai:)/.test(source) && n && n.toLowerCase() !== domain ? n.slice(0, 120) : domain;
};

/** اگر هیچ منبع روشن و آماده‌ای نیست، کشف بی‌صدا خالی تمام می‌شد؛ همین‌جا دلیلش را می‌گوییم. */
async function assertUsableSources(deps: AppDeps, cfg: ScoringConfig) {
  if (usableSources(cfg, await sourcesAvailable(deps)).length > 0) return;
  fail(409, cfg.sources.ai && !cfg.sources.aiModels.length
    ? "جست‌وجوی هوش مصنوعی روشن است ولی مدلی انتخاب نشده؛ در «سفارشی‌سازی» مدل انتخاب کنید"
    : "هیچ منبع آماده‌ای برای کشف نیست؛ کلید و مدل هوش مصنوعی را در تنظیمات وارد کنید یا یک منبع دیگر را روشن کنید");
}

function assertDiscoveryMaxResults(role: string, maxResults: number) {
  if (discoveryMaxResultsForbidden(role, maxResults)) {
    fail(403, `تعداد کمتر از ${DISCOVERY_MIN_RESULTS_ADMIN_ONLY} سایت فقط برای مدیر سیستم مجاز است`);
  }
}

async function assertSerperFuelForCfg(
  deps: AppDeps,
  cfg: ScoringConfig,
  role: string,
  googlePhrases: number,
  exec: DiscoveryAnalysisExecution | null,
) {
  const credits = await searchCreditsEstimate(deps, plannedSearchCredits({
    googleSource: !!cfg.sources.google,
    googlePhrases,
    maxResults: cfg.maxResults,
    exec,
    openPageRankConfigured: !!(await readSecret(deps, "seo.openPageRankKey")),
    includeAutomaticSeo: true,
    analysisMode: cfg.discoveryRun?.analysisMode ?? exec?.mode ?? null,
  }), { googleSource: !!cfg.sources.google, userRole: role });
  if (credits?.serperBlockedForUser) fail(409, SERPER_FUEL_BLOCK_MESSAGE);
}

/** نیاز بسته یا آرشیوشده کشف نمی‌خواهد. */
/** تکمیل کسری: snapshot و سقف همان اجرای مرجع؛ سهمیه از شمارش زندهٔ همین نیاز. */
async function resolveContinueFromJob(deps: AppDeps, requestId: number, continueFromJobId: number) {
  const { db } = deps;
  const [basis] = await db
    .select({
      id: discoveryJobs.id,
      status: discoveryJobs.status,
      profileId: discoveryJobs.profileId,
      profileSnapshot: discoveryJobs.profileSnapshot,
      requestId: discoveryJobs.requestId,
      checkpoint: discoveryJobs.checkpoint,
      progress: discoveryJobs.progress,
    })
    .from(discoveryJobs)
    .where(and(eq(discoveryJobs.id, continueFromJobId), eq(discoveryJobs.requestId, requestId)));
  if (!basis) fail(404, "اجرای مرجع برای تکمیل کسری پیدا نشد");
  if (basis.status !== "done" && basis.status !== "failed" && basis.status !== "cancelled") {
    fail(409, "تکمیل کسری فقط پس از پایان اجرای مرجع ممکن است");
  }
  if (!basis.profileSnapshot) fail(409, "snapshot تنظیمات این اجرا موجود نیست");
  const storedNeed = readJobNeedSnapshot(basis as never);
  if (!storedNeed) fail(409, "این اجرا snapshot نیاز ندارد؛ تکمیل کسری فقط برای کشف‌هایی با ثبت زمینهٔ نیاز ممکن است.");
  const live = await loadNeed(db, requestId);
  if (needChangedSubstantially(storedNeed, live)) {
    fail(409, "محتوای نیاز از زمان اجرای مرجع تغییر کرده است؛ تکمیل کسری با snapshot قبلی ممکن نیست. یک کشف تازه بزنید.");
  }
  const cfg = sanitizeConfig(basis.profileSnapshot);
  // Modern targets count new domains per run. Later top-ups also consume this gap.
  const tel = basis.progress?.outcome?.telemetry;
  const perRun = tel && tel.savedThisRun != null && tel.savedThisRun + tel.gap === cfg.maxResults;
  const queuedTotal = await countQuotaDiscoveryCandidates(db, requestId, perRun ? basis.id : undefined);
  const gap = Math.max(0, cfg.maxResults - queuedTotal);
  if (gap <= 0) fail(409, "این اجرا به تعداد هدف خود رسیده؛ کسری برای تکمیل نیست");
  // Older runs without a mode are displayed as smart. Use the same policy for
  // the quote and worker, including when a previous smart run fetched sites.
  const mode = cfg.discoveryRun?.analysisMode ?? cfg.discoveryRun?.analysisExecution?.mode ?? "smart";
  const cfgContinue = mode === "smart"
    ? { ...cfg, maxResults: gap, discoveryRun: stampAnalysisExecutionOnRun({ ...cfg.discoveryRun, analysisMode: mode }, gap) }
    : { ...cfg, maxResults: gap };
  return { basis, cfg: cfgContinue, gap, queued: queuedTotal, profileId: basis.profileId, usesPriorSnapshot: true as const };
}

async function assertOpenRequest(deps: AppDeps, requestId: number) {
  const [st] = await deps.db.select({ status: barterRequests.status, archivedAt: barterRequests.archivedAt }).from(barterRequests).where(eq(barterRequests.id, requestId));
  if (!st) fail(404, "نیاز پیدا نشد");
  if (st.archivedAt) fail(409, ARCHIVED_MSG);
  if (st.status === "done" || st.status === "cancelled") fail(409, "این نیاز بسته شده است؛ کشف برایش اجرا نمی‌شود");
}

/** همان دامنهٔ دیدن نیاز در فهرست (غیر pipeline فقط سازمان خود). */
async function assertRequestDiscoveryVisible(deps: AppDeps, user: AppEnv["Variables"]["user"], requestId: number) {
  const [row] = await deps.db
    .select({ organizationId: barterRequests.organizationId })
    .from(barterRequests)
    .where(eq(barterRequests.id, requestId));
  if (!row) fail(404, "نیاز پیدا نشد");
  if (!can(user.role, "pipeline.work") && row.organizationId !== user.organizationId) fail(404, "نیاز پیدا نشد");
}

export function discoveryRoutes(deps: AppDeps) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .use(requireAuth(deps), requirePerm("pipeline.work"))

    .post("/start", async (c) => {
      const { requestId, profileId, overrides: rawOverrides, mode, force, confirmedQueries, acceptedUsd, queryModel, models, continueFromJobId } = await parseBody(c, z.object({ requestId: z.number().int().positive(), profileId: z.number().int().positive().nullable().optional(), overrides: OverridesSchema.optional(), mode: z.enum(["builtin", "agent"]).optional(), force: z.boolean().optional(), confirmedQueries: z.array(z.string().max(400)).max(MAX_QUERIES).optional(), acceptedUsd: z.number().min(0).max(1000).optional(), queryModel: QueryModel, models: RunModels, continueFromJobId: z.number().int().positive().optional() }));
      await assertRequestAccess(db, c.var.user, requestId);
      // منبع‌ها، مدل‌ها و تعداد محصول هزینه می‌سازند؛ فقط کسی که تنظیم کشف را دارد می‌تواند برای یک اجرا عوضشان کند
      let overrides = rawOverrides && !can(c.var.user.role, "discovery.configure") ? { ...rawOverrides, sources: undefined } : rawOverrides;
      const forQuery = await loadRequestForQuery(deps, requestId);
      if (!forQuery) fail(404, "نیاز پیدا نشد");
      await assertOpenRequest(deps, requestId);
      await assertRequestDiscoveryVisible(deps, c.var.user, requestId);
      const conflict = () => c.json({ alreadyRunning: true, error: "کشف این نیاز قبلاً شروع شده است. وضعیت همان اجرا را می‌بینید." }, 409);
      const [running] = await db.select({ id: discoveryJobs.id }).from(discoveryJobs)
        .where(and(eq(discoveryJobs.requestId, requestId), inArray(discoveryJobs.status, ["queued", "running"]))).limit(1);
      if (running) return conflict();
      if ((mode ?? (await readSetting(db, "discovery.mode"))) === "agent") {
        // کشف با ایجنت کاربر: فقط یک وظیفه ساخته می‌شود؛ ایجنت از طریق MCP آن را انجام می‌دهد
        const [req] = await db.select({ title: barterRequests.title }).from(barterRequests).where(eq(barterRequests.id, requestId));
        if (!req) fail(404, "نیاز پیدا نشد");
        const [waiting] = await db.select({ id: discoveryJobs.id }).from(discoveryJobs).where(and(eq(discoveryJobs.requestId, requestId), eq(discoveryJobs.status, "waiting_agent"))).limit(1);
        if (waiting) return c.json({ jobId: waiting.id, mode: "agent" }, 200);
        const profile = await loadProfile(db, profileId);
        const cfg = applyOverrides(sanitizeConfig(profile.config), overrides as ScoringOverrides | undefined);
        const [job] = await db.insert(discoveryJobs).values({ requestId, query: req.title, kind: "agent", status: "waiting_agent", startedBy: c.var.user.id, profileId: profile.id, profileSnapshot: cfg, log: ["وظیفه برای ایجنت ایجاد شد؛ منتظر انجام از طریق MCP"] }).onConflictDoNothing().returning({ id: discoveryJobs.id });
        if (!job) {
          const [existing] = await db.select({ id: discoveryJobs.id }).from(discoveryJobs)
            .where(and(eq(discoveryJobs.requestId, requestId), eq(discoveryJobs.status, "waiting_agent"))).limit(1);
          if (!existing) return conflict();
          return c.json({ jobId: existing.id, mode: "agent" }, 200);
        }
        return c.json({ jobId: job.id, mode: "agent" }, 202);
      }
      let profile = await loadProfile(db, profileId);
      let runCfg: ScoringConfig;
      let enqueueProfileId = profile.id;
      if (continueFromJobId) {
        const cont = await resolveContinueFromJob(deps, requestId, continueFromJobId);
        runCfg = cont.cfg;
        if (cont.profileId) {
          profile = await loadProfile(db, cont.profileId);
          enqueueProfileId = profile.id;
        }
        overrides = undefined;
      } else {
        const merged = applyOverrides(sanitizeConfig(profile.config), overrides as ScoringOverrides | undefined);
        runCfg = await prepareDiscoveryJobSnapshot(deps, await applyDiscoverySourceDefaults(deps, merged, overrides));
      }
      await assertUsableSources(deps, runCfg);
      assertDiscoveryMaxResults(c.var.user.role, runCfg.maxResults);
      if (confirmedQueries) forQuery.searchQueries = cleanQueries(confirmedQueries);
      const seedForFuel = resolveQueries(forQuery);
      const shownExecStart = analysisExecutionClampPaidSeo(runCfg.discoveryRun?.analysisExecution) ?? runCfg.discoveryRun?.analysisExecution ?? null;
      const reachOnStart = !!(await readSetting(db, "reach.enabled"));
      const queryUsageFuel = buildQueryUsagePlan(seedForFuel, [...seedForFuel, ...runCfg.extraQueries], forQuery, {
        torob: !!runCfg.sources.torob,
        emalls: !!(runCfg.sources.emalls && (await readSetting(db, "discovery.emallsEnabled"))),
        google: !!runCfg.sources.google,
        reach: !!(runCfg.sources.web && reachOnStart),
        ai: !!(runCfg.sources.ai && runCfg.sources.aiModels.length),
      });
      await assertSerperFuelForCfg(deps, runCfg, c.var.user.role, queryUsageFuel.google, shownExecStart ?? null);
      const seedQueries = seedForFuel;
      const pvStart = (await aiConfig(deps))?.provider ?? null;
      const runModels = pvStart
        ? { scoring: providerModel(pvStart, "main"), profile: providerModel(pvStart, "light") }
        : (models?.scoring || models?.profile ? { scoring: models.scoring, profile: models.profile } : null);
      let jobId: number;
      try {
        jobId = await enqueueJob(db, {
          requestId, query: seedQueries[0] ?? forQuery.title, startedBy: c.var.user.id, profileId: enqueueProfileId, profileSnapshot: runCfg,
          runModels, checkpoint: { preparing: true },
        });
      } catch (e) {
        if (e instanceof JobConflict) return conflict();
        throw e;
      }
      try {
        const plan = await prepareQueries(deps, requestId, forQuery, force, { model: queryModel, jobId });
        if (!plan.specific) {
          throw new HTTPException(409, { res: Response.json({ error: plan.reason ? `این نیاز برای جست‌وجو مبهم است: ${plan.reason}` : "این نیاز برای جست‌وجو مبهم است", needsDetail: true, reason: plan.reason, queries: plan.queries }, { status: 409 }) });
        }
        await attachPreJobAiUsage(deps, jobId, requestId, plan.usageRecordIds);
        const analysisMode = runCfg.discoveryRun?.analysisExecution?.mode;
        let estimate: Awaited<ReturnType<typeof estimateDiscovery>> | null = null;
        if (acceptedUsd !== undefined) {
          estimate = await estimateDiscovery(deps, requestId, runCfg, { phrases: plan.queries.length, queryList: plan.queries, queryModel, scoringModel: models?.scoring, profileModel: models?.profile });
          const cap = discoveryJobBudgetCapUsd(
            { ...estimate, analysisMode },
            acceptedUsd,
          );
          if (discoveryStartNeedsReconfirm({ ...estimate, analysisMode }, acceptedUsd)) {
            throw new HTTPException(409, {
              res: Response.json({
                error: "هزینهٔ احتمالی کشف از مقداری که تأیید کردید بیشتر شده؛ دوباره تأیید کنید",
                needsConfirm: true,
                estimate: { ...estimate, budgetCapUsd: cap },
              }, { status: 409 }),
            });
          }
        }
        const storedEstimate = estimate
          ? {
            ...mergeAcceptedUsdIntoEstimate(estimate, acceptedUsd),
            analysisMode,
            budgetCapUsd: discoveryJobBudgetCapUsd({ ...estimate, analysisMode }, acceptedUsd),
          }
          : null;
        // Publish the exact query list and budget together. A concurrent cancellation wins.
        const [ready] = await db.update(discoveryJobs).set({
          checkpoint: { confirmedQueries: plan.queries },
          estimate: storedEstimate,
        }).where(and(eq(discoveryJobs.id, jobId), eq(discoveryJobs.status, "queued"),
          sql`${discoveryJobs.checkpoint}->>'preparing' = 'true'`)).returning({ id: discoveryJobs.id });
        if (!ready) fail(409, "این کشف در مرحلهٔ آماده‌سازی متوقف شد.");
      } catch (e) {
        await db.update(discoveryJobs).set({ status: "cancelled", finishedAt: new Date(), cancelRequested: true })
          .where(and(eq(discoveryJobs.id, jobId), eq(discoveryJobs.status, "queued"),
            sql`${discoveryJobs.checkpoint}->>'preparing' = 'true'`));
        throw e;
      }
      await kickWorker(deps);
      return c.json({ jobId }, 202);
    })

    /**
     * پیش از کشف: آیا نیاز مبهم است (آن‌وقت سوال‌های چندگزینه‌ای می‌آید) و کشف تقریباً چند دلار خرج دارد.
     * فقط می‌خواند و برآورد می‌کند؛ کشف را شروع نمی‌کند. ممکن است یک پرسش ارزان برای ساخت عبارت‌ها بزند (همان کاری که /start می‌کرد).
     */
    .post("/:requestId/plan", guardRequest(db), async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      const { profileId, overrides: rawOverrides, mode, queryModel, models, continueFromJobId, reestimateOnly } = await parseBody(c, z.object({ profileId: z.number().int().positive().nullable().optional(), overrides: OverridesSchema.optional(), mode: z.enum(["builtin", "agent"]).optional(), queryModel: QueryModel, models: RunModels, continueFromJobId: z.number().int().positive().optional(), reestimateOnly: z.boolean().optional() }));
      let overrides = rawOverrides && !can(c.var.user.role, "discovery.configure") ? { ...rawOverrides, sources: undefined } : rawOverrides;
      await assertOpenRequest(deps, requestId);
      await assertRequestDiscoveryVisible(deps, c.var.user, requestId);
      // کشف با ایجنت کاربر هزینهٔ سرور ندارد و ایجنت خودش سوال می‌کند
      if ((mode ?? (await readSetting(db, "discovery.mode"))) === "agent") return c.json({ mode: "agent", vague: false, reason: null, questions: [], estimate: null, dailyCapRemainingUsd: null, needsConfirm: false });
      const forQuery = await loadRequestForQuery(deps, requestId);
      if (!forQuery) fail(404, "نیاز پیدا نشد");
      let cfg: ScoringConfig;
      let gapRemaining: number | null = null;
      let continueUsesPriorSettings = false;
      if (continueFromJobId) {
        const cont = await resolveContinueFromJob(deps, requestId, continueFromJobId);
        cfg = cont.cfg;
        gapRemaining = cont.gap;
        continueUsesPriorSettings = true;
        overrides = undefined;
      } else {
        const merged = applyOverrides(sanitizeConfig((await loadProfile(db, profileId)).config), overrides as ScoringOverrides | undefined);
        cfg = await prepareDiscoveryJobSnapshot(deps, await applyDiscoverySourceDefaults(deps, merged, overrides));
      }
      await assertUsableSources(deps, cfg);
      assertDiscoveryMaxResults(c.var.user.role, cfg.maxResults);
      const problems = await searchModelProblems(db);
      const plan = await prepareQueries(deps, requestId, forQuery, false, { model: queryModel, prefillOnly: !forQuery.searchQueries.length });
      const questions = plan.specific || reestimateOnly ? null : await generateQuestions(deps, requestId, forQuery, plan.reason, { model: queryModel });
      const seedQ = plan.queries[0] ?? forQuery.title;
      const webQueries = [...plan.queries, ...cfg.extraQueries.map((t) => t.replace(/\{product\}/g, seedQ).trim()).filter(Boolean)];
      const reachOn = !!(await readSetting(db, "reach.enabled"));
      const queryUsage = buildQueryUsagePlan(plan.queries, webQueries, forQuery, {
        torob: !!cfg.sources.torob, emalls: !!(cfg.sources.emalls && (await readSetting(db, "discovery.emallsEnabled"))), google: !!cfg.sources.google, reach: !!(cfg.sources.web && reachOn), ai: !!(cfg.sources.ai && cfg.sources.aiModels.length),
      });
      const estimate = await estimateDiscovery(deps, requestId, cfg, { phrases: plan.queries.length || undefined, queryList: plan.queries, generateQueries: !plan.specific, queryModel, scoringModel: models?.scoring, profileModel: models?.profile, skipAiCostEstimate: !!reestimateOnly });
      // با ارائه‌دهندهٔ سفارشی فعال، مدل هر مرحله را نقش‌های او تعیین می‌کند و انتخاب کاربر اثری ندارد
      const pv = (await aiConfig(deps))?.provider ?? null;
      const pvModel = (purpose: string) => providerModel(pv!, roleForPurpose(purpose));
      const shownExec = analysisExecutionClampPaidSeo(cfg.discoveryRun?.analysisExecution) ?? cfg.discoveryRun?.analysisExecution ?? null;
      return c.json({
        provider: pv?.name ?? null,
        /** تعداد نتیجهٔ مؤثر این اجرا (برای مودال) */
        resultCount: cfg.maxResults,
        gapRemaining,
        continueFromJobId: continueFromJobId ?? null,
        continueUsesPriorSettings,
        analysisMode: cfg.discoveryRun?.analysisMode ?? "smart",
        analysisExecution: shownExec,
        discoveryGoal: cfg.discoveryRun?.goal ?? null,
        discoveryRankBy: cfg.discoveryRun?.rankBy ?? null,
        mode: "builtin", vague: !plan.specific, reason: plan.reason, questions: questions?.questions ?? [], questionsSource: questions?.source ?? null,
        queries: plan.queries, querySource: plan.source, queryReason: plan.reason, queryReasonDetail: plan.reasonDetail ?? null, queryDimensions: plan.dimensions, queryUsage, estimate, dailyCapRemainingUsd: await dailyCapRemainingUsd(deps), needsConfirm: true,
        searchCredits: await searchCreditsEstimate(deps, plannedSearchCredits({
          googleSource: !!cfg.sources.google,
          googlePhrases: queryUsage.google,
          maxResults: cfg.maxResults,
          exec: shownExec,
          openPageRankConfigured: !!(await readSecret(deps, "seo.openPageRankKey")),
          includeAutomaticSeo: true,
          analysisMode: cfg.discoveryRun?.analysisMode ?? shownExec?.mode ?? null,
        }), { googleSource: !!cfg.sources.google, userRole: c.var.user.role }),
        // مدل مؤثر هر مرحله (برای نمایش در انتخابگرها) و مدل‌های جست‌وجوی این اجرا
        models: pv ? { query: pvModel("query_gen"), scoring: pvModel("discovery_score"), profile: pvModel("company_profile") } : { query: queryModel ?? (await queryModelOverride(deps)) ?? (await aiConfig(deps))?.model ?? null, scoring: models?.scoring ?? (await aiConfig(deps))?.model ?? null, profile: models?.profile ?? (await queryModelOverride(deps)) ?? (await aiConfig(deps))?.model ?? null },
        searchModels: pv ? (cfg.sources.ai ? [pvModel("ai_search")] : []) : cfg.sources.ai ? cfg.sources.aiModels : [],
        webResults: cfg.sources.webResults ?? WEB_RESULTS_DEFAULT,
        activeSources: {
          google: !!cfg.sources.google,
          aiSearch: !!(cfg.sources.ai && (cfg.sources.aiModels.length > 0 || pv)),
          torob: !!cfg.sources.torob,
          emalls: !!(cfg.sources.emalls && (await readSetting(db, "discovery.emallsEnabled"))),
          web: !!(cfg.sources.web && reachOn),
        },
        // مدل‌های جست‌وجوی این اجرا که دفعهٔ قبل از این سرور ۴۰۳ گرفتند
        blockedModels: pv ? [] : cfg.sources.ai ? cfg.sources.aiModels.filter((m) => problems.has(m)) : [],
        modelProblems: Object.fromEntries(!pv && cfg.sources.ai ? cfg.sources.aiModels.filter((m) => problems.has(m)).map((m) => [m, problems.get(m)!]) : []),
      });
    })

    /** پاسخ سوال‌های روشن‌ساز روی نیاز ذخیره می‌شود و عبارت‌های جست‌وجو (و امتیازدهی هوشمند و جست‌وجوی AI) از آن استفاده می‌کنند. */
    .put("/:requestId/brief", guardRequest(db), async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      const body = await parseBody(c, z.object({ answers: z.array(z.object({ question: z.string().trim().min(1).max(300), answer: z.string().trim().min(1).max(300) })).min(1).max(5), queryModel: QueryModel }));
      await assertOpenRequest(deps, requestId);
      await db.update(barterRequests).set({ discoveryBrief: { answers: body.answers, at: new Date().toISOString(), by: c.var.user.id } }).where(eq(barterRequests.id, requestId));
      await audit(db, { actorId: c.var.user.id, action: "discovery_brief", entity: "request", entityId: String(requestId), after: { answers: body.answers } });
      // عبارت‌ها دوباره و این‌بار با پاسخ‌ها ساخته می‌شوند؛ عبارت‌های دستی قبلی کاربر دست نمی‌خورد
      const forQuery = await loadRequestForQuery(deps, requestId);
      if (!forQuery) fail(404, "نیاز پیدا نشد");
      const plan = forQuery.searchQueries.length ? { queries: forQuery.searchQueries, specific: true, reason: null } : await prepareQueries(deps, requestId, forQuery, false, { model: body.queryModel });
      return c.json({ searchQueries: plan.queries, specific: plan.specific, reason: plan.reason });
    })

    /** معرفی ذخیره‌شدهٔ یک شرکت؛ null یعنی هنوز تحقیق نشده. */
    .get("/profile/:domain", async (c) => {
      const domain = normalizeDomain(c.req.param("domain"));
      if (!domain) fail(400, "دامنه نامعتبر است");
      return c.json((await loadProfiles(deps, [domain])).get(domain) ?? null);
    })

    /** ثبت دستیِ معرفی شرکت (مثلاً تحقیق انجام‌شده توسط ایجنت)؛ بدون مدل زبانی، همان ساختار تحقیق خودکار را پر می‌کند. */
    .put("/profile", async (c) => {
      const t = (max: number) => z.string().trim().max(max);
      const body = await parseBody(c, z.object({
        domain: t(300).min(3), name: t(120).nullish(), summary: t(1500).min(10), activity: t(200).nullish(),
        foundedYear: z.number().int().min(1300).max(1500).nullish(),
        phones: z.array(t(40)).max(20).optional(), emails: z.array(t(120)).max(20).optional(),
        socials: z.array(z.object({ platform: t(30), url: t(300) })).max(15).optional(),
        addresses: z.array(z.object({ label: t(40).nullish().transform((v) => v || null), text: t(400).min(2) })).max(30).optional(),
        sources: z.array(t(300)).max(15).optional(),
      }));
      const domain = normalizeDomain(body.domain);
      if (!domain) fail(400, "دامنه نامعتبر است");
      const row = {
        status: "done", name: body.name || null, summary: body.summary, activity: body.activity || null, foundedYear: body.foundedYear ?? null,
        phones: body.phones ?? [], phoneSources: {}, emails: body.emails ?? [], socials: body.socials ?? [], addresses: body.addresses ?? [], sources: body.sources ?? [],
        error: null, updatedAt: new Date(),
      };
      await db.insert(companyProfiles).values({ domain, ...row }).onConflictDoUpdate({ target: companyProfiles.domain, set: row });
      await syncProfileContacts(deps, domain);
      await audit(db, { actorId: c.var.user.id, action: "company_profile_save", entity: "discovery", entityId: domain });
      return c.json({ domain, status: "done" });
    })

    .post("/:requestId/catalog-anchor", guardRequest(db), async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      const body = await parseBody(c, z.object({
        supplierId: z.string().uuid(),
        domain: z.string().trim().min(3).max(300),
        name: z.string().trim().max(200),
      }));
      const domain = normalizeDomain(body.domain);
      if (!domain) fail(400, "دامنه نامعتبر است");
      const candidateId = await ensureCatalogAnchorCandidate(deps, requestId, body.supplierId, domain, body.name);
      return c.json({ candidateId });
    })

    /** تحقیق دربارهٔ یک شرکت در پس‌زمینه؛ برای تأمین‌کننده‌های قدیمی یا به‌روزرسانی دستی. */
    .post("/profile", async (c) => {
      const body = await parseBody(c, z.object({ domain: z.string().trim().min(3).max(300), name: z.string().trim().max(200).optional(), requestId: z.number().int().positive().optional() }));
      const domain = normalizeDomain(body.domain);
      if (!domain) fail(400, "دامنه نامعتبر است");
      if (body.requestId) await assertRequestAccess(db, c.var.user, body.requestId);
      await enrichMany(deps, [{ domain, name: body.name || domain }], { requestId: body.requestId, force: true });
      await audit(db, { actorId: c.var.user.id, action: "company_research", entity: "discovery", entityId: domain });
      return c.json({ domain, status: "pending" }, 202);
    })

    /** یک گام پر کردن مخزن پنهان عبارت (آماده‌سازی پس‌زمینه؛ بدون ذخیره روی نیاز). */
    .post("/:requestId/phrase-pool/warm", guardRequest(db), async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      const { existing, model } = await parseBody(c, z.object({
        existing: z.array(z.string().max(120)).max(MAX_QUERIES),
        model: z.string().trim().regex(/^[\w.\-:/@]{3,100}$/).optional(),
      }));
      const { warmPhrasePoolStep } = await import("../discovery/phrase-pool.js");
      const out = await warmPhrasePoolStep(deps, requestId, existing, { model });
      return c.json(out, out.running ? 202 : 200);
    })

    /** پیشنهاد عبارت‌های جست‌وجو از روی مشخصات نیاز؛ ذخیره نمی‌کند. */
    .post("/:requestId/suggest-queries", guardRequest(db), async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      const aiHealth = await aiCredentialsHealth(deps);
      if (aiHealth === "stale") {
        fail(409, "کلیدهای ذخیره‌شده با این سرور هم‌خوان نیستند؛ در تنظیمات › هوش مصنوعی کلید OpenRouter (یا ارائه‌دهنده) را دوباره ذخیره کنید.", { code: "ai_secret_decrypt" });
      }
      const r = await loadRequestForQuery(deps, requestId);
      if (!r) fail(404, "نیاز پیدا نشد");
      const { model, mode, existing, nonce } = await parseBody(c, z.object({
        model: z.string().trim().regex(/^[\w.\-:/@]{3,100}$/).optional(),
        mode: z.enum(["replace", "complement", "append_one"]).optional(),
        existing: z.array(z.string().max(120)).max(MAX_QUERIES).optional(),
        nonce: z.string().trim().max(40).optional(),
      }));
      const m = mode ?? "replace";
      const ex = m === "complement" || m === "append_one" ? (existing ?? r.searchQueries) : undefined;
      return c.json(await suggestQueries(deps, requestId, r, { model, mode: m, existing: ex, nonce }));
    })

    /** ثبت عبارت‌های جست‌وجو؛ کارشناس لازم نیست مسئول نیاز باشد چون این فقط ورودی کشف است. */
    .put("/:requestId/queries", guardRequest(db), async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      const body = await parseBody(c, z.object({ queries: z.array(z.string().max(400)).max(MAX_QUERIES) }));
      const searchQueries = cleanQueries(body.queries);
      const [row] = await db.update(barterRequests).set({ searchQueries }).where(eq(barterRequests.id, requestId)).returning({ id: barterRequests.id });
      if (!row) fail(404, "نیاز پیدا نشد");
      await audit(db, { actorId: c.var.user.id, action: "search_queries", entity: "request", entityId: String(requestId), after: { searchQueries } });
      return c.json({ searchQueries });
    })

    /** وظیفهٔ منتظر ایجنت را می‌بندد (ایجنتی که انجامش نمی‌دهد نباید دکمهٔ کشف را برای همیشه قفل کند). */
    .post("/tasks/:id/cancel", async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "وظیفه پیدا نشد");
      const [job] = await db.update(discoveryJobs).set({ status: "cancelled", finishedAt: new Date(), log: sql`${discoveryJobs.log} || ${JSON.stringify(["وظیفه لغو شد"])}::jsonb` })
        .where(and(requestScope(c.var.user, discoveryJobs.requestId), eq(discoveryJobs.id, id), eq(discoveryJobs.status, "waiting_agent"))).returning({ id: discoveryJobs.id, requestId: discoveryJobs.requestId });
      if (!job) fail(404, "وظیفهٔ منتظر ایجنت پیدا نشد");
      await audit(db, { actorId: c.var.user.id, action: "agent_task_cancel", entity: "discovery", entityId: String(job.requestId), after: { jobId: id } });
      return c.json({ cancelled: id });
    })

    /** لغو کشف خودکارِ در صف یا در حال اجرا؛ از هر نمونهٔ سرور کار می‌کند (کارگرِ دارندهٔ کار علامت را می‌بیند). */
    .post("/jobs/:id/cancel", async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "کشف پیدا نشد");
      const [job] = await db.select({ id: discoveryJobs.id, status: discoveryJobs.status, requestId: discoveryJobs.requestId }).from(discoveryJobs).where(and(eq(discoveryJobs.id, id), requestScope(c.var.user, discoveryJobs.requestId)));
      if (!job || (job.status !== "running" && job.status !== "queued")) fail(404, "کشف در حال اجرایی با این شناسه نیست");
      if ((await requestCancel(db, id)) === null) fail(404, "کشف در حال اجرایی با این شناسه نیست");
      cancelOwnedJob(id); // اگر کار همین‌جاست فوراً قطع شود، وگرنه کارگر دارنده ظرف چند ثانیه می‌بیند
      await audit(db, { actorId: c.var.user.id, action: "discovery_cancel", entity: "discovery", entityId: String(job.requestId), after: { jobId: id } });
      return c.json({ cancelled: id });
    })

    /** گزارش کمبود / outcome یک اجرا (مثلاً از تاریخچه) */
    .get("/jobs/:id/report", async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "اجرای کشف پیدا نشد");
      const [job] = await db
        .select({
          id: discoveryJobs.id,
          requestId: discoveryJobs.requestId,
          status: discoveryJobs.status,
          kind: discoveryJobs.kind,
          progress: discoveryJobs.progress,
          checkpoint: discoveryJobs.checkpoint,
          startedAt: discoveryJobs.startedAt,
          finishedAt: discoveryJobs.finishedAt,
        })
        .from(discoveryJobs)
        .where(and(eq(discoveryJobs.id, id), requestScope(c.var.user, discoveryJobs.requestId)));
      if (!job) fail(404, "اجرای کشف پیدا نشد");
      await assertOpenRequest(deps, job.requestId);
      await assertRequestDiscoveryVisible(deps, c.var.user, job.requestId);
      const ck = (job.checkpoint ?? {}) as { partial?: boolean; partialReason?: string };
      return c.json({
        job: {
          id: job.id,
          status: job.status,
          kind: job.kind,
          progress: job.progress ?? null,
          partialRun: !!ck.partial,
          partialReason: ck.partialReason ?? null,
          startedAt: job.startedAt.toISOString(),
          finishedAt: job.finishedAt?.toISOString() ?? null,
        },
      });
    })

    /**
     * بازخورد کشف: هر منبع/مدل چه پیشنهاد داده و کارشناسان با آن‌ها چه کرده‌اند (تأیید، رد، ذخیره، معامله‌شده) + سرعت، خطا و هزینه.
     * فقط گزارش است؛ تغییر خودکار وزن‌ها در گام بعد.
     */
    .get("/stats", async (c) => {
      const days = Math.min(365, Math.max(7, Number(c.req.query("days") ?? 180) || 180));
      const since = new Date(Date.now() - days * 86_400_000).toISOString();
      const outcomes = await db.execute<{ src: string; suggested: number; approved: number; rejected: number; saved: number; pending: number; won: number; avg_score: number | null }>(sql`
        with c as (
          select unnest(string_to_array(dc.source, '+')) src, dc.status, dc.score, dc.request_id, dc.existing_supplier_id sid
          from discovery_candidates dc where dc.created_at >= ${since}::timestamptz and ${requestScope(c.var.user, sql`dc.request_id`)})
        select src, count(*)::int suggested,
          count(*) filter (where status = 'approved')::int approved, count(*) filter (where status = 'rejected')::int rejected,
          count(*) filter (where status = 'saved')::int saved, count(*) filter (where status = 'pending')::int pending,
          count(*) filter (where exists (select 1 from leads l where l.request_id = c.request_id and l.supplier_id = c.sid and l.stage = 'won'))::int won,
          round(avg(score))::int avg_score
        from c group by src`);
      const runs = await db.execute<{ source: string; runs: number; found: number; avg_ms: number; errors: number; cost: string }>(sql`
        select r.source, count(*)::int runs, coalesce(sum(r.found), 0)::int found, coalesce(round(avg(r.ms)), 0)::int avg_ms,
          count(*) filter (where r.error is not null)::int errors, coalesce(sum(r.cost_usd), 0)::text cost
        from discovery_source_runs r join discovery_jobs j on j.id = r.job_id where j.started_at >= ${since}::timestamptz and ${requestScope(c.var.user, sql`j.request_id`)} group by r.source`);
      const keys = new Set([...outcomes.map((o) => o.src), ...runs.map((r) => r.source)]);
      const rows = [...keys].map((source) => {
        const o = outcomes.find((x) => x.src === source), r = runs.find((x) => x.source === source);
        const decided = (o?.approved ?? 0) + (o?.rejected ?? 0);
        return {
          source, suggested: o?.suggested ?? 0, approved: o?.approved ?? 0, rejected: o?.rejected ?? 0, saved: o?.saved ?? 0, pending: o?.pending ?? 0, won: o?.won ?? 0,
          approveRate: decided ? Math.round(((o?.approved ?? 0) / decided) * 100) : null, avgScore: o?.avg_score ?? null,
          runs: r?.runs ?? 0, found: r?.found ?? 0, avgMs: r?.avg_ms ?? null, errors: r?.errors ?? 0, costUsd: r ? Number(r.cost) : 0,
        };
      }).sort((a, b) => b.suggested - a.suggested);
      return c.json({ days, rows });
    })

    /** فید کشف برای لندینگ و انتخاب نیاز — با محدودهٔ سازمانی بر اساس نقش. */
    .get("/feed", async (c) => {
      const runs = await loadDiscoveryFeed(db, c.var.user);
      return c.json({ runs });
    })

    /** آخرین کشف همین کاربر برای باز شدن پیش‌فرض صفحه (حداکثر ۲ روز). */
    .get("/landing", async (c) => {
      const userId = c.var.user.id;
      const runs = await loadDiscoveryFeed(db, c.var.user);
      const [row] = await db
        .select({
          requestId: discoveryJobs.requestId,
          lastAt: sql<Date>`coalesce(${discoveryJobs.finishedAt}, ${discoveryJobs.startedAt})`,
        })
        .from(discoveryJobs)
        .where(and(eq(discoveryJobs.startedBy, userId), requestScope(c.var.user, discoveryJobs.requestId)))
        .orderBy(desc(sql`coalesce(${discoveryJobs.finishedAt}, ${discoveryJobs.startedAt})`))
        .limit(1);
      if (!row) {
        return c.json({ hasAny: runs.length > 0, lastRequestId: null, lastAt: null, autoRequestId: null, runs });
      }
      const lastAtRaw = row.lastAt;
      const lastAt = lastAtRaw instanceof Date ? lastAtRaw.toISOString() : new Date(String(lastAtRaw)).toISOString();
      const fresh = isDiscoveryLandingFresh(lastAt);
      return c.json({
        hasAny: true,
        lastRequestId: row.requestId,
        lastAt,
        autoRequestId: fresh ? row.requestId : null,
        runs,
      });
    })

    /** تاریخچهٔ اجراهای کشف یک نیاز (تازه‌ترین اول). */
    .get("/:requestId/jobs", guardRequest(db), async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      const { jobHistory } = await loadDiscoveryJobsContext(db, requestId, 30);
      const rows = await db.select().from(discoveryJobs).where(eq(discoveryJobs.requestId, requestId)).orderBy(desc(discoveryJobs.id)).limit(30);
      const byId = new Map(jobHistory.map((j) => [j.id, j]));
      return c.json(rows.map((j) => {
        const h = byId.get(j.id);
        return {
          id: j.id, kind: j.kind, status: j.status, query: j.query, log: j.log, aiScored: j.aiScored, profileId: j.profileId,
          startedAt: j.startedAt.toISOString(), finishedAt: j.finishedAt?.toISOString() ?? null,
          startedByName: h?.startedByName ?? null, pendingCount: h?.pendingCount ?? 0, pipelineCount: h?.pipelineCount ?? 0,
        };
      }));
    })

    /** وظایف کشفِ منتظر ایجنت (برای ابزار MCP). */
    .get("/tasks", async (c) => {
      const rows = await db.select({ j: discoveryJobs, r: barterRequests, product: products.name }).from(discoveryJobs)
        .innerJoin(barterRequests, eq(barterRequests.id, discoveryJobs.requestId)).leftJoin(products, eq(products.id, barterRequests.productId))
        .where(and(eq(discoveryJobs.status, "waiting_agent"), requestScope(c.var.user, discoveryJobs.requestId))).orderBy(discoveryJobs.id).limit(50);
      const needs = new Map(await Promise.all([...new Set(rows.map((x) => x.r.id))].map(async (rid) => [rid, await loadNeed(db, rid)] as const)));
      return c.json(rows.map(({ j, r, product }) => {
        const need = needs.get(r.id)!;
        const cfg = j.profileSnapshot ? sanitizeConfig(j.profileSnapshot) : null;
        return {
          taskId: j.id, requestId: r.id, code: r.code, title: r.title, searchQueries: resolveQueries({ title: r.title, product, searchQueries: r.searchQueries, products: need.products }), product, products: need.products.map((p) => ({ name: p.name, keywords: p.keywords })), category: need.category && { path: need.category.path, keywords: need.category.keywords }, description: r.description, links: r.links, quantity: r.quantity, estimatedValue: r.estimatedValue, createdAt: j.startedAt.toISOString(),
          // معیارهای مهم کاربر برای این جست‌وجو؛ ایجنت باید برای هر کاندید به همین معیارها پاسخ ۰ تا ۱ بدهد
          scoring: cfg && {
            criteria: cfg.criteria.filter((x) => x.enabled && ["keyword", "ai", "site_signal", "city"].includes(x.kind)).map((x) => ({ id: x.id, label: x.label, kind: x.kind, mode: x.mode, weight: x.weight, question: x.params.prompt || undefined, keywords: x.params.keywords, signal: x.params.signal, cities: x.params.cities })),
            extraQueries: cfg.extraQueries, excludeDomains: cfg.excludeDomains, excludeKeywords: cfg.excludeKeywords, minScore: cfg.minScore, maxResults: cfg.maxResults,
          },
        };
      }));
    })

    /** ایجنت کاندیدهای پیداشده و شرح روش کار را می‌فرستد؛ مثل کشف خودکار به صف تأیید کارشناس می‌رود. */
    .post("/:requestId/submit", guardRequest(db), async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      const body = await parseBody(c, z.object({
        candidates: z.array(z.object({
          name: z.string().trim().min(1).max(200), domain: z.string().trim().min(3).max(300), reason: z.string().trim().max(400).optional(),
          evidenceUrls: z.array(z.string().url()).max(5).optional(), relevance: z.number().int().min(0).max(100).optional(),
          city: z.string().trim().max(60).optional(),
          /** پاسخ ایجنت به معیارهای پروفایل (۰ تا ۱) و بخشی از متن سایت برای معیارهای کلیدواژه و نشانه */
          criteria: z.array(z.object({ id: z.string().max(60), value: z.number().min(0).max(1), note: z.string().max(200).optional() })).max(40).optional(),
          siteText: z.string().max(8000).optional(),
        })).min(1).max(60),
        method: z.object({ queries: z.array(z.string().max(300)).min(1).max(20), sourcesVisited: z.array(z.string().max(300)).max(40), steps: z.array(z.string().max(500)).min(1).max(40) }),
        client: z.string().trim().max(60).optional(),
      }));
      const [req] = await db.select({ id: barterRequests.id }).from(barterRequests).where(eq(barterRequests.id, requestId));
      if (!req) fail(404, "نیاز پیدا نشد");
      const client = body.client || "mcp";
      const seen = new Map<string, (typeof body.candidates)[number]>();
      let marketplaces = 0, invalid = 0;
      for (const cand of body.candidates) {
        const d = normalizeDomain(cand.domain);
        if (!d) { invalid++; continue; }
        if (isMarketplace(d) || isForeignDomain(d)) { marketplaces++; continue; }
        if (!seen.has(d)) seen.set(d, cand);
      }
      const domains = [...seen.keys()];
      const existing = domains.length ? await db.select({ id: suppliers.id, domain: suppliers.domain, dnc: suppliers.doNotContact }).from(suppliers).where(inArray(suppliers.domain, domains)) : [];
      const exBy = new Map(existing.map((s) => [s.domain!, s]));
      const alreadyLead = new Set(existing.length ? (await db.select({ sid: leads.supplierId }).from(leads).where(and(eq(leads.requestId, requestId), inArray(leads.supplierId, existing.map((e) => e.id))))).map((l) => l.sid) : []);
      const fresh = [...seen.entries()].filter(([d]) => { const e = exBy.get(d); return !e || (!e.dnc && !alreadyLead.has(e.id)); });
      const [waitingJob] = await db.select().from(discoveryJobs).where(and(eq(discoveryJobs.requestId, requestId), eq(discoveryJobs.status, "waiting_agent"))).orderBy(desc(discoveryJobs.id)).limit(1);
      const profile = await loadProfile(db, waitingJob?.profileId);
      const cfg = waitingJob?.profileSnapshot ? sanitizeConfig(waitingJob.profileSnapshot) : sanitizeConfig(profile.config);
      const raws: RawCandidate[] = fresh.map(([domain, cand]) => ({
        name: cand.name, domain, city: cand.city ?? null, sources: [`agent:${client}`], searchedSources: 1, rank: null, evidence: [cand.reason, ...(cand.evidenceUrls ?? [])].filter((x): x is string => !!x),
        existingSupplierId: exBy.get(domain)?.id ?? null, siteText: cand.siteText ?? null,
        external: {
          ...(cand.relevance != null ? { ai_relevance: { value: cand.relevance / 100, note: cand.reason } } : {}),
          ...Object.fromEntries((cand.criteria ?? []).map((x) => [x.id, { value: x.value, note: x.note }])),
        },
      }));
      await attachSiteText(cfg, raws, () => undefined, 30);
      const facts = await buildFacts(deps, requestId, raws);
      const ranked = rankAll(cfg, raws, facts);
      const log = [`ایجنت «${client}»: ${body.candidates.length} کاندید ارسال شد، ${fresh.length} مورد تازه، ${ranked.length} مورد بعد از فیلتر پروفایل «${profile.name}»`, ...(marketplaces ? [`${marketplaces} بازارچه یا سایت خارجی کنار گذاشته شد`] : []), ...(invalid ? [`${invalid} دامنهٔ نامعتبر رد شد`] : [])];
      const jobId = await db.transaction(async (tx) => {
        const [waiting] = await tx.select({ id: discoveryJobs.id }).from(discoveryJobs).where(and(eq(discoveryJobs.requestId, requestId), eq(discoveryJobs.status, "waiting_agent"))).orderBy(desc(discoveryJobs.id)).limit(1);
        let id = waiting?.id;
        if (id) await tx.update(discoveryJobs).set({ status: "done", finishedAt: new Date(), log, aiScored: true }).where(eq(discoveryJobs.id, id));
        else id = (await tx.insert(discoveryJobs).values({ requestId, query: body.method.queries[0], kind: "agent", status: "done", finishedAt: new Date(), startedBy: c.var.user.id, log, profileId: profile.id, profileSnapshot: cfg }).returning({ id: discoveryJobs.id }))[0].id;
        if (ranked.length) {
          const byDomain = new Map(fresh.map(([d, cand]) => [d, cand]));
          await tx.insert(discoveryCandidates).values(ranked.map((r) => {
            const cand = byDomain.get(r.raw.domain)!;
            return {
              jobId: id!, requestId, name: r.raw.name, domain: r.raw.domain, city: r.raw.city ?? null, source: `agent:${client}`, evidence: cand.evidenceUrls?.[0] ?? null, score: r.score, aiReason: r.reason ?? cand.reason ?? null,
              breakdown: r.breakdown, facts: { ...r.facts, siteText: r.facts.siteText ? r.facts.siteText.slice(0, 12000) : null } as unknown as Record<string, unknown>,
              existingSupplierId: r.raw.existingSupplierId ?? null,
              agentLog: { client, queries: body.method.queries, sourcesVisited: body.method.sourcesVisited, steps: body.method.steps, evidenceUrls: cand.evidenceUrls ?? [], reason: cand.reason ?? null },
            };
          })).onConflictDoNothing();
        }
        await audit(tx, { actorId: c.var.user.id, action: "agent_submit", entity: "discovery", entityId: String(requestId), after: { client, submitted: body.candidates.length, accepted: ranked.length, queries: body.method.queries, profileId: profile.id } });
        return id!;
      });
      return c.json({ jobId, accepted: ranked.length, skipped: body.candidates.length - ranked.length, note: "کاندیدها در صف تأیید کارشناس قرار گرفتند" }, 201);
    })

    /** امتیازدهی دوباره به کاندیدهای در انتظار با پروفایل دیگر یا تنظیم تازه؛ بدون جست‌وجوی مجدد در وب. */
    .post("/:requestId/rescore", guardRequest(db), async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      const { profileId, overrides, refreshAi } = await parseBody(c, z.object({ profileId: z.number().int().positive().nullable().optional(), overrides: OverridesSchema.optional(), /** پاسخ هوشمند همهٔ کاندیدها از نو پرسیده شود (نه فقط بی‌پاسخ‌ها) */ refreshAi: z.boolean().optional() }));
      const [req] = await db.select({ title: barterRequests.title }).from(barterRequests).where(eq(barterRequests.id, requestId));
      if (!req) fail(404, "نیاز پیدا نشد");
      const profile = await loadProfile(db, profileId);
      let cfg = applyOverrides(sanitizeConfig(profile.config), overrides as ScoringOverrides | undefined);
      const v3On = (await readSetting(db, "discovery.scoringEngineV3")) === true;
      if (v3On) {
        const weightsRaw = await readSetting(db, SEO_DISCOVERY_WEIGHT_SETTING_KEY);
        const globalWeights = parseSeoDiscoveryScoreWeights(weightsRaw);
        const { weights: scoreWeights, disabled } = effectiveSeoDiscoveryWeights(cfg.discoveryRun, globalWeights);
        cfg = stampScoringV3DiscoveryRun(cfg, scoreWeights, [...disabled]);
      }
      const rows = await db.select().from(discoveryCandidates).where(and(eq(discoveryCandidates.requestId, requestId), eq(discoveryCandidates.status, "pending"))).orderBy(asc(discoveryCandidates.id));
      const preservedV3 = new Map<string, SeoDiscoveryScores>();
      for (const r of rows) {
        const ds = (r.facts as { discoveryScores?: SeoDiscoveryScores } | null)?.discoveryScores;
        if (ds?.scoreFamilies?.scoringEngineVersion === "v3") preservedV3.set(r.domain, ds);
      }
      if (!rows.length) return c.json({ rescored: 0, hidden: 0, profile: profile.name });
      const raws: RawCandidate[] = rows.map((r) => {
        const f = (r.facts ?? {}) as { foundBy?: RawCandidate["foundBy"]; sources?: string[]; searchedSources?: number; rank?: number | null; evidence?: string[]; siteText?: string | null; external?: RawCandidate["external"]; seo?: RawCandidate["seo"]; seoAnalysis?: RawCandidate["seoAnalysis"]; seoAnalysisNote?: string | null };
        return { name: r.name, domain: r.domain, city: r.city, foundBy: f.foundBy, sources: f.sources ?? r.source.split("+"), searchedSources: f.searchedSources, rank: f.rank ?? null, evidence: f.evidence ?? (r.evidence ? [r.evidence] : []), existingSupplierId: r.existingSupplierId, siteText: f.siteText ?? null, external: f.external, seo: f.seo, seoAnalysis: f.seoAnalysis, seoAnalysisNote: f.seoAnalysisNote ?? null };
      });
      // درخواست HTTP منتظر می‌ماند، پس خواندن سایت‌ها فقط تا ۴۰ ثانیه؛ سایت‌های ناتمام در پس‌زمینه کش می‌شوند و دفعهٔ بعد آماده‌اند
      await attachSiteText(cfg, raws, () => undefined, 40, undefined, 40_000);
      // کاندیدی که پاسخ هوشمند ندارد (مثلاً امتیازدهی همان کشف شکست خورده بود) الان از مدل پرسیده می‌شود؛ بدون آن فقط یک معیار می‌ماند
      const aiIds = aiCriteria(cfg).map((x) => x.id);
      const noAnswer = aiIds.length ? (refreshAi ? raws : raws.filter((r) => !aiIds.some((id) => r.external?.[id]))) : [];
      const liveNeed = await loadNeedForManualRescore(deps, requestId);
      if (noAnswer.length) await attachAiAnswers(deps, cfg, liveNeed, noAnswer, () => undefined, requestId).catch(() => false);
      const rescoreFactsOpts = { need: liveNeed };
      if (discoveryAllowsAutomaticSeo() && cfg.criteria.some((x) => x.enabled && x.kind === "seo_activity")) {
        const order = rankAll(cfg, raws, await buildFacts(deps, requestId, raws, rescoreFactsOpts), { keepExcluded: true }).filter((t) => !t.excluded && !t.raw.seo);
        await attachSeoFacts(deps, order.map((t) => ({ domain: t.raw.domain, name: t.raw.name, set: (s) => { t.raw.seo = s; }, fail: (why) => { t.raw.seoNote = why; } })));
      }
      const phase4SiteTextMatch = (await readSetting(db, "discovery.rankIncludeSiteInTextMatch")) === true;
      const phase4TieBreak = (await readSetting(db, "discovery.rankTieBreakers")) === true;
      const buildOpts = { includeRelevantSiteInTextMatch: phase4SiteTextMatch, need: liveNeed };
      const phase2 = (await readSetting(db, "discovery.seoInsightsPhase2")) === true;
      if (phase2) {
        await attachSeoDiscoveryScores(deps, requestId, raws, { scoringConfig: cfg, need: liveNeed, refreshV3: v3On }).catch(() => undefined);
      }
      const facts = await buildFacts(deps, requestId, raws, buildOpts);
      const ranked = rankAll(cfg, raws, facts, { keepExcluded: true, tieBreakers: phase4TieBreak });
      if (v3On) {
        await attachScoreEngineV3ForRanked(deps, requestId, ranked, cfg, { includeLegacyPhase2: phase2 }).catch(() => undefined);
      }
      const byDomain = new Map(ranked.map((r) => [r.raw.domain, r]));
      let hidden = 0;
      await db.transaction(async (tx) => {
        for (const r of rows) {
          const x = byDomain.get(r.domain);
          if (!x) continue;
          // کاندیدی که فیلترهای پروفایل جدید را رد می‌کند حذف نمی‌شود؛ فقط امتیازش صفر و دلیلش نوشته می‌شود تا کارشناس تصمیم بگیرد
          if (x.excluded || x.score < cfg.minScore) {
            hidden++;
            await tx.update(discoveryCandidates).set({ score: 0, breakdown: x.breakdown, aiReason: x.excluded ? `رد شد: ${x.excludedReason}` : `زیر حداقل امتیاز (${cfg.minScore}) پروفایل «${profile.name}»` }).where(eq(discoveryCandidates.id, r.id));
            continue;
          }
          const prevDs = preservedV3.get(r.domain);
          const factsOut = { ...x.facts, siteText: x.facts.siteText ? x.facts.siteText.slice(0, 12000) : null } as Record<string, unknown>;
          if (!v3On && prevDs?.scoreFamilies) {
            factsOut.discoveryScores = prevDs;
          } else if (x.facts.discoveryScores) {
            factsOut.discoveryScores = x.facts.discoveryScores;
          }
          await tx.update(discoveryCandidates).set({ score: x.score, breakdown: x.breakdown, aiReason: x.reason ?? r.aiReason, facts: factsOut }).where(eq(discoveryCandidates.id, r.id));
        }
        await audit(tx, { actorId: c.var.user.id, action: "rescore", entity: "discovery", entityId: String(requestId), after: { profileId: profile.id, rescored: rows.length - hidden, hidden } });
      });
      return c.json({ rescored: rows.length - hidden, hidden, profile: profile.name });
    })

    .post("/:requestId/offpage-updates", async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      await assertRequestDiscoveryVisible(deps, c.var.user, requestId);
      const { watching } = await parseBody(c, z.object({ watching: z.array(z.object({
        id: z.number().int().positive(), state: z.enum(["queued", "running", "retrying"]),
      })).min(1).max(250) }));
      const hidden = await hiddenDomainsForRequest(db, requestId);
      const changed = await db.select().from(discoveryCandidates)
        .where(and(eq(discoveryCandidates.requestId, requestId),
          inArray(discoveryCandidates.status, ["pending", "approved", "saved"]),
          sql`exists (select 1 from jsonb_to_recordset(${JSON.stringify(watching)}::jsonb) as w(id int, state text)
            where w.id = ${discoveryCandidates.id} and w.state is distinct from
            case when facts#>>'{seo,scan,status}'='queued' and facts#>>'{seo,scan,retryAt}' is not null
              then 'retrying' else facts#>>'{seo,scan,status}' end)`));
      return c.json(changed.filter((x) => !hidden.has(x.domain)).map((x) => {
        const f = x.facts as unknown as import("@triboon/shared").CandidateFacts;
        return { id: x.id, score: x.score, breakdown: x.breakdown, aiReason: x.aiReason,
          seoFacts: reviewDirectoryEvidence(f?.seo), seoNote: f?.seoNote ?? null,
          discoveryScores: scoresForSupplierCard(f?.discoveryScores, x.facts?.enrichment as import("@triboon/shared").CandidateEnrichmentState | undefined) };
      }));
    })

    /** آخرین اجرا و کاندیدهای در انتظار تأیید یک نیاز. */
    .get("/:requestId", guardRequest(db), async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      await reconcileOffpageFactsForRequest(db, requestId);
      const [job] = await db.select().from(discoveryJobs).where(discoveryRunsForRequest(requestId)).orderBy(desc(discoveryJobs.id)).limit(1);
      const profileName = job?.profileId ? (await db.select({ n: scoringProfilesT.name }).from(scoringProfilesT).where(eq(scoringProfilesT.id, job.profileId)))[0]?.n ?? null : null;
      // نتیجهٔ هر منبع در آخرین کشف (برای کارت خطا و «کدام منبع چه کرد»)
      const runs = job ? await db.select({ source: discoverySourceRuns.source, ms: discoverySourceRuns.ms, found: discoverySourceRuns.found, error: discoverySourceRuns.error }).from(discoverySourceRuns).where(eq(discoverySourceRuns.jobId, job.id)).orderBy(discoverySourceRuns.id) : [];
      const candidates = await db.select().from(discoveryCandidates).where(and(eq(discoveryCandidates.requestId, requestId), inArray(discoveryCandidates.status, ["pending", "approved"])))
        .orderBy(desc(discoveryCandidates.score), discoveryCandidates.id);
      // ذخیره‌شده‌ها از صف تأیید بیرون‌اند، ولی تحقیق و تحلیل سئوشان باید روی کارت همان دامنه بماند.
      const savedCandidates = await db.select().from(discoveryCandidates).where(and(eq(discoveryCandidates.requestId, requestId), eq(discoveryCandidates.status, "saved")))
        .orderBy(desc(discoveryCandidates.score), discoveryCandidates.id);
      // نتیجه‌هایی که قبلاً به پایپ‌لاین رفته‌اند حذف نمی‌شوند؛ با برچسب «اضافه شد» در فهرست می‌مانند
      // «در پایپ‌لاین»: نتیجه‌های تأییدشدهٔ کشف و هر تأمین‌کنندهٔ دارای سرنخ برای همین نیاز (حتی اگر از کشف نیامده باشد)
      const addedRows = await db.execute<{ id: string; name: string; domain: string; city: string | null; score: number; supplier_id: string | null; lead_id: string | null; lead_stage: string | null; lead_owner: string | null }>(sql`
        with appr as (
          select ('c' || dc.id) id, dc.name, dc.domain, dc.city, dc.score,
            coalesce(dc.existing_supplier_id::text,
              (select s.id::text from suppliers s where s.domain = dc.domain limit 1)) supplier_id,
            (select l.id::text from leads l join suppliers s on s.id = l.supplier_id
              where l.request_id = dc.request_id and ${leadScope(c.var.user)} and s.domain = dc.domain and l.archived_at is null and l.stage not in ('won', 'lost') limit 1) lead_id,
            (select l.stage from leads l join suppliers s on s.id = l.supplier_id
              where l.request_id = dc.request_id and ${leadScope(c.var.user)} and s.domain = dc.domain and l.archived_at is null and l.stage not in ('won', 'lost') limit 1) lead_stage,
            (select u.name from leads l join suppliers s on s.id = l.supplier_id join users u on u.id = l.owner_id
              where l.request_id = dc.request_id and ${leadScope(c.var.user)} and s.domain = dc.domain and l.archived_at is null and l.stage not in ('won', 'lost') limit 1) lead_owner
          from discovery_candidates dc where dc.request_id = ${requestId} and dc.status = 'approved')
        select * from appr
        union all
        select ('l' || l.id), s.name, s.domain, s.city, 0, l.supplier_id::text,
          (case when l.archived_at is null and l.stage not in ('won', 'lost') then l.id::text else null end),
          (case when l.archived_at is null and l.stage not in ('won', 'lost') then l.stage else null end),
          (case when l.archived_at is null and l.stage not in ('won', 'lost') then u.name else null end)
        from leads l join suppliers s on s.id = l.supplier_id
        left join users u on u.id = l.owner_id
        where l.request_id = ${requestId} and ${leadScope(c.var.user)} and s.domain is not null and s.domain not in (select domain from appr)
          and (l.archived_at is null or not exists (
            select 1 from leads l2 where l2.request_id = l.request_id and l2.supplier_id = l.supplier_id and l2.archived_at is null))
        order by 5 desc`);
      const rejectedAll = await db.select({ id: discoveryCandidates.id, name: discoveryCandidates.name, domain: discoveryCandidates.domain, city: discoveryCandidates.city, score: discoveryCandidates.score })
        .from(discoveryCandidates).where(and(eq(discoveryCandidates.requestId, requestId), eq(discoveryCandidates.status, "rejected"))).orderBy(desc(discoveryCandidates.score));
      const hideSet = await hiddenDomainsForRequest(db, requestId);
      const hiddenSupplierIds = new Set((await db.execute<{ id: string }>(sql`
        select supplier_id id from discovery_result_hides where request_id = ${requestId} and supplier_id is not null`)).map((r) => r.id));
      const visible = (domain: string) => !hideSet.has(domain);
      const visibleWeb = candidates.filter((x) => visible(x.domain));
      const savedVis = savedCandidates.filter((x) => visible(x.domain));
      const candidatesVis = visibleWeb.filter((x) => x.status === "pending");
      const addedRowsVis = addedRows.filter((x) => visible(x.domain));
      const rejected = rejectedAll.filter((x) => visible(x.domain));
      const forQuery = await loadRequestForQuery(deps, requestId);
      const allDomains = [...new Set([...candidatesVis, ...addedRowsVis, ...rejected, ...savedVis].map((x) => x.domain))];
      const internals = ((job?.checkpoint as { internals?: { name: string; domain: string; city: string | null }[] } | null)?.internals) ?? [];
      const cardDomains = [...new Set([...allDomains, ...hideSet, ...internals.map((i) => i.domain).filter(Boolean)])];
      const profiles = await loadProfiles(deps, cardDomains);
      const verifiedNames = await loadProfileNames(deps, allDomains);
      const shownName = (domain: string, fallback: string) => {
        const verified = verifiedNames.get(domain);
        return verified && (/[آ-ی]/u.test(verified) || !/[آ-ی]/u.test(fallback)) ? verified : fallback;
      };
      const quotaQueued = await countQuotaDiscoveryCandidates(db, requestId);
      const jobsCtx = await loadDiscoveryJobsContext(db, requestId);
      const added = addedRowsVis.map((x) => ({
        id: x.id, name: shownName(x.domain, x.name), domain: x.domain, city: x.city, score: x.score,
        supplierId: x.supplier_id, leadId: x.lead_id, leadStage: x.lead_stage, leadOwnerName: x.lead_owner,
      }));
      const hidden = await listHiddenDiscoveryResults(db, requestId, shownName);
      // سابقهٔ تهاتر تأمین‌کننده‌های موجود (برای نشان تریبون / یکتانت / هر دو)
      const exIds = [...visibleWeb, ...savedVis].map((x) => x.existingSupplierId).filter((x): x is string => !!x);
      const barter = new Map<string, BarterOrg[]>();
      if (exIds.length) {
        const bw = await db.execute<{ id: string; tri: boolean; yek: boolean }>(sql`
          select s.id, exists (select 1 from deals d where d.supplier_id = s.id) tri,
            (s.partner_info is not null or s.yektanet_advertiser_id is not null or s.yektanet_barter) yek
          from suppliers s where s.id in (${sql.join(exIds.map((i) => sql`${i}::uuid`), sql`, `)})`);
        for (const r of bw) barter.set(r.id, [...(r.tri ? ["triboon" as const] : []), ...(r.yek ? ["yektanet" as const] : [])]);
      }
      const latestJobId = job?.id ?? null;
      const costDetail = job ? await jobCostBreakdown(deps, job.id) : null;
      const originOf = (jobId: number, source: string, existingId: string | null) => classifyCandidateOrigin(jobId, latestJobId, source, existingId);
      const pendingThis = candidatesVis.filter((x) => originOf(x.jobId, x.source, x.existingSupplierId) === "this_run_web");
      const pendingPrior = candidatesVis.filter((x) => originOf(x.jobId, x.source, x.existingSupplierId) === "prior_run");
      const pendingInternal = candidatesVis.filter((x) => originOf(x.jobId, x.source, x.existingSupplierId) === "internal");
      const jobStartedName = job?.id ? jobsCtx.jobsById[job.id]?.startedByName ?? null : null;
      const seoInsightsPhase2 = (await readSetting(db, "discovery.seoInsightsPhase2")) === true;
      const seoInsightsPhase3 = (await readSetting(db, "discovery.seoInsightsPhase3")) === true;
      const scoringEngineV3 = (await readSetting(db, "discovery.scoringEngineV3")) === true;
      const openPageScoreEnabled = await opsEnabled(deps);
      const brokenLinkCheckEnabled = (await readSetting(db, "seo.brokenLinkCheck")) === true;
      const opsByDomain = openPageScoreEnabled ? await loadOpenPageScoreFields(deps, allDomains) : new Map<string, SeoOpenPageScoreField>();
      const brokenByDomain = brokenLinkCheckEnabled ? await loadBrokenLinkCheckFields(deps, allDomains) : new Map<string, SeoBrokenLinkCheckField>();
      const supplierIdSet = new Set<string>();
      for (const x of added) if (x.supplierId) supplierIdSet.add(x.supplierId);
      for (const x of candidatesVis) if (x.existingSupplierId) supplierIdSet.add(x.existingSupplierId);
      for (const x of savedVis) if (x.existingSupplierId) supplierIdSet.add(x.existingSupplierId);
      if (allDomains.length) {
        const byDom = await db.select({ id: suppliers.id, domain: suppliers.domain }).from(suppliers).where(inArray(suppliers.domain, allDomains));
        for (const s of byDom) supplierIdSet.add(s.id);
      }
      const supplierContext = await loadDiscoverySupplierContext(db, requestId, cardDomains, [...supplierIdSet]);
      // Web candidates already carry their own profile. Keep the remaining cards lightweight.
      const webDomains = new Set(candidatesVis.map((x) => x.domain));
      const contactsByDomain = Object.fromEntries([...profiles]
        .filter(([domain, p]) => !webDomains.has(domain) && p.status === "done" && (p.phones.length || p.emails.length))
        .map(([domain, { phones, phoneSources, emails }]) => [domain, { phones, phoneSources, emails }]));
      // Preserve the original candidate ID and evidence across approval and lead reactivation.
      const candidateView = (x: typeof candidates[number]) => {
        const f = (x.facts ?? {}) as { foundBy?: { source: string; query: string }[]; dataSources?: SupplierDataSource[]; evidenceReview?: SupplierEvidenceReview; seo?: SeoFacts; seoNote?: string | null; seoAnalysis?: import("@triboon/shared").SeoAnalysisReport | null; seoAnalysisNote?: string | null; discoveryScores?: import("@triboon/shared").SeoDiscoveryScores | null; smartSalesRecommendation?: import("@triboon/shared").SmartSalesRecommendation | null; professionalSalesBrief?: import("@triboon/shared").ProfessionalSalesBrief | null; professionalSalesBriefSource?: string | null; seoPanelAiReview?: import("@triboon/shared").SeoPanelAiReview | null };
        const enrichment = x.facts?.enrichment as import("@triboon/shared").CandidateEnrichmentState | undefined;
        const origin = originOf(x.jobId, x.source, x.existingSupplierId);
        const runMeta = jobsCtx.jobsById[x.jobId];
        const runAt = runMeta?.finishedAt ?? runMeta?.startedAt ?? null;
        return {
          id: x.id, jobId: x.jobId, origin, runAt, runByName: runMeta?.startedByName ?? null,
          name: shownName(x.domain, supplierBrand(x.name, x.domain, x.evidence)), domain: x.domain, city: x.city, source: x.source, evidence: x.evidence, score: x.score, aiReason: x.aiReason, agentLog: x.agentLog,
          seoSections: enrichment?.sections ?? {},
          foundBy: f.foundBy ?? [], dataSources: f.dataSources, evidenceReview: f.evidenceReview, seoFacts: reviewDirectoryEvidence(f.seo), seoNote: f.seoNote ?? null, seoAnalysis: f.seoAnalysis ?? null, seoAnalysisNote: f.seoAnalysisNote ?? null, discoveryScores: scoresForSupplierCard(f.discoveryScores, enrichment), smartSalesRecommendation: f.smartSalesRecommendation ?? null, professionalSalesBrief: f.professionalSalesBrief ?? null, professionalSalesBriefSource: f.professionalSalesBriefSource ?? null, seoPanelAiReview: f.seoPanelAiReview ?? null,
          existing: !!x.existingSupplierId, barterWith: x.existingSupplierId ? barter.get(x.existingSupplierId) ?? [] : [], breakdown: x.breakdown ?? null, profile: profiles.get(x.domain) ?? null,
          openPageScore: openPageScoreEnabled ? opsByDomain.get(normalizeOpsQueryDomain(x.domain) ?? "") ?? null : null,
          brokenLinkCheck: brokenLinkCheckEnabled ? brokenByDomain.get(normalizeBrokenLinkDomain(x.domain) ?? "") ?? null : null,
        };

      };
      const approved = new Map(visibleWeb.filter(x => x.status === "approved").map(x => [`c${x.id}`, candidateView(x)]));
      return c.json({
        mode: String(await readSetting(db, "discovery.mode")),
        features: { seoInsightsPhase2, seoInsightsPhase3, scoringEngineV3, openPageScoreEnabled, brokenLinkCheckEnabled },
        defaultQueryModel: (await aiConfig(deps))?.provider ? providerModel((await aiConfig(deps))!.provider!, "light") : (await queryModelOverride(deps)) ?? (await aiConfig(deps))?.model ?? null,
        provider: (await aiConfig(deps))?.provider?.name ?? null,
        searchQueries: forQuery?.searchQueries ?? [],
        effectiveQueries: (job?.status === "queued" || job?.status === "running") && Array.isArray(job.checkpoint?.confirmedQueries)
          ? job.checkpoint.confirmedQueries : forQuery ? resolveQueries(forQuery) : [],
        groupCounts: { thisRun: pendingThis.length, priorRun: pendingPrior.length, internal: pendingInternal.length + internals.length, allPending: candidatesVis.length, hidden: hidden.length, hiddenSuppliers: hiddenSupplierIds.size },
        internals,
        quotaQueued,
        jobHistory: jobsCtx.jobHistory,
        activeOwners: jobsCtx.activeOwners,
        jobsById: jobsCtx.jobsById,
        job: job ? {
          id: job.id, kind: job.kind, status: job.status, query: job.query, log: job.log, aiScored: job.aiScored, profileId: job.profileId, profileName: profileName, runs, progress: job.progress ?? null,
          planned: ((job.checkpoint as { planned?: string[] } | null)?.planned ?? []),
          partialRun: !!((job.checkpoint as { partial?: boolean } | null)?.partial),
          partialReason: ((job.checkpoint as { partialReason?: string } | null)?.partialReason ?? null),
          estimate: job.estimate ?? null,
          costUsd: costDetail?.displayUsd ?? (job.costUsd != null ? Number(job.costUsd) : null),
          cost: costDetail,
          extras: job.profileSnapshot ? (() => {
            const snap = sanitizeConfig(job.profileSnapshot);
            return {
              extraQueries: snap.extraQueries,
              fetchSites: snap.fetchSites,
              discoveryRun: snap.discoveryRun ?? null,
            };
          })() : null,
          startedAt: job.startedAt.toISOString(), finishedAt: job.finishedAt?.toISOString() ?? null,
          startedByName: jobStartedName,
        } : null,
        added: added.map(x => ({ ...x, web: approved.get(x.id) })),
        rejected: rejected.map((x) => ({ ...x, name: shownName(x.domain, x.name) })), hidden, supplierContext, contactsByDomain,
        candidates: candidatesVis.map(candidateView),
        saved: savedVis.map(candidateView),
      });
    })

    /** تحلیل تکمیلی OpenPageScore — فقط دستی، دامنه از کاندید */
    .post("/:requestId/candidates/:candidateId/open-page-score", guardRequest(db), async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      const candidateId = intParam(c.req.param("candidateId"));
      if (!requestId || !candidateId) fail(404, "یافت نشد");
      await assertRequestDiscoveryVisible(deps, c.var.user, requestId);
      const body = await parseBody(c, z.object({ refresh: z.boolean().optional() }));
      const [row] = await db.select({ id: discoveryCandidates.id, domain: discoveryCandidates.domain, requestId: discoveryCandidates.requestId })
        .from(discoveryCandidates).where(eq(discoveryCandidates.id, candidateId)).limit(1);
      if (!row || row.requestId !== requestId) fail(404, "کاندید پیدا نشد");
      const field = await refreshOpenPageScoreForDomain(deps, row.domain, { refresh: body.refresh === true });
      return c.json({ openPageScore: field });
    })

    /** بررسی دستی لینک داخلی خراب — فقط با پرچم seo.brokenLinkCheck */
    .post("/:requestId/candidates/:candidateId/broken-links", guardRequest(db), async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      const candidateId = intParam(c.req.param("candidateId"));
      if (!requestId || !candidateId) fail(404, "یافت نشد");
      await assertRequestDiscoveryVisible(deps, c.var.user, requestId);
      const body = await parseBody(c, z.object({ refresh: z.boolean().optional() }));
      const [row] = await db.select({ id: discoveryCandidates.id, domain: discoveryCandidates.domain, requestId: discoveryCandidates.requestId })
        .from(discoveryCandidates).where(eq(discoveryCandidates.id, candidateId)).limit(1);
      if (!row || row.requestId !== requestId) fail(404, "کاندید پیدا نشد");
      const field = await refreshBrokenLinkCheckForDomain(deps, row.domain, { refresh: body.refresh === true });
      return c.json({ brokenLinkCheck: field });
    })

    /**
     * «ذخیره برای بعد»: فروشگاه بدون سرنخ به تأمین‌کننده‌ها اضافه می‌شود (برای نیازهای دیگر هم کاربرد دارد)،
     * از صف این نیاز بیرون می‌رود و فقط اطلاعات تماس موجود همگام می‌شود.
     */
    .post("/save", async (c) => {
      const body = await parseBody(c, z.object({ ids: z.array(z.number().int().positive()).min(1).max(100) }));
      const rows = await db.select().from(discoveryCandidates).where(and(requestScope(c.var.user, discoveryCandidates.requestId), inArray(discoveryCandidates.id, body.ids), eq(discoveryCandidates.status, "pending")));
      const verifiedNames = await loadProfileNames(deps, rows.map((r) => r.domain));
      const saved: { supplierId: string; domain: string; name: string }[] = [];
      let skippedDnc = 0;
      await db.transaction(async (tx) => {
        for (const r of rows) {
          const verifiedName = verifiedNames.get(r.domain);
          const canonicalName = verifiedName ?? r.name;
          const [claim] = await tx.update(discoveryCandidates).set({ status: "saved", decidedBy: c.var.user.id, name: canonicalName }).where(and(eq(discoveryCandidates.id, r.id), eq(discoveryCandidates.status, "pending"))).returning({ id: discoveryCandidates.id });
          if (!claim) continue;
          let [ex] = await tx.select({ id: suppliers.id, dnc: suppliers.doNotContact }).from(suppliers).where(eq(suppliers.domain, r.domain));
          if (ex?.dnc) { skippedDnc++; continue; }
          if (!ex) {
            const [made] = await tx.insert(suppliers).values({ name: shopName(r.source, canonicalName, r.domain, verifiedName), nameKey: squashKey(r.domain), domain: r.domain, city: r.city, source: "ai", notes: `ذخیره‌شده از کشف (${r.source}): ${canonicalName}` }).onConflictDoNothing().returning({ id: suppliers.id });
            ex = made ? { id: made.id, dnc: false } : (await tx.select({ id: suppliers.id, dnc: suppliers.doNotContact }).from(suppliers).where(eq(suppliers.domain, r.domain)))[0];
          }
          if (!ex) continue;
          await tx.update(discoveryCandidates).set({ existingSupplierId: ex.id }).where(eq(discoveryCandidates.id, r.id));
          saved.push({ supplierId: ex.id, domain: r.domain, name: canonicalName });
        }
        await audit(tx, { actorId: c.var.user.id, action: "discovery_save", entity: "discovery", after: { ids: rows.map((r) => r.id), saved: saved.length, skippedDnc } });
      });
      // ذخیرهٔ کارت مجوز شروع تحقیق شرکت نیست.
      void (async () => {
        for (const x of saved) await suggestSupplierProducts(deps, x.supplierId).catch(() => undefined);
      })();
      await Promise.all(saved.map((x) => syncProfileContacts(deps, x.domain).catch(() => undefined)));
      return c.json({ saved: saved.length, skippedDnc });
    })

    /** بازگرداندن نتیجه‌های ردشده به صف تأیید (اشتباه رد شده‌اند). */
    .post("/restore", async (c) => {
      const body = await parseBody(c, z.object({ ids: z.array(z.number().int().positive()).min(1).max(100) }));
      const rows = await db.update(discoveryCandidates).set({ status: "pending", decidedBy: null })
        .where(and(requestScope(c.var.user, discoveryCandidates.requestId), inArray(discoveryCandidates.id, body.ids), eq(discoveryCandidates.status, "rejected"))).returning({ id: discoveryCandidates.id, requestId: discoveryCandidates.requestId });
      if (rows.length) await audit(db, { actorId: c.var.user.id, action: "restore_candidates", entity: "discovery", entityId: String(rows[0].requestId), after: { ids: rows.map((r) => r.id) } });
      return c.json({ restored: rows.length });
    })

    /** حذف نرم از نتایج کشف (بدون دست زدن به سرنخ/تأمین‌کننده). */
    .post("/:requestId/hide", guardRequest(db), async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      await assertCanManageDiscoveryResults(db, c.var.user, requestId);
      const body = await parseBody(c, z.object({ keys: z.array(z.string().trim().min(2).max(80)).min(1).max(100) }));
      const out = await hideDiscoveryResults(db, requestId, c.var.user.id, body.keys);
      if (out.hidden) await audit(db, { actorId: c.var.user.id, action: "discovery_hide", entity: "discovery", entityId: String(requestId), after: { count: out.hidden } });
      return c.json(out);
    })

    /** بازگردانی به فهرست نتایج؛ وضعیت کاندید/سرنخ عوض نمی‌شود. */
    .post("/:requestId/unhide", guardRequest(db), async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "نیاز پیدا نشد");
      await assertCanManageDiscoveryResults(db, c.var.user, requestId);
      const body = await parseBody(c, z.object({ keys: z.array(z.string().trim().min(2).max(120)).min(1).max(100) }));
      const out = await unhideDiscoveryByKeys(db, requestId, body.keys);
      if (out.restored) await audit(db, { actorId: c.var.user.id, action: "discovery_unhide", entity: "discovery", entityId: String(requestId), after: { count: out.restored } });
      return c.json(out);
    })

    /** تأیید دسته‌ای = ساخت تأمین‌کننده (اگر نبود) + سرنخ در مرحلهٔ «جدید» برای کاربر جاری. رد = حذف از صف. */
    .post("/decide", async (c) => {
      const body = await parseBody(c, z.object({ ids: z.array(z.number().int().positive()).min(1).max(100), action: z.enum(["approve", "reject"]) }));
      const rows = await db.select().from(discoveryCandidates).where(and(requestScope(c.var.user, discoveryCandidates.requestId), inArray(discoveryCandidates.id, body.ids), eq(discoveryCandidates.status, "pending")));
      const verifiedNames = await loadProfileNames(deps, rows.map((r) => r.domain));
      const reqIds = [...new Set(rows.map((r) => r.requestId))];
      if (body.action === "approve" && reqIds.length) {
        const closed = await db.select({ id: barterRequests.id }).from(barterRequests).where(and(inArray(barterRequests.id, reqIds), or(inArray(barterRequests.status, ["done", "cancelled"]), isNotNull(barterRequests.archivedAt))));
        if (closed.length) fail(409, "این نیاز بسته یا آرشیو شده است؛ کاندیدی به آن اضافه نمی‌شود");
      }
      let leadsCreated = 0, skippedDnc = 0, claimedRows: typeof rows = [];
      await db.transaction(async (tx) => {
        for (const r of rows) {
          const verifiedName = verifiedNames.get(r.domain);
          const canonicalName = verifiedName ?? r.name;
          // هر کاندید فقط یک بار «گرفته» می‌شود؛ دو کارشناسِ هم‌زمان نمی‌توانند هر دو تأیید کنند
          const [claim] = await tx.update(discoveryCandidates).set({ status: body.action === "approve" ? "approved" : "rejected", decidedBy: c.var.user.id, name: canonicalName }).where(and(eq(discoveryCandidates.id, r.id), eq(discoveryCandidates.status, "pending"))).returning({ id: discoveryCandidates.id });
          if (!claim) continue;
          if (body.action === "reject") { claimedRows.push(r); continue; }
          let supplierId = r.existingSupplierId;
          if (!supplierId) {
            const [ex] = await tx.select({ id: suppliers.id, dnc: suppliers.doNotContact }).from(suppliers).where(eq(suppliers.domain, r.domain));
            if (ex?.dnc) { skippedDnc++; await tx.update(discoveryCandidates).set({ status: "rejected" }).where(eq(discoveryCandidates.id, r.id)); continue; }
            supplierId = ex?.id ?? null;
            if (!supplierId) {
              const [made] = await tx.insert(suppliers).values({ name: shopName(r.source, canonicalName, r.domain, verifiedName), nameKey: squashKey(r.domain), domain: r.domain, city: r.city, source: "ai", notes: `کشف‌شده از ${r.source}: ${canonicalName}` }).onConflictDoNothing().returning({ id: suppliers.id });
              supplierId = made?.id ?? (await tx.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.domain, r.domain)))[0]?.id ?? null;
            }
          } else {
            const [ex] = await tx.select({ dnc: suppliers.doNotContact }).from(suppliers).where(eq(suppliers.id, supplierId));
            if (ex?.dnc) { skippedDnc++; await tx.update(discoveryCandidates).set({ status: "rejected" }).where(eq(discoveryCandidates.id, r.id)); continue; }
          }
          if (!supplierId) continue;
          const [rq] = await tx.select({ assigneeId: barterRequests.assigneeId, status: barterRequests.status }).from(barterRequests).where(eq(barterRequests.id, r.requestId));
          const ownerId = rq?.assigneeId ?? c.var.user.id;
          const added = await ensureActiveLead(tx, { requestId: r.requestId, supplierId, ownerId, actorId: c.var.user.id });
          if (added.created || added.reactivated) leadsCreated++;
          if (added.created || added.reactivated) {
            await suggestFromLeads(tx, [supplierId], r.requestId);
            if (rq?.status === "open") await tx.update(barterRequests).set({ status: "in_progress" }).where(eq(barterRequests.id, r.requestId));
          }
          await tx.update(discoveryCandidates).set({ existingSupplierId: supplierId }).where(eq(discoveryCandidates.id, r.id));
          claimedRows.push(r);
        }
        await audit(tx, { actorId: c.var.user.id, action: `discovery_${body.action}`, entity: "discovery", after: { ids: claimedRows.map((r) => r.id), skippedDnc } });
      });
      if (body.action === "approve") await Promise.all(claimedRows.map((r) => syncProfileContacts(deps, r.domain).catch(() => undefined)));
      return c.json({ decided: claimedRows.length, leadsCreated, skippedDnc });
    })
    .post("/budget-reservations/:key/settle", async (c) => {
      if (!can(c.var.user.role, "settings.manage")) fail(403, "دسترسی مدیریت تنظیمات لازم است");
      const key = decodeURIComponent(c.req.param("key"));
      const body = await parseBody(c, z.object({
        action: z.enum(["release_undispatched", "settle_known_cost"]),
      }));
      const result = await applyBudgetReservationSettle(deps, c.var.user.id, key, body.action);
      return c.json(result);
    })
    .route("/", candidateEnrichmentRoutes(deps));
}
