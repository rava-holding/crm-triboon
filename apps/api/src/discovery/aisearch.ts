import { normalizeDomain, faNum, WEB_RESULTS_DEFAULT, WEB_RESULTS_MAX, WEB_RESULTS_MIN } from "@triboon/shared";
import type { AppDeps } from "../context";
import { AiError, DEFAULT_BASE, aiConfig, chatJsonDetailed, openRouterConfig } from "../ai/llm";
import { pickAiSearchQueries } from "./query-phrases";
import { requestForQueryFromNeed } from "./queries";
import { packNeedForAi, type NeedContext } from "../scoring/need";
import { safeFetch } from "../lib/safe-fetch";
import { readSetting } from "../routes/settings";
import { isForeignDomain, isMarketplace, type FoundShop } from "./sources";
import { evidenceForDomain, normalizeCitations } from "./citations";
import { enhancedAiSearchSystem, legacyAiSearchSystem } from "./ai-search-prompts";
import { inferNeedSearchProfile, strategyHintForPrompt } from "./need-strategy";

/** سقف خروجی هر پرسش از روی تعداد نتایج وب: مدل معمولاً چند برابر منبع‌ها دامنه می‌دهد ولی نه بی‌نهایت. */
export const maxShopsFor = (webResults: number) => Math.min(60, Math.max(15, Math.round(webResults * 3)));
/** حداکثر پرسش هم‌زمان به یک مدل (یک پرسش برای هر عبارت) */
const PHRASE_PARALLEL = 4;
/** سرویس‌های سازگار با OpenAI (مثل starimg) با چند وب‌سرچ هم‌زمان کند می‌شوند و بالای ~۶۰ ثانیه اتصال را می‌برند؛ پس کم‌تر هم‌زمان و با مهلت بلندتر */
const PROVIDER_PARALLEL = 2;

const PROVIDER_CALL_MS = () => Number(process.env.DISCOVERY_PROVIDER_AI_CALL_MS ?? 75_000);
/** سقف عبارت‌هایی که هر مدل جست‌وجو می‌کند؛ هر عبارت یک پرسش جدا با وب‌سرچ (هزینهٔ دلاری) است. */
export const AI_MAX_PHRASES = 8;
// A batch can require multiple waves. Only explicit operator limits apply to the entire batch.
function batchDeadline(provider: boolean) {
  const limits = [process.env.DISCOVERY_SOURCE_MS,
    (provider && process.env.DISCOVERY_PROVIDER_AI_BUDGET_MS) || process.env.DISCOVERY_AI_BUDGET_MS]
    .map(Number).filter(n => Number.isSafeInteger(n) && n > 0 && n <= 2147483647);
  return limits.length ? Math.min(...limits) : null;
}
const raceAbort = <T,>(signal: AbortSignal, p: Promise<T>) => new Promise<T>((resolve, reject) => {
  if (signal.aborted) return reject(signal.reason);
  const on = () => reject(signal.reason);
  signal.addEventListener("abort", on, { once: true });
  p.then(resolve, reject).finally(() => signal.removeEventListener("abort", on));
});
const VERIFY_TIMEOUT_MS = 8_000;
const VERIFY_PARALLEL = 5;

const hostOf = (url: string) => { try { return normalizeDomain(new URL(url).hostname) ?? null; } catch { return null; } };

/**
 * سایتی که هیچ پاسخی نمی‌دهد (دامنهٔ ساختگی) حذف شود؛ هر پاسخ HTTP یعنی دامنه وجود دارد.
 * دامنه را مدل می‌دهد و ممکن است از صفحهٔ وب تزریق شده باشد، پس مثل بقیهٔ خواندن‌های بیرونی
 * با محافظ SSRF (آدرس داخلی/خصوصی رد) و بررسی دوبارهٔ هر ریدایرکت انجام می‌شود.
 */
async function reachable(domain: string, signal?: AbortSignal): Promise<boolean> {
  try { await safeFetch(`https://${domain}`, { timeoutMs: VERIFY_TIMEOUT_MS, maxBytes: 4096, signal }); return true; } catch { return false; }
}

async function verifyAll(domains: string[], signal?: AbortSignal): Promise<Set<string>> {
  const ok = new Set<string>();
  for (let i = 0; i < domains.length && !signal?.aborted; i += VERIFY_PARALLEL) {
    const batch = domains.slice(i, i + VERIFY_PARALLEL);
    (await Promise.all(batch.map((d) => reachable(d, signal)))).forEach((good, j) => { if (good) ok.add(batch[j]); });
  }
  return ok;
}

type Hit = { pageUrl?: string; name: string; city: string | null; domain: string; source: string; evidence: string; queries?: string[] };

interface SearchOptions {
  signal?: AbortSignal;
  jobId?: number;
  onCost?: (usd: number) => void;
  webResults?: number;
  /** سقف نتایج نهایی کشف؛ اندازهٔ هر جست‌وجو را کوچک می‌کند */
  resultTarget?: number;
  knownDomains?: string[];
  onPhrase?: (phrase: string) => void;
  onShops?: (shops: Hit[]) => void;
}

interface PhraseOptions extends SearchOptions {
  webResults: number;
  viaProvider: boolean;
  excluded: ReadonlySet<string>;
  promptDomains: string[];
}

/**
 * یک مدل OpenRouter را با افزونهٔ وب‌سرچ اجرا می‌کند و فروشگاه‌های پیشنهادی را برمی‌گرداند.
 * برای هر عبارت جست‌وجو یک پرسش جدا (حداکثر ۴ هم‌زمان) می‌فرستد تا هر عبارت سهم کامل نتایج وب را داشته باشد،
 * و نتیجه‌ها بر اساس دامنه ادغام می‌شوند. اگر فقط بعضی پرسش‌ها شکست بخورند بقیه می‌مانند؛ اگر همه شکست بخورند خطای اول می‌آید.
 * مدلی که بدون استناد به منبع وب جواب بدهد رد می‌شود (یعنی وب‌سرچ واقعاً اجرا نشده)؛
 * دامنه‌ای که نه در منبع‌های وب بود و نه از سایتش پاسخ آمد حذف می‌شود.
 */
export async function searchWithAiModel(deps: AppDeps, model: string, need: NeedContext, queries: string[], requestId: number, log: (m: string) => void, extra: SearchOptions = {}): Promise<FoundShop[]> {
  const webResults = Math.min(WEB_RESULTS_MAX, Math.max(WEB_RESULTS_MIN, Math.round(extra.webResults ?? WEB_RESULTS_DEFAULT)));
  extra.signal?.throwIfAborted();
  const unique = pickAiSearchQueries(queries, AI_MAX_PHRASES);
  const phrases = unique.length ? unique.map((q) => [q]) : [[]];
  const excluded = new Set((extra.knownDomains ?? []).map(normalizeDomain).filter((d): d is string => !!d));
  const promptDomains = [...excluded].slice(0, 200);
  const merged = new Map<string, Hit>();
  let firstError: unknown = null, failed = 0;
  const next = { i: 0 };
  const viaProvider = !!(await aiConfig(deps))?.provider;
  const budget = new AbortController();
  const limit = batchDeadline(viaProvider);
  const timer = limit == null ? undefined : setTimeout(() => budget.abort(new AiError("مهلت منبع تمام شد")), limit);
  const sig = extra.signal ? AbortSignal.any([extra.signal, budget.signal]) : budget.signal;
  const worker = async () => {
    while (!sig.aborted && next.i < phrases.length) {
      const mine = phrases[next.i++];
      const phrase = new AbortController();
      const phraseSignal = AbortSignal.any([sig, phrase.signal]);
      // Also bound stalled response bodies and verification, without aborting later phrases.
      const watchdog = setTimeout(() => phrase.abort(new AiError("مهلت جست‌وجوی عبارت تمام شد")),
        (viaProvider ? PROVIDER_CALL_MS() : 75_000) * 2 + 60_000);
      try {
        const out = await raceAbort(phraseSignal, searchOnce(deps, model, need, mine, requestId, log, { ...extra, signal: phraseSignal, webResults, viaProvider, excluded, promptDomains }));
        try { extra.onShops?.(out); } catch { /* نمایش زنده نباید جست‌وجو را بشکند */ }
        for (const h of out) {
          const tagged = mine[0] ? `«${mine[0]}»: ${h.evidence}` : h.evidence;
          const had = merged.get(h.domain);
          // فروشگاهی که با چند عبارت پیدا شد، شاهد هر عبارت را نگه می‌دارد تا مدل امتیازدهی بداند چه چیزهایی دارد
          if (!had) merged.set(h.domain, { ...h, evidence: tagged, queries: mine[0] ? [mine[0]] : undefined });
          else {
            if (!had.evidence.includes(tagged)) had.evidence = `${had.evidence} | ${tagged}`.slice(0, 700);
            if (mine[0] && !had.queries?.includes(mine[0])) had.queries = [...(had.queries ?? []), mine[0]];
          }
        }
      } catch (e) {
        if (extra.signal?.aborted) {
          if (!merged.size) throw e;
          break;
        }
        failed++; firstError ??= e;
        if (phrases.length > 1) log(`هوش مصنوعی «${model}»${mine[0] ? ` برای «${mine[0]}»` : ""}: ${e instanceof Error ? e.message : "خطا"}`);
      } finally { clearTimeout(watchdog); }
    }
  };
  try { await Promise.all(Array.from({ length: Math.min(viaProvider ? PROVIDER_PARALLEL : PHRASE_PARALLEL, phrases.length) }, worker)); } finally { clearTimeout(timer); }
  if (extra.signal?.aborted && !merged.size) extra.signal.throwIfAborted();
  if ((budget.signal.aborted || extra.signal?.aborted) && merged.size) log(`هوش مصنوعی «${model}»: مهلت زمانی تمام شد؛ نتیجهٔ عبارت‌های تمام‌شده (${faNum(merged.size)} دامنه) نگه داشته شد`);
  if (budget.signal.aborted && !merged.size) throw budget.signal.reason;
  if (failed === next.i) throw firstError instanceof Error ? firstError : new AiError("جست‌وجو ناموفق بود");
  if (phrases.length > 1) log(`هوش مصنوعی «${model}»: جمعاً ${faNum(merged.size)} دامنهٔ یکتا از ${faNum(next.i - failed)} جست‌وجوی جدا (${faNum(webResults)} نتیجهٔ وب برای هر کدام)`);
  return [...merged.values()];
}

async function searchOnce(deps: AppDeps, model: string, need: NeedContext, queries: string[], requestId: number, log: (m: string) => void, extra: PhraseOptions): Promise<Hit[]> {
  // با هدف N نتیجه، هر پرسش بیش از ~۱٫۵N فروشگاه نمی‌خواهد (۶۰ فروشگاه برای ۲۰ نتیجه هزینهٔ بی‌دلیل است)
  const maxShops = extra.resultTarget ? Math.min(maxShopsFor(extra.webResults), Math.max(8, Math.ceil(extra.resultTarget * 1.5))) : maxShopsFor(extra.webResults);
  const known = extra.promptDomains;
  const enhanced = (await readSetting(deps.db, "discovery.enhancedAiSearchPrompt")) === true;
  const r = requestForQueryFromNeed(need, queries);
  const profile = inferNeedSearchProfile(r, need.purposeKey);
  const system = enhanced
    ? enhancedAiSearchSystem(maxShops, profile, !!extra.viaProvider, known.length > 0)
    : legacyAiSearchSystem(maxShops, !!extra.viaProvider, known.length > 0);
  const user = JSON.stringify({
    ...packNeedForAi(need),
    searchPhrases: queries,
    alreadyKnownDomains: known.length ? known : undefined,
    ...(enhanced ? { searchProfile: profile, strategyHint: strategyHintForPrompt(profile) } : {}),
  });
  extra.signal?.throwIfAborted();
  if (queries[0]) extra.onPhrase?.(queries[0]);
  const { reply, citations: rawCitations, usage } = await chatJsonDetailed(deps, "ai_search", system, user, {
    model, requestId, jobId: extra.jobId, signal: extra.signal, timeoutMs: extra.viaProvider ? PROVIDER_CALL_MS() : 75_000, jsonMode: false, plugins: [{ id: "web", max_results: extra.webResults }],
  });
  const citations = normalizeCitations(rawCitations);
  extra.onCost?.(usage.costUsd);
  // سرویس‌های سازگار با OpenAI معمولاً annotations نمی‌دهند و مدل ممکن است لینک نیاورد؛ ولی حجم زیاد توکن ورودی یعنی نتایج وب واقعاً خوانده شده (دامنه‌ها بعداً با دسترسی‌پذیری بررسی می‌شوند)
  const searchRan = !!extra.viaProvider && usage.promptTokens >= 4000;
  if (citations.length === 0 && !searchRan) throw new AiError(`بدون وب‌سرچ پاسخ داد (منبعی ارائه نشد${usage.costUsd ? `؛ هزینهٔ همین پرسش $${usage.costUsd.toFixed(3)} شد` : ""}). مدل دیگری برای جست‌وجوی فروشگاه انتخاب کنید`);

  const raw = (reply as { shops?: unknown })?.shops;
  const items = Array.isArray(raw) ? raw : [];
  const cited = new Set(citations.map((c) => hostOf(c.url)).filter((h): h is string => !!h));
  const seen = new Set<string>();
  const picked: { name: string; domain: string; city: string | null; reason: string }[] = [];
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const o = it as { name?: unknown; domain?: unknown; city?: unknown; reason?: unknown };
    const domain = typeof o.domain === "string" ? normalizeDomain(o.domain) : null;
    if (!domain || extra.excluded.has(domain) || seen.has(domain) || isMarketplace(domain) || isForeignDomain(domain)) continue;
    seen.add(domain);
    picked.push({
      name: typeof o.name === "string" && o.name.trim() ? o.name.trim().slice(0, 120) : domain, domain,
      city: typeof o.city === "string" && o.city.trim() && o.city !== "null" ? o.city.trim().slice(0, 60) : null,
      reason: typeof o.reason === "string" ? o.reason.trim().slice(0, 300) : "",
    });
    if (picked.length >= maxShops) break;
  }

  const toCheck = picked.filter((p) => !cited.has(p.domain)).map((p) => p.domain);
  const alive = await verifyAll(toCheck, extra.signal);
  const shops = picked.filter((p) => cited.has(p.domain) || alive.has(p.domain));
  const dropped = picked.length - shops.length;
  log(`هوش مصنوعی «${model}»${queries[0] ? ` · «${queries[0]}»` : ""}: ${faNum(shops.length)} دامنه از ${faNum(citations.length)} منبع وب${dropped ? ` (${faNum(dropped)} دامنهٔ تأییدنشده حذف شد)` : ""}${usage.costUsd ? ` · هزینه ${usage.costUsd.toFixed(3)} دلار` : ""}`);
  return shops.map((s) => ({ name: s.name, city: s.city, domain: s.domain, source: `ai:${model}`, pageUrl: citations.find(c => hostOf(c.url) === s.domain)?.url, evidence: evidenceForDomain(citations, s.domain, s.reason) }));
}

export interface AiModelOption { id: string; name: string; contextLength: number | null; promptPerM: number | null; completionPerM: number | null; created: number | null }
let modelCache: { at: number; list: AiModelOption[] } | null = null;
const MODEL_TTL_MS = 60 * 60_000;

/** فهرست زندهٔ مدل‌های OpenRouter (کش یک‌ساعته)؛ اگر در دسترس نبود لیست خالی و ورود دستی شناسه کافی است. */
export async function listAiModels(deps: AppDeps): Promise<AiModelOption[]> {
  if (modelCache && Date.now() - modelCache.at < MODEL_TTL_MS) return modelCache.list;
  // فهرست مدل‌های OpenRouter عمومی است و کلید لازم ندارد؛ پس برای انتخاب مدل حتی پیش از وارد کردن کلید هم کار می‌کند (از رلهٔ تنظیم‌شده هم عبور می‌کند)
  const cfg = await openRouterConfig(deps);
  const relay = String(await readSetting(deps.db, "ai.relayUrl") ?? "").trim().replace(/\/+$/, "");
  const baseUrl = cfg?.baseUrl ?? (relay || DEFAULT_BASE);
  try {
    const res = await fetch(`${baseUrl}/models`, { headers: cfg ? { authorization: `Bearer ${cfg.key}` } : {}, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return modelCache?.list ?? [];
    const data = (await res.json()) as { data?: { id?: string; name?: string; created?: number; context_length?: number; pricing?: { prompt?: string; completion?: string } }[] };
    const perM = (v?: string) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n * 1e6 * 100) / 100 : null; };
    // نسخه‌های «:batch» ناهم‌زمان‌اند و با chat/completions کار نمی‌کنند (OpenRouter: «cannot be used with the chat/completions endpoint»)
    const list = (data.data ?? []).filter((m) => !/:batch$/.test(m.id ?? "")).filter((m): m is { id: string; name?: string; created?: number; context_length?: number; pricing?: { prompt?: string; completion?: string } } => typeof m.id === "string")
      .map((m) => ({ id: m.id, name: m.name ?? m.id, contextLength: m.context_length ?? null, created: typeof m.created === "number" ? m.created : null, promptPerM: perM(m.pricing?.prompt), completionPerM: perM(m.pricing?.completion) }))
      .sort((a, b) => (b.created ?? 0) - (a.created ?? 0) || a.name.localeCompare(b.name));
    modelCache = { at: Date.now(), list };
    return list;
  } catch { return modelCache?.list ?? []; }
}

/** فقط برای تست‌ها */
export const resetAiModelCache = () => { modelCache = null; };
