import { and, desc, eq, gt, gte, sql } from "drizzle-orm";
import { aiCriteria, discoveryEnrichPoolCap, OPENROUTER_WEB_PLUGIN_USD_FLOOR, OPEN_PAGE_RANK_USD_FLOOR, WEB_RESULTS_DEFAULT, type ScoringConfig } from "@triboon/shared";
import type { AppDeps } from "../context";
import { aiConfig, pendingAiReservationUsd, queryModelOverride, spentTodayAllProvidersUsd, spentTodayUsd } from "../ai/llm";
import { aiUsage, discoveryCandidates, discoveryJobs } from "../db/schema";
import { readSecret, readSetting } from "../routes/settings";
import { plannedSearchCredits } from "./search-cost-plan";
import { creditUnits, modelMultiplier, providerModel, refreshProviderBalance, roleForPurpose, storedProviderCard, unitsToUsd } from "../ai/providers";
import { aiProviders } from "../db/schema";
import { AI_BATCH } from "../scoring/rank";
import { listAiModels } from "./aisearch";
import { collectInternalCandidates } from "./history";
import { AI_MAX_PHRASES } from "./aisearch";
import { buildQueryUsagePlan } from "./query-phrases";
import { loadRequestForQuery } from "./queries";
import { estimateAdaptiveCalls, preScoreCap } from "./adaptive";
import { analysisExecutionClampPaidSeo, isDiscoveryPipelineV2 } from "./pipeline-v2";
import { loadKnownDomainsForRequest } from "./known";
import { estimateDiscoveryWithAi } from "./estimate-ai";
import { buildDiscoveryCostManifest } from "./estimate-manifest";
import { applyDiscoveryModeTypicalFloor, resolveCurrentAnalysisMode, syntheticOrderedTotals, type SyntheticCostInput } from "./estimate-synthetic";

/**
 * برآورد هزینهٔ دلاریِ یک کشف پیش از شروع. هر مرحلهٔ پولی جدا حساب می‌شود:
 * اگر برای همان «کار + مدل» دست‌کم چند ردیف مصرف واقعی در ai_usage باشد، میانگین واقعی؛ وگرنه از قیمت مدل در OpenRouter و تعداد توکن تقریبی.
 * عدد «احتمالی» است، نه تعهد؛ بعد از کشف هزینهٔ واقعی کنارش نوشته می‌شود.
 */
export interface EstimateItem { step: string; label: string; model: string; calls: number; usd: number; basis: "history" | "price" | "default" }
export interface Estimate {
  usdMin: number; usdTypical: number; usdMax: number;
  /** جمع ردیف‌های مدل (بدون Serper) */
  aiUsdTypical: number;
  /** جمع ردیف‌های جست‌وجوی وب (Serper و رزرو OPR) */
  searchUsdTypical: number;
  /** history = دست‌کم یک مرحله از مصرف واقعی؛ price = فقط از قیمت مدل */
  basis: "history" | "price";
  /** خلاصهٔ فارسی برآورد هوش مصنوعی (پنل هزینه) */
  aiSummaryFa?: string;
  pricedBy?: "formula" | "ai" | "blended";
  items: EstimateItem[];
  /** پر است وقتی ارائه‌دهندهٔ سفارشی فعال است: موجودی و مصرف تقریبی این کشف برای نوار پیشرفت */
  provider?: { name: string; balance: number | null; balancePeak: number | null; balancePct: number | null; unitsEstimate: number; priced: boolean };
}

/** نقش «کار» برای قیمت‌گذاری و تاریخچه — برخی مراحل سئو مثل تحقیق شرکت با مدل سبک اجرا می‌شوند */
export function estimateBillingPurpose(step: string): string {
  if (step.startsWith("ai_search")) return "ai_search";
  if (step === "seo_insights" || step === "sales_brief" || step === "technical_seo" || step === "site_pages") return "company_profile";
  return step;
}

export function isSearchEstimateStep(step: string): boolean {
  return step.startsWith("search_") || step === "opr_reserve";
}

export function splitEstimateUsd(items: EstimateItem[]): { aiUsd: number; searchUsd: number } {
  let ai = 0;
  let search = 0;
  for (const it of items) {
    if (!(it.usd > 0)) continue;
    if (isSearchEstimateStep(it.step)) search += it.usd;
    else if (it.calls > 0 || it.step === "ai_retry") ai += it.usd;
  }
  return { aiUsd: round(ai), searchUsd: round(search) };
}

/** حداقل ردیف مصرف واقعی برای اعتماد به میانگین تاریخی */
const MIN_HISTORY = 5;
/** قیمت وقتی مدل در فهرست OpenRouter نبود (دلار برای هر یک میلیون توکن) */
const FALLBACK_PRICE = { prompt: 0.3, completion: 2.5 };
/**
 * افزونهٔ وب‌سرچ OpenRouter هر نتیجه را جدا حساب می‌کند. این عدد از حافظه است و باید با قیمت‌گذاری فعلی OpenRouter
 * تطبیق داده شود؛ مصرف واقعی ai_usage (که هزینهٔ افزونه را هم دارد) بعد از ۵ کشف جای آن را می‌گیرد.
 */
export const WEB_PLUGIN_USD_PER_RESULT = 0.001;
/** تعداد کاندیدی که اگر سابقه نباشد انتظار می‌رود */
const DEFAULT_CANDIDATES = 60;

const round = (n: number) => Math.round(n * 1e4) / 1e4;

const fillTpl = (tpl: string, product: string) => tpl.replace(/\{product\}/g, product).trim();

export async function estimateDiscovery(deps: AppDeps, requestId: number, cfg: ScoringConfig, opts: { phrases?: number; queryList?: string[]; generateQueries?: boolean; queryModel?: string; scoringModel?: string; profileModel?: string; /** تعویض حالت کشف در مودال — برآورد فرمولی بدون فراخوانی مدل هزینه */ skipAiCostEstimate?: boolean } = {}): Promise<Estimate> {
  const { db } = deps;
  const ai = await aiConfig(deps);
  const webItems: EstimateItem[] = [];
  const rawExec = cfg.discoveryRun?.analysisExecution ?? null;
  let aiPhraseCalls = Math.max(1, Math.min(AI_MAX_PHRASES, opts.phrases ?? 4));
  let googlePhrases = cfg.sources.google ? (opts.phrases ?? 0) : 0;
  if (opts.queryList?.length) {
    const forQuery = await loadRequestForQuery(deps, requestId);
    if (forQuery) {
      const seed = opts.queryList[0] ?? forQuery.title;
      const webQueries = [...opts.queryList, ...cfg.extraQueries.map((t) => fillTpl(t, seed)).filter(Boolean)];
      const reach = !!(await readSetting(db, "reach.enabled"));
      const usage = buildQueryUsagePlan(opts.queryList, webQueries, forQuery, {
        torob: !!cfg.sources.torob, emalls: !!(cfg.sources.emalls && (await readSetting(db, "discovery.emallsEnabled"))), google: !!cfg.sources.google, reach: !!(cfg.sources.web && reach), ai: !!(cfg.sources.ai && cfg.sources.aiModels.length),
      });
      aiPhraseCalls = Math.max(1, usage.ai);
      googlePhrases = usage.google;
    }
  }
  const tariff = Number(await readSetting(db, "discovery.usdPerSearchCredit"));
  const webEnabled = (await readSetting(db, "discovery.webSearchProvider")) !== "none";
  const usdPerCredit = webEnabled && Number.isFinite(tariff) && tariff > 0 ? tariff : null;
  const oprOn = !!(await readSecret(deps, "seo.openPageRankKey"));
  const execForCost = analysisExecutionClampPaidSeo(rawExec ?? undefined) ?? rawExec;
  const analysisMode = rawExec?.mode ?? resolveCurrentAnalysisMode(cfg);
  const maxResults = cfg.maxResults;
  const credits = plannedSearchCredits({
    googleSource: !!cfg.sources.google,
    googlePhrases,
    maxResults,
    exec: execForCost,
    openPageRankConfigured: oprOn,
    analysisMode,
  });
  const addUsd = (dest: EstimateItem[], step: string, label: string, usd: number) => {
    if (!(usd > 0)) return;
    dest.push({ step, label, model: "—", calls: 1, usd: round(usd), basis: "price" });
  };
  const smartModeEstimate = analysisMode === "smart";
  if (usdPerCredit) {
    addUsd(webItems, "search_discovery", "جست‌وجوی گوگل عبارت‌ها", credits.discovery * usdPerCredit);
    if (credits.discoveryBacklink > 0) {
      const perSite = credits.discoveryBacklink / Math.max(1, maxResults);
      addUsd(
        webItems,
        "search_discovery_backlink",
        smartModeEstimate
          ? `بک‌لینک و رپورتاژ هر سایت کشف هوشمند (حدود ${perSite} جست‌وجو × ${maxResults} سایت)`
          : "بک‌لینک و رپورتاژ اولیهٔ کشف هوشمند",
        credits.discoveryBacklink * usdPerCredit,
      );
    }
    if (smartModeEstimate && credits.retry > 0) {
      addUsd(webItems, "search_discovery_backlink_retry", "رزرو تلاش مجدد جست‌وجوی بک‌لینک/رپورتاژ", credits.retry * usdPerCredit);
    }
    if (smartModeEstimate && credits.supplement > 0) {
      addUsd(webItems, "search_discovery_supplement", "عبارت‌های مکمل گوگل در کشف هوشمند", credits.supplement * usdPerCredit);
    }
    addUsd(webItems, "search_offpage", "آف‌پیج و بک‌لینک (سئوی خودکار)", credits.offpage * usdPerCredit);
    addUsd(webItems, "search_visibility", "دیده شدن در گوگل", credits.visibility * usdPerCredit);
    addUsd(webItems, "search_brand", "جست‌وجوی برند", credits.brand * usdPerCredit);
  }
  if (rawExec && (rawExec.googleKeywordMax > 0 || rawExec.brandMentionCheck || rawExec.offpagePhase5) && execForCost && (execForCost.googleKeywordMax === 0 && !execForCost.brandMentionCheck && !execForCost.offpagePhase5)) {
    webItems.push({ step: "paid_seo_disabled", label: "رصد گوگل، برند و Off-page تطبیقی (غیرفعال در این اجرا)", model: "—", calls: 0, usd: 0, basis: "price" });
  }
  if (execForCost?.openPageScore) {
    webItems.push({ step: "ops_external", label: "OpenPageScore برای فینالیست‌ها (خارج از بودجهٔ AI و Serper؛ سقف ۱۰ درخواست در دقیقه؛ تعرفهٔ دلاری در این سیستم ثبت نشده)", model: "—", calls: 0, usd: 0, basis: "price" });
  }
  if (execForCost?.brokenLinks) {
    webItems.push({ step: "broken_links_direct", label: "لینک شکسته (درخواست مستقیم به سایت تأمین‌کننده؛ بدون اعتبار Serper و بدون مدل)", model: "—", calls: 0, usd: 0, basis: "price" });
  }
  addUsd(webItems, "opr_reserve", "رزرو داخلی OpenPageRank", credits.oprCalls * OPEN_PAGE_RANK_USD_FLOOR);
  // Supplemental pages and eligible retries are a reserve, not typical usage.
  const webReserve = round((credits.retry + credits.supplement) * (usdPerCredit ?? 0));
  // Paid web search can run independently of the AI provider.
  if (!ai) {
    const { searchUsd } = splitEstimateUsd(webItems);
    const snap = await storedProviderCard(deps);
    return {
      usdMin: searchUsd, usdTypical: searchUsd, usdMax: round(searchUsd + webReserve),
      aiUsdTypical: 0, searchUsdTypical: searchUsd, basis: "price", items: webItems,
      ...(snap ? { provider: snap } : {}),
    };
  }
  // Apply custom provider rates to AI calls only.
  const items: EstimateItem[] = [];
  const models = new Map((await listAiModels(deps)).map((m) => [m.id, m]));
  const price = (model: string) => { const m = models.get(model); return m && m.promptPerM != null && m.completionPerM != null ? { prompt: m.promptPerM, completion: m.completionPerM } : FALLBACK_PRICE; };
  const byTokens = (model: string, promptTokens: number, completionTokens: number) => { const p = price(model); return (promptTokens * p.prompt + completionTokens * p.completion) / 1e6; };

  // میانگین مصرف واقعی هر «کار + مدل» در ۹۰ روز گذشته
  const since = new Date(Date.now() - 90 * 86_400_000);
  const rows = await db.select({ purpose: aiUsage.purpose, model: aiUsage.model, n: sql<number>`count(*)::int`, avg: sql<string>`avg(${aiUsage.costUsd})::text` })
    .from(aiUsage).where(and(gte(aiUsage.at, since), gt(aiUsage.costUsd, "0"))).groupBy(aiUsage.purpose, aiUsage.model);
  const history = (purpose: string, model: string) => {
    const r = rows.find((x) => x.purpose === purpose && x.model === model);
    return r && r.n >= MIN_HISTORY && Number(r.avg) > 0 ? Number(r.avg) : null;
  };

  /** توکن تقریبی هر فراخوانی هر مرحله؛ فقط برای برآورد ارائه‌دهندهٔ سفارشی (توکن × ضریب = واحد اعتبار) */
  const tokensOf = new Map<EstimateItem, number>();
  const add = (step: string, label: string, model: string, calls: number, perCallHistory: number | null, perCallPrice: number, tokens = 0) => {
    if (calls <= 0) return;
    const per = perCallHistory ?? perCallPrice;
    items.push({ step, label, model, calls, usd: round(per * calls), basis: perCallHistory != null ? "history" : "price" });
    tokensOf.set(items[items.length - 1], tokens);
  };

  // ساخت عبارت‌ها (اگر عبارت ذخیره‌شده‌ای نباشد)
  const qModel = opts.queryModel ?? (await queryModelOverride(deps)) ?? ai.model;
  if (opts.generateQueries) add("query_gen", "ساخت عبارت‌های جست‌وجو", qModel, 1, history("query_gen", qModel), byTokens(qModel, 700, 200), 900);

  const knownCount = (await loadKnownDomainsForRequest(db, requestId)).length;
  const queryCount = opts.queryList?.length ?? opts.phrases ?? 7;
  const adaptiveEst = estimateAdaptiveCalls(cfg.maxResults, knownCount, queryCount);
  if (adaptiveEst.complementCalls >= 1) {
    add("query_gen", "عبارات مکمل کشف (حداکثر یک بار در اجرا)", qModel, 1, history("query_gen", qModel), byTokens(qModel, 800, 250), 1050);
  }

  const supplementAiCalls = cfg.sources.ai && cfg.sources.aiModels.length ? adaptiveEst.supplementAiCalls : 0;
  if (cfg.sources.ai && cfg.sources.aiModels.length) {
    for (const m of cfg.sources.aiModels) {
      const hist = history("ai_search", m) ?? (() => { const r = rows.find((x) => x.purpose === "ai_search" && x.model.startsWith(m + ":") && x.n >= MIN_HISTORY && Number(x.avg) > 0); return r ? Number(r.avg) : null; })();
      const webResults = cfg.sources.webResults ?? WEB_RESULTS_DEFAULT;
      const totalAiCalls = aiPhraseCalls + supplementAiCalls;
      const pluginFloor = OPENROUTER_WEB_PLUGIN_USD_FLOOR * Math.min(webResults, 10);
      const perPrice = byTokens(m, 6000, 1500) + WEB_PLUGIN_USD_PER_RESULT * webResults;
      const perHist = webResults === WEB_RESULTS_DEFAULT ? hist : null;
      add(`ai_search:${m}`, `جست‌وجوی هوش مصنوعی «${m}»`, m, totalAiCalls, perHist, Math.max(perPrice, pluginFloor), 6000 + 1500 + 700 * webResults);
    }
  }

  // هزینهٔ امتیازدهی با تعداد دسته‌های واقعی محاسبه می‌شود.
  /** کاندیدهای مراحل سنگین (بک‌لینک، تحقیق، امتیازدهی) از تعداد نتیجهٔ خواسته‌شده می‌آید، مثل runner */
  const deepCap = preScoreCap(cfg.maxResults);
  let deepCount = Math.min(DEFAULT_CANDIDATES, deepCap);
  const pipelineV2 = await isDiscoveryPipelineV2(deps);
  const insightsCap = rawExec ? Math.min(cfg.maxResults, rawExec.insightsTarget) : null;
  const fetchSitesEst = !!(rawExec?.fetchSites ?? cfg.fetchSites);
  const crit = aiCriteria(cfg);
  if (crit.length) {
    const lastJobs = await db.select({ id: discoveryJobs.id }).from(discoveryJobs).where(eq(discoveryJobs.kind, "builtin")).orderBy(desc(discoveryJobs.id)).limit(20);
    let expected = DEFAULT_CANDIDATES;
    if (lastJobs.length >= 3) {
      // فقط نتیجه‌های وب؛ تأمین‌کننده‌های داخلی جدا و با شمار واقعی همین نیاز اضافه می‌شوند
      const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(discoveryCandidates).where(sql`${discoveryCandidates.jobId} in (${sql.join(lastJobs.map((j) => sql`${j.id}`), sql`, `)}) and ${discoveryCandidates.source} !~ '(^|[+])(history|internal)([+]|$)'`);
      expected = Math.max(10, Math.round((r?.n ?? 0) / lastJobs.length));
    }
    try { expected += (await collectInternalCandidates(deps, { requestId, cfg })).raws.length; } catch { /* برآورد بدون داخلی‌ها */ }
    expected = Math.min(expected, cfg.maxResults, 120, deepCap);
    if (pipelineV2 && insightsCap != null && rawExec?.mode !== "smart") expected = Math.min(expected, insightsCap);
    if (rawExec?.mode === "smart") expected = cfg.maxResults;
    deepCount = expected;
    const scoreN = Math.max(1, expected);
    const sModel = opts.scoringModel ?? ai.model;
    const siteTok = fetchSitesEst ? 150 : 0;
    const critTok = crit.length * 45;
    const perCand = byTokens(sModel, 220 + siteTok, critTok);
    const overhead = byTokens(sModel, 420, 0);
    const batchCount = Math.ceil(scoreN / AI_BATCH);
    const perScoreCall = perCand + overhead * batchCount / scoreN;
    const scoreHist = history("discovery_score", sModel);
    const histPerCand = scoreHist != null ? scoreHist * batchCount / scoreN : null;
    add(
      "discovery_score",
      "امتیازدهی هوشمند کاندیدها",
      sModel,
      scoreN,
      histPerCand,
      perScoreCall,
      220 + siteTok + critTok + Math.round(420 * batchCount / scoreN),
    );
  }

  // تحقیق دربارهٔ شرکت‌ها: متناسب با سقف تحلیل حالت کشف وقتی snapshot اجرا دارد
  const enrichTop = rawExec?.mode === "smart" ? 0 : Number(await readSetting(db, "discovery.enrichTop"));
  const pModel = opts.profileModel ?? (await queryModelOverride(deps)) ?? ai.model;
  const profileCalls = rawExec?.mode === "smart"
    ? discoveryEnrichPoolCap(cfg.maxResults, cfg.maxResults, rawExec, enrichTop)
    : enrichTop > 0 ? Math.min(deepCount, cfg.maxResults, enrichTop, insightsCap ?? cfg.maxResults) : 0;
  if (profileCalls > 0) add("company_profile", "تحقیق دربارهٔ شرکت‌ها", pModel, profileCalls, history("company_profile", pModel), byTokens(pModel, 3500, 450), 3950);

  const seoInsightsOn = false;
  if (seoInsightsOn && rawExec && insightsCap != null && insightsCap > 0) {
    const pageMult = rawExec.multiPageOnPage ? Math.min(8, Math.max(1, rawExec.multiPageMax)) : 1;
    const insightPasses = insightsCap * pageMult;
    const enrichFactor = rawExec.enrichDepth === "full" ? 1.4 : rawExec.enrichDepth === "normal" ? 1.12 : 1;
    const profHist = history("company_profile", pModel);
    const promptBase = Math.round(1200 * enrichFactor * (0.65 + pageMult * 0.09));
    const compBase = Math.round(480 * enrichFactor);
    const perInsight = byTokens(pModel, promptBase, compBase);
    add("seo_insights", `تحلیل تکمیلی سئو (${rawExec.modeLabel})`, pModel, insightPasses, profHist, perInsight, promptBase + compBase);
    if (rawExec.professionalSalesBrief) {
      add("sales_brief", "خلاصهٔ فروش حرفه‌ای برای فینالیست‌ها", pModel, insightsCap, profHist, byTokens(pModel, 950, 300), 1250);
    }
    if (rawExec.technicalEnhance) {
      const techN = Math.min(insightsCap, rawExec.seoCheckTop > 0 ? rawExec.seoCheckTop : insightsCap);
      add("technical_seo", "غنی‌سازی فنی سئو", pModel, techN, profHist, byTokens(pModel, 1150, 340), 1490);
    }
    if (pageMult > 1) {
      const extraPages = insightsCap * (pageMult - 1);
      add("site_pages", "خواندن صفحات اضافهٔ سایت (On-page)", pModel, extraPages, profHist, byTokens(pModel, 650, 120), 770);
    }
  }

  // ارائه‌دهندهٔ سفارشی فعال است: اجرا با مدل‌های نقش او انجام می‌شود (نه شناسه‌های OpenRouter)
  // و هزینه = میانگین واقعی همان «کار + مدل» یا (توکن × ضریب مدل × قیمت هر واحد)؛ بدون قیمت صفر
  let provider: Estimate["provider"];
  if (ai.provider) {
    const p = ai.provider;
    const seenSearch = items.findIndex((i) => i.step.startsWith("ai_search"));
    let units = 0;
    for (let k = items.length - 1; k >= 0; k--) {
      const it = items[k];
      const billPurpose = estimateBillingPurpose(it.step);
      // فقط یک جست‌وجوی هوش مصنوعی اجرا می‌شود (runner فقط مدل اول را می‌گیرد)
      if (billPurpose === "ai_search" && k !== seenSearch) { items.splice(k, 1); continue; }
      const model = providerModel(p, roleForPurpose(billPurpose));
      const mult = await modelMultiplier(p, model);
      const itUnits = creditUnits((tokensOf.get(it) ?? 0) * it.calls, mult);
      units += itUnits;
      const hist = history(billPurpose, model);
      const historyCalls = billPurpose === "discovery_score" ? Math.ceil(it.calls / AI_BATCH) : it.calls;
      const usd = hist != null ? hist * historyCalls : unitsToUsd(p, itUnits);
      items[k] = { ...it, model, usd: round(usd), basis: hist != null ? "history" : "price", ...(billPurpose === "ai_search" ? { step: `ai_search:${model}`, label: `جست‌وجوی هوش مصنوعی «${model}»` } : {}) };
    }
    // موجودی تازه (کش ۶۰ ثانیه، مهلت ۳ ثانیه)؛ در خطا همان مقدار ذخیره‌شده
    let [row] = await db.select({ balance: aiProviders.lastBalance, peak: aiProviders.balancePeak, at: aiProviders.lastBalanceAt }).from(aiProviders).where(eq(aiProviders.id, p.id));
    if (p.balancePath && (!row?.at || Date.now() - row.at.getTime() > 60_000)) {
      if ((await refreshProviderBalance(deps, p, 3_000)) !== null) [row] = await db.select({ balance: aiProviders.lastBalance, peak: aiProviders.balancePeak, at: aiProviders.lastBalanceAt }).from(aiProviders).where(eq(aiProviders.id, p.id));
    }
    const balance = row?.balance == null ? null : Number(row.balance), peak = row?.peak == null ? null : Number(row.peak);
    provider = { name: p.name, balance, balancePeak: peak, balancePct: balance != null && peak ? Math.max(0, Math.min(100, Math.round((balance / peak) * 100))) : null, unitsEstimate: Math.round(units), priced: !!p.usdPerMillion };
  }
  items.push(...webItems);
  const aiRetryReserve = Math.max(0, ...items
    .filter((item) => item.step.startsWith("ai_search") && item.calls > 0)
    .map((item) => item.usd / item.calls));

  const formula = splitEstimateUsd(items);
  let { aiUsd, searchUsd } = formula;
  let typical = round(aiUsd + searchUsd);
  const fromHistory = items.some((i) => i.basis === "history");

  const sumSteps = (key: string) => items.filter((i) => i.step.startsWith(key)).reduce((sum, i) => sum + i.usd, 0);
  const scoreItem = items.find((i) => i.step === "discovery_score");
  const profileItem = items.find((i) => i.step === "company_profile");
  const insightItem = items.find((i) => i.step === "seo_insights");
  const scoringPerCall =
    scoreItem && scoreItem.calls > 0 ? scoreItem.usd / scoreItem.calls : byTokens(opts.scoringModel ?? ai.model, 370, 90);
  const profilePerCall =
    profileItem && profileItem.calls > 0 ? profileItem.usd / profileItem.calls : byTokens(pModel, 3500, 450);
  const insightPerPass =
    insightItem && insightItem.calls > 0 ? insightItem.usd / insightItem.calls : byTokens(pModel, 1400, 520);
  const synthIn: SyntheticCostInput = {
    maxResults: cfg.maxResults,
    googlePhrases,
    googleSource: !!cfg.sources.google,
    enrichTop,
    usdPerCredit,
    oprReserveUsd: credits.oprCalls * OPEN_PAGE_RANK_USD_FLOOR,
    aiSearchUsd: sumSteps("ai_search"),
    queryGenUsd: sumSteps("query_gen"),
    scoringUsdPerCall: scoringPerCall,
    profileUsdPerCall: profilePerCall,
    insightUsdPerPass: insightPerPass,
    seoInsightsOn,
  };
  const orderedSynth = syntheticOrderedTotals(synthIn);
  const mode =
    rawExec?.mode === "fast" || rawExec?.mode === "standard" || rawExec?.mode === "professional"
      ? rawExec.mode
      : resolveCurrentAnalysisMode(cfg);
  const synthFloor = orderedSynth[mode];

  let aiSummaryFa: string | undefined;
  let pricedBy: Estimate["pricedBy"] = "formula";
  let aiEstimateOn = true;
  try {
    aiEstimateOn = (await readSetting(db, "discovery.aiCostEstimate")) !== false;
  } catch {
    aiEstimateOn = true;
  }
  if (aiEstimateOn && rawExec && mode !== "smart" && !opts.skipAiCostEstimate) {
    const reachOn = !!(await readSetting(db, "reach.enabled"));
    const manifest = buildDiscoveryCostManifest({
      cfg,
      modeLabel: rawExec.modeLabel,
      execAi: rawExec,
      execSearch: execForCost ?? rawExec,
      credits,
      usdPerCredit,
      formulaUsdTypical: typical,
      formulaUsdByMode: orderedSynth,
      googlePhrases,
      reachOn,
      itemsFa: items.filter((i) => i.usd > 0).map((i) => `${i.label}: حدود $${i.usd} (${i.calls} فراخوانی)`),
    });
    const aiEst = await estimateDiscoveryWithAi(deps, manifest);
    if (aiEst && typical > 0) {
      aiSummaryFa = aiEst.summaryFa;
      // Never mix unrelated maxima from the model with the formula's split.
      const increase = round(Math.max(0, aiEst.usdTypical - typical));
      if (increase > 0) {
        pricedBy = "blended";
        const webIncrease = searchUsd > 0 ? Math.min(increase, Math.max(0, aiEst.searchUsd - searchUsd)) : 0;
        searchUsd = round(searchUsd + webIncrease);
        typical = round(typical + increase);
        aiUsd = round(typical - searchUsd);
      }
    }
  }

  if (typical < synthFloor) {
    const bump = synthFloor - typical;
    typical = synthFloor;
    aiUsd = round(aiUsd + bump);
  }

  const floored = applyDiscoveryModeTypicalFloor(mode, typical, orderedSynth, synthIn, searchUsd);
  if (floored > typical) {
    aiUsd = round(aiUsd + (floored - typical));
    typical = floored;
  }

  addUsd(items, "search_adjustment", "تعدیل برآورد جست‌وجوی وب", round(searchUsd - formula.searchUsd));
  addUsd(items, "estimate_adjustment", "تعدیل برآورد مدل و ظرفیت اجرا", round(aiUsd - formula.aiUsd));

  // تاریخچه دقیق‌تر است و بازه را باریک‌تر می‌کند
  const [lo, hi] = fromHistory ? [0.7, 1.6] : [0.5, 2];
  return {
    usdMin: round(typical * lo),
    usdTypical: typical,
    usdMax: round(Math.max(typical * hi, typical + webReserve + aiRetryReserve)),
    aiUsdTypical: round(aiUsd),
    searchUsdTypical: round(searchUsd),
    basis: fromHistory ? "history" : "price",
    ...(aiSummaryFa ? { aiSummaryFa } : {}),
    pricedBy,
    items,
    ...(provider ? { provider } : {}),
  };
}

/** باقی‌ماندهٔ سقف هزینهٔ روزانهٔ هوش مصنوعی؛ null یعنی سقفی تنظیم نشده. */
export async function dailyCapRemainingUsd(deps: AppDeps): Promise<number | null> {
  const ai = await aiConfig(deps);
  const capUsd = ai?.capUsd ?? ((await storedProviderCard(deps)) ? Number(await readSetting(deps.db, "ai.dailyCostCapUsd")) : 0);
  if (!(capUsd > 0)) return null;
  const spent = ai?.provider || !ai ? (await spentTodayAllProvidersUsd(deps.db)) + (await pendingAiReservationUsd(deps.db)) : await spentTodayUsd(deps.db);
  return Math.max(0, round(capUsd - spent));
}
