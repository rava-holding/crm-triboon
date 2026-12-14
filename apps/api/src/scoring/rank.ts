import { eq, inArray } from "drizzle-orm";
import { aiCriteria, faNum, needsSiteText, scoreCandidate, type BreakdownItem, type CandidateFacts, type ScoringConfig, type SeoActivityStatus, type SeoAnalysisReport, type SeoFacts, type SeoInsightsStatus } from "@triboon/shared";
import type { AppDeps } from "../context";
import { AiError, aiConfig, chatJsonDetailed, queryModelOverride, type ChatUsage } from "../ai/llm";
import { companyProfiles, products, supplierProducts, suppliers } from "../db/schema";
import { supplierFacts, withTextMatch, type BuildFactsOptions } from "./facts";
import { sortRanked } from "./ranking";
import { loadNeed, needForAi, type NeedContext } from "./need";
import { fetchSites } from "./site";
import { discoveryScoreSystem } from "../discovery/discovery-score-prompt";
import { activeProvider, providerModel } from "../ai/providers";

/** سقف زمان هر دستهٔ امتیازدهی؛ کل کشف را abort نمی‌کند (فقط همان batch قطع می‌شود). */
export const DISCOVERY_SCORE_TIMEOUT_MS = () => Number(process.env.DISCOVERY_SCORE_TIMEOUT_MS ?? 20_000);

/** مدل امتیازدهی: با ارائه‌دهندهٔ فعال همیشه مدل main همان Provider، نه queryModel یا OpenRouter. */
export async function resolveDiscoveryScoreModel(deps: AppDeps, explicit?: string): Promise<string | undefined> {
  const cfg = await aiConfig(deps);
  const pv = cfg?.provider ?? (await activeProvider(deps));
  if (pv) {
    const main = providerModel(pv, "main");
    if (explicit && Object.values(pv.models).some((m) => m?.trim() === explicit.trim())) return explicit;
    return main || undefined;
  }
  return explicit?.trim() || cfg?.model;
}


/** کاندید خام کشف (وب یا ایجنت) پیش از امتیازدهی. */
export interface RawCandidate {
  name: string; domain: string; city?: string | null;
  sources: string[]; rank: number | null; evidence: string[];
  /** با کدام منبع و عبارت پیدا شد (فقط برای نمایش در کشو) */
  foundBy?: { source: string; query: string }[];
  /** چند منبع در این کشف جست‌وجو شد */
  searchedSources?: number;
  existingSupplierId?: string | null;
  /** توضیح فعالیت شرکت (پروفایل) و محصولات کاتالوگیِ تأمین‌کنندهٔ هم‌دامنه؛ زمینهٔ شباهت متنی و پرسش هوشمند */
  profileText?: string | null; catalogProducts?: string[];
  siteText?: string | null;
  external?: Record<string, { value: number; note?: string }>;
  /** بررسی بک‌لینک/رپورتاژ (اگر انجام شده) */
  seo?: SeoFacts | null;
  /** چرا بررسی رپورتاژ برای این کاندید انجام نشد */
  seoNote?: string | null;
  seoActivityStatus?: SeoActivityStatus | null;
  /** تحلیل تکمیلی سئو (فاز ۱) */
  seoAnalysis?: SeoAnalysisReport | null;
  seoAnalysisNote?: string | null;
  seoInsightsStatus?: SeoInsightsStatus | null;
  discoveryScores?: import("@triboon/shared").SeoDiscoveryScores | null;
  smartSalesRecommendation?: import("@triboon/shared").SmartSalesRecommendation | null;
  professionalSalesBrief?: import("@triboon/shared").ProfessionalSalesBrief | null;
  professionalSalesBriefSource?: string | null;
  seoPanelAiReview?: import("@triboon/shared").SeoPanelAiReview | null;
}

export interface Ranked {
  raw: RawCandidate; facts: CandidateFacts; score: number; confidence: number; breakdown: BreakdownItem[]; excluded: boolean; excludedReason: string | null; reason: string | null;
}

export type { BuildFactsOptions };

/** برای هر کاندید، توضیح فعالیت شرکت (پروفایل ذخیره‌شده) و محصولات کاتالوگی تأمین‌کنندهٔ هم‌دامنه را می‌آورد. */
export async function attachCatalogContext(deps: AppDeps, raws: RawCandidate[]): Promise<void> {
  const domains = [...new Set(raws.map((r) => r.domain).filter(Boolean))];
  if (!domains.length) return;
  const profs = await deps.db.select({ domain: companyProfiles.domain, activity: companyProfiles.activity, summary: companyProfiles.summary }).from(companyProfiles).where(inArray(companyProfiles.domain, domains));
  const text = new Map(profs.map((p) => [p.domain, [p.activity, p.summary].filter(Boolean).join(" ")]));
  const sup = await deps.db.select({ id: suppliers.id, domain: suppliers.domain }).from(suppliers).where(inArray(suppliers.domain, domains));
  const byDomain = new Map(sup.map((x) => [x.domain!, x.id]));
  const prods = sup.length ? await deps.db.select({ supplierId: supplierProducts.supplierId, name: products.name }).from(supplierProducts).innerJoin(products, eq(products.id, supplierProducts.productId)).where(inArray(supplierProducts.supplierId, sup.map((x) => x.id))) : [];
  for (const r of raws) {
    r.profileText ??= text.get(r.domain) || null;
    const sid = r.existingSupplierId ?? byDomain.get(r.domain);
    r.catalogProducts ??= sid ? prods.filter((p) => p.supplierId === sid).map((p) => p.name) : [];
  }
}

/** دادهٔ داخلی (برای تأمین‌کنندهٔ موجود) + شباهت متن نیاز (عنوان، محصولات و دسته با کلیدواژه‌ها) به کاندید را اضافه می‌کند. */
export async function buildFacts(deps: AppDeps, requestId: number, raws: RawCandidate[], opts: BuildFactsOptions = {}): Promise<CandidateFacts[]> {
  const ids = raws.map((r) => r.existingSupplierId).filter((x): x is string => !!x);
  const internal = await supplierFacts(deps.db, requestId, ids);
  const need = opts.need ?? await loadNeed(deps.db, requestId);
  await attachCatalogContext(deps, raws);
  const siteMatch = opts.includeRelevantSiteInTextMatch === true;
  return raws.map((r) => {
    const base: CandidateFacts = {
      name: r.name, domain: r.domain, city: r.city ?? null, sources: r.sources, searchedSources: r.searchedSources, rank: r.rank, evidence: r.evidence, foundBy: r.foundBy, siteText: r.siteText ?? null, external: r.external,
      seo: r.seo ?? undefined, seoNote: r.seoNote ?? null, seoActivityStatus: r.seoActivityStatus ?? undefined,
      seoAnalysis: r.seoAnalysis ?? undefined, seoAnalysisNote: r.seoAnalysisNote ?? null, seoInsightsStatus: r.seoInsightsStatus ?? undefined,
      discoveryScores: r.discoveryScores ?? undefined,
      smartSalesRecommendation: r.smartSalesRecommendation ?? undefined,
      professionalSalesBrief: r.professionalSalesBrief ?? undefined,
      professionalSalesBriefSource: r.professionalSalesBriefSource ?? undefined,
      seoPanelAiReview: r.seoPanelAiReview ?? undefined,
      contextText: r.profileText ?? null,
    };
    const inn = r.existingSupplierId ? internal.get(r.existingSupplierId) : undefined;
    // برای تأمین‌کنندهٔ موجود، شاهد وب با محصولات ثبت‌شده‌اش ترکیب می‌شود
    const merged: CandidateFacts = inn ? { ...inn, ...base, name: r.name, evidence: [...r.evidence, ...(inn.evidence ?? [])], contextText: [inn.contextText, r.profileText].filter(Boolean).join(" ") || null } : base;
    return withTextMatch(merged, need, siteMatch);
  });
}

/** برای معیارهای «متن سایت»، صفحهٔ اصلی چند کاندید برتر خوانده می‌شود (حداکثر ۴۰ سایت). */
export async function attachSiteText(cfg: ScoringConfig, raws: RawCandidate[], log: (m: string) => void, limit = 40, onProgress?: (done: number, total: number) => void, budgetMs?: number): Promise<void> {
  if (!needsSiteText(cfg)) return;
  const need = raws.filter((r) => !r.siteText).slice(0, limit);
  if (!need.length) return;
  const got = await fetchSites(need.map((r) => r.domain), 4, onProgress, { budgetMs });
  for (const r of need) r.siteText = got.get(r.domain) ?? null;
  log(`متن صفحهٔ اصلی ${got.size} از ${need.length} سایت خوانده شد${got.size < need.length ? " (بقیه کند بودند یا در دسترس نبودند)" : ""}`);
}

const AI_SYSTEM = discoveryScoreSystem;
type AiCrit = { id: string; question: string };
/** دستهٔ کوچک‌تر تا timeout بیست‌ثانیه‌ای با حجم پاسخ جور باشد؛ شکست یک دسته بقیه را نمی‌اندازد. */
export const AI_BATCH = 4;
const AI_MAX_STORES = 120;
const AI_PARALLEL = 2;
const AI_SITE_CHARS = 240;
const aiUserPrompt = (need: NeedContext, crit: AiCrit[], raws: RawCandidate[], withSite = true) => JSON.stringify({
  need: needForAi(need), criteria: crit,
  stores: raws.map((r, id) => ({
    id, name: r.name, domain: r.domain, evidence: r.evidence.slice(0, 3),
    activity: r.profileText?.slice(0, 300) || undefined, catalogProducts: r.catalogProducts?.length ? r.catalogProducts.slice(0, 8) : undefined,
    site: withSite && r.siteText ? r.siteText.slice(0, AI_SITE_CHARS) : undefined,
  })),
});
/** متن سایت‌ها گاهی دیوار آتش جلوی سرویس را فعال می‌کند؛ در این حالت یک بار بدون متن سایت پرسیده می‌شود. */
async function askOnce(deps: AppDeps, purpose: string, need: NeedContext, crit: AiCrit[], raws: RawCandidate[], opts: { model?: string; timeoutMs?: number; requestId?: number; jobId?: number; signal?: AbortSignal; budgetIdempotencyKey?: string; maxCompletionTokens?: number }) {
  try { return { ...(await chatJsonDetailed(deps, purpose, AI_SYSTEM, aiUserPrompt(need, crit, raws), opts)), siteOmitted: false }; }
  catch (e) {
    if (!(e instanceof AiError && e.blocked)) throw e;
    const nosite = opts.budgetIdempotencyKey ? { ...opts, budgetIdempotencyKey: `${opts.budgetIdempotencyKey}|nosite` } : opts;
    return { ...(await chatJsonDetailed(deps, purpose, AI_SYSTEM, aiUserPrompt(need, crit, raws, false), nosite)), siteOmitted: true };
  }
}

/**
 * اگر مدل امتیازدهی بعد از تلاش‌های خودش (پاسخ خالی، timeout) باز هم جواب نداد، همان دسته با مدل دیگری (پشتیبان، مدل سبک یا مدل اصلی) پرسیده می‌شود
 * تا امتیاز کاندیدها به‌خاطر یک مدل خراب بی‌داده نماند.
 */
async function askAi(deps: AppDeps, purpose: string, need: NeedContext, crit: AiCrit[], raws: RawCandidate[], opts: { model?: string; timeoutMs?: number; requestId?: number; jobId?: number; signal?: AbortSignal; budgetIdempotencyKey?: string; maxCompletionTokens?: number }) {
  const stickyScoring = purpose === "discovery_score" || purpose === "model_compare";
  const callOpts = stickyScoring
    ? {
      ...opts,
      model: await resolveDiscoveryScoreModel(deps, opts.model),
      timeoutMs: opts.timeoutMs ?? DISCOVERY_SCORE_TIMEOUT_MS(),
      signal: AbortSignal.timeout(DISCOVERY_SCORE_TIMEOUT_MS()),
    }
    : opts;
  try { return { ...(await askOnce(deps, purpose, need, crit, raws, callOpts)), fallbackModel: null as string | null }; }
  catch (e) {
    if (opts.signal?.aborted || !(e instanceof AiError) || e.blocked || (e.status != null && e.status >= 400 && e.status < 500 && e.status !== 429)) throw e;
    if (stickyScoring) throw e;
    const cfg = await aiConfig(deps);
    const used = opts.model ?? cfg?.model;
    const alt = [cfg?.fallbackModel, await queryModelOverride(deps), cfg?.model].find((m): m is string => !!m && m !== used);
    if (!alt) throw e;
    return { ...(await askOnce(deps, purpose, need, crit, raws, { ...opts, model: alt })), fallbackModel: alt };
  }
}

type AiReply = { items?: { id: number; answers?: Record<string, { value: number; note?: string }> }[] };
const cleanAnswer = (a: { value: number; note?: string }) => ({ value: Math.max(0, Math.min(1, a.value)), note: a.note?.slice(0, 200) });

/** پاسخ مدل امتیازدهی: فقط id معتبر batch و criterionهای پرسیده‌شده؛ مقادیر بیرون ۰–۱ بریده می‌شوند. */
export function applyDiscoveryScoreReply(batch: RawCandidate[], criterionIds: readonly string[], reply: AiReply): number {
  const allowed = new Set(criterionIds);
  let applied = 0;
  for (const it of reply.items ?? []) {
    if (!Number.isInteger(it.id) || it.id < 0 || it.id >= batch.length || !it.answers) continue;
    const raw = batch[it.id];
    raw.external = { ...(raw.external ?? {}) };
    for (const [cid, a] of Object.entries(it.answers)) {
      if (!allowed.has(cid) || !Number.isFinite(a?.value)) continue;
      raw.external[cid] = cleanAnswer(a);
      applied++;
    }
  }
  return applied;
}

/**
 * معیارهای هوشمند (ai) با مدل زبانی سرور. همهٔ کاندیدها (تا ۱۲۰، به ترتیب بهترین) در دسته‌های ۲۰تایی و با ۳ دستهٔ هم‌زمان پرسیده می‌شوند؛
 * شکست یک دسته بقیه را نمی‌اندازد. اگر مدل تنظیم نباشد، معیار در محاسبه نمی‌آید.
 */
export async function attachAiAnswers(deps: AppDeps, cfg: ScoringConfig, need: NeedContext, raws: RawCandidate[], log: (m: string) => void, requestId?: number, extra: { jobId?: number; signal?: AbortSignal; model?: string; /** سقف تعداد کاندیدی که از مدل پرسیده می‌شود (از تعداد نتیجهٔ خواسته‌شده) */ maxStores?: number; /** سقف زمان کل برای همهٔ batchها */ wallMs?: number; onProgress?: (done: number, total: number) => void } = {}): Promise<boolean> {
  const crit = aiCriteria(cfg);
  if (!crit.length || !raws.length) return false;
  if (!(await aiConfig(deps))) { log("معیار هوشمند تعریف شده ولی مدل زبانی تنظیم نیست؛ این معیار در امتیاز نیامد"); return false; }
  await attachCatalogContext(deps, raws);
  const scope = raws.slice(0, Math.min(AI_MAX_STORES, extra.maxStores ?? AI_MAX_STORES));
  if (raws.length > scope.length) log(`پرسش هوشمند فقط برای ${faNum(scope.length)} کاندید برتر از ${faNum(raws.length)} انجام شد`);
  const batches: { offset: number; items: RawCandidate[] }[] = [];
  for (let i = 0; i < scope.length; i += AI_BATCH) batches.push({ offset: i, items: scope.slice(i, i + AI_BATCH) });
  const questions = crit.map((c) => ({ id: c.id, question: c.params.prompt || c.label }));
  const critIds = crit.map((c) => c.id);
  let applied = 0, failed = 0, siteOmitted = false, lastError = "", batchesDone = 0, viaFallback = 0, fallbackName = "";
  const scoreModel = await resolveDiscoveryScoreModel(deps, extra.model);
  const wallStart = Date.now();
  const wallMs = extra.wallMs;
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(AI_PARALLEL, batches.length) }, async () => {
    while (next < batches.length) {
      if (wallMs != null && Date.now() - wallStart > wallMs) return;
      const b = batches[next++];
      if (extra.signal?.aborted) return;
      try {
        const r = await askAi(deps, "discovery_score", need, questions, b.items, {
          requestId, jobId: extra.jobId, signal: extra.signal, model: scoreModel, timeoutMs: DISCOVERY_SCORE_TIMEOUT_MS(),
          maxCompletionTokens: 480,
          budgetIdempotencyKey: extra.jobId != null ? `ai|discovery_score|j${extra.jobId}|b${b.offset}` : undefined,
        });
        if (r.siteOmitted) siteOmitted = true;
        if (r.fallbackModel) { viaFallback++; fallbackName = r.fallbackModel; }
        applied += applyDiscoveryScoreReply(b.items, critIds, r.reply as AiReply);
      } catch (e) {
        if (extra.signal?.aborted) throw extra.signal.reason;
        failed++; lastError = e instanceof Error ? e.message : "خطا";
      }
      extra.onProgress?.(++batchesDone, batches.length);
    }
  }));
  if (wallMs != null && batchesDone < batches.length) log(`سقف زمان امتیازدهی (${faNum(Math.round(wallMs / 1000))} ثانیه)؛ ${faNum(batchesDone)} از ${faNum(batches.length)} دسته انجام شد`);
  if (siteOmitted) log("متن سایت‌ها به مدل نرسید (محدودیت سرویس)؛ امتیاز هوشمند برای بعضی دسته‌ها فقط با نام و نشانه‌ها داده شد");
  if (viaFallback) log(`مدل امتیازدهی پاسخ نداد؛ ${faNum(viaFallback)} دسته با «${fallbackName}» امتیاز گرفت`);
  if (failed) log(`هوش مصنوعی: ${faNum(failed)} از ${faNum(batches.length)} دسته پاسخ نداد (${lastError})`);
  // پاسخ موفق بدون امتیاز قابل‌استفاده نباید «امتیازدهی شد» گزارش شود
  if (!applied) { if (!failed) log("مدل زبانی پاسخ داد ولی امتیاز قابل‌استفاده‌ای نداشت؛ مدل را در تنظیمات عوض کنید"); return false; }
  log("معیارهای هوشمند با مدل زبانی پاسخ داده شد");
  return true;
}

/** همان پرسش امتیازدهی با یک مدل مشخص و بدون ذخیرهٔ نتیجه؛ برای مقایسهٔ مدل‌ها. */
export async function scoreWithModel(deps: AppDeps, model: string, need: NeedContext, crit: AiCrit[], raws: RawCandidate[], requestId?: number): Promise<{ answers: { domain: string; criterion: string; value: number; note?: string }[]; usage: ChatUsage; siteOmitted: boolean; preview: string }> {
  await attachCatalogContext(deps, raws);
  const { reply, usage, siteOmitted } = await askAi(deps, "model_compare", need, crit, raws.slice(0, 60), { model, timeoutMs: 90_000, requestId });
  const critIds = crit.map((c) => c.id);
  // Keep each model’s answers isolated, including when a later reply is empty.
  const slice: RawCandidate[] = raws.slice(0, 60).map(raw => ({ ...raw, external: {} }));
  applyDiscoveryScoreReply(slice, critIds, reply as AiReply);
  const answers: { domain: string; criterion: string; value: number; note?: string }[] = [];
  for (const r of slice) {
    for (const criterion of critIds) {
      const a = r.external?.[criterion];
      if (a && Number.isFinite(a.value)) answers.push({ domain: r.domain, criterion, ...a });
    }
  }
  return { answers, usage, siteOmitted, preview: JSON.stringify(reply).slice(0, 300) };
}

const reasonOf = (b: BreakdownItem[]) => {
  const top = b.filter((x) => x.mode === "bonus" && !x.skipped && x.value !== null && x.value >= 0.6 && x.points > 0).sort((a, c) => c.points - a.points).slice(0, 3).map((x) => `${x.label}: ${x.note}`);
  const bad = b.filter((x) => x.mode === "penalty" && x.points < 0).map((x) => `⚠ ${x.label}`);
  return [...top, ...bad].join(" · ") || null;
};

/** امتیاز، حذف طبق فیلترها و مرتب‌سازی. */
export function rankAll(cfg: ScoringConfig, raws: RawCandidate[], facts: CandidateFacts[], opts: { keepExcluded?: boolean; tieBreakers?: boolean } = {}): Ranked[] {
  const all = raws.map((raw, i): Ranked => {
    const r = scoreCandidate(cfg, facts[i]);
    const conf = r.confidence ?? 1;
    return {
      raw, facts: { ...facts[i], scoreConfidence: conf }, score: r.score, confidence: conf,
      breakdown: r.breakdown, excluded: r.excluded, excludedReason: r.excludedReason, reason: reasonOf(r.breakdown),
    };
  });
  const kept = opts.keepExcluded ? all : all.filter((x) => !x.excluded && x.score >= cfg.minScore);
  const sorted = sortRanked(kept, opts.tieBreakers === true);
  // امتیازدهی دوباره با keepExcluded همهٔ ردیف‌ها را نگه می‌دارد؛ سقف فقط برای نتایج تازه است
  return opts.keepExcluded ? sorted : sorted.slice(0, cfg.maxResults);
}
