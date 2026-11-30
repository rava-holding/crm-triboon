import { normalizeDomain, faNum, WEB_RESULTS_DEFAULT, WEB_RESULTS_MAX, WEB_RESULTS_MIN } from "@triboon/shared";
import type { AppDeps } from "../context";
import { AiError, DEFAULT_BASE, aiConfig, chatJsonDetailed, openRouterConfig } from "../ai/llm";
import type { RequestForQuery } from "./queries";
import { safeFetch } from "../lib/safe-fetch";
import { readSetting } from "../routes/settings";
import { isForeignDomain, isMarketplace, type FoundShop } from "./sources";
import { evidenceForDomain, normalizeCitations } from "./citations";

/** سقف خروجی هر پرسش از روی تعداد نتایج وب: مدل معمولاً چند برابر منبع‌ها دامنه می‌دهد ولی نه بی‌نهایت. */
export const maxShopsFor = (webResults: number) => Math.min(60, Math.max(15, Math.round(webResults * 3)));
/** حداکثر پرسش هم‌زمان به یک مدل (یک پرسش برای هر عبارت) */
const PHRASE_PARALLEL = 4;
/** سرویس‌های سازگار با OpenAI (مثل starimg) با چند وب‌سرچ هم‌زمان کند می‌شوند و بالای ~۶۰ ثانیه اتصال را می‌برند؛ پس کم‌تر هم‌زمان و با مهلت بلندتر */
const PROVIDER_PARALLEL = 2;
const PROVIDER_BUDGET_MS = 200_000;
const PROVIDER_CALL_MS = 110_000;
/** سقف عبارت‌هایی که هر مدل جست‌وجو می‌کند؛ هر عبارت یک پرسش جدا با وب‌سرچ (هزینهٔ دلاری) است. */
export const AI_MAX_PHRASES = 8;
/** بودجهٔ زمانی کل جست‌وجوی یک مدل؛ عبارتی که تا آن موقع جواب نداد رها می‌شود و نتیجهٔ بقیه می‌ماند */
const aiBudgetMs = () => Number(process.env.DISCOVERY_AI_BUDGET_MS ?? 90_000);
const raceAbort = <T,>(signal: AbortSignal, p: Promise<T>) => new Promise<T>((resolve, reject) => {
  if (signal.aborted) return reject(signal.reason);
  const on = () => reject(signal.reason);
  signal.addEventListener("abort", on, { once: true });
  p.then(resolve, reject).finally(() => signal.removeEventListener("abort", on));
});
const VERIFY_TIMEOUT_MS = 8_000;
const VERIFY_PARALLEL = 5;

const systemFor = (maxShops: number, withUrl = false, withKnown = false) => `You are a sourcing researcher for an Iranian barter team. Use web search to find ONLINE SHOPS or SUPPLIERS in Iran that sell the needed product. Rules: only independent shops or manufacturers with their own website (no marketplaces such as Digikala, Basalam, Torob, Divar), Persian-language Iranian businesses preferred, never invent a domain: every domain must come from a page you actually found. If "brief" is present it holds the answers the requester gave to clarifying questions; honour them. Reply with JSON only: {"shops":[{"name":"shop name","domain":"example.ir","city":"city or null","reason":"one short Persian sentence on why it fits"${withUrl ? ',"url":"full https URL of the page where you found it"' : ""}}]} with at most ${maxShops} shops.${withKnown ? ' "alreadyKnownDomains" lists shops we already have: never return any of them; find different shops.' : ""}`;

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
  for (let i = 0; i < domains.length; i += VERIFY_PARALLEL) {
    const batch = domains.slice(i, i + VERIFY_PARALLEL);
    (await Promise.all(batch.map((d) => reachable(d, signal)))).forEach((good, j) => { if (good) ok.add(batch[j]); });
  }
  return ok;
}

type Hit = { name: string; city: string | null; domain: string; source: string; evidence: string; queries?: string[] };

/**
 * یک مدل OpenRouter را با افزونهٔ وب‌سرچ اجرا می‌کند و فروشگاه‌های پیشنهادی را برمی‌گرداند.
 * برای هر عبارت جست‌وجو یک پرسش جدا (حداکثر ۴ هم‌زمان) می‌فرستد تا هر عبارت سهم کامل نتایج وب را داشته باشد،
 * و نتیجه‌ها بر اساس دامنه ادغام می‌شوند. اگر فقط بعضی پرسش‌ها شکست بخورند بقیه می‌مانند؛ اگر همه شکست بخورند خطای اول می‌آید.
 * مدلی که بدون استناد به منبع وب جواب بدهد رد می‌شود (یعنی وب‌سرچ واقعاً اجرا نشده)؛
 * دامنه‌ای که نه در منبع‌های وب بود و نه از سایتش پاسخ آمد حذف می‌شود.
 */
export async function searchWithAiModel(deps: AppDeps, model: string, need: RequestForQuery, queries: string[], requestId: number, log: (m: string) => void, extra: { signal?: AbortSignal; jobId?: number; onCost?: (usd: number) => void; webResults?: number; /** سقف نتایج نهایی کشف؛ اندازهٔ هر جست‌وجو را کوچک می‌کند */ resultTarget?: number; /** دامنه‌هایی که برای این نیاز قبلاً دیده شده‌اند؛ از مدل خواسته می‌شود برنگرداند */ knownDomains?: string[]; /** هر عبارت که تمام شد، فروشگاه‌هایش همان لحظه برای نمایش زنده می‌آید */ onShops?: (shops: Hit[]) => void } = {}): Promise<FoundShop[]> {
  const webResults = Math.min(WEB_RESULTS_MAX, Math.max(WEB_RESULTS_MIN, Math.round(extra.webResults ?? WEB_RESULTS_DEFAULT)));
  const phrases = queries.length ? queries.slice(0, AI_MAX_PHRASES).map((q) => [q]) : [[]];
  const merged = new Map<string, Hit>();
  let firstError: unknown = null, failed = 0;
  const next = { i: 0 };
  const viaProvider = !!(await aiConfig(deps))?.provider;
  const budget = new AbortController();
  const timer = setTimeout(() => budget.abort(new AiError("مهلت جست‌وجوی این عبارت تمام شد")), viaProvider ? Math.max(aiBudgetMs(), PROVIDER_BUDGET_MS) : aiBudgetMs());
  const sig = extra.signal ? AbortSignal.any([extra.signal, budget.signal]) : budget.signal;
  const worker = async () => {
    while (next.i < phrases.length) {
      const mine = phrases[next.i++];
      try {
        const out = await raceAbort(sig, searchOnce(deps, model, need, mine, requestId, log, { ...extra, signal: sig, webResults, viaProvider, resultTarget: extra.resultTarget, knownDomains: extra.knownDomains }));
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
        if (extra.signal?.aborted) throw e;
        failed++; firstError ??= e;
        if (phrases.length > 1) log(`هوش مصنوعی «${model}»${mine[0] ? ` برای «${mine[0]}»` : ""}: ${e instanceof Error ? e.message : "خطا"}`);
      }
    }
  };
  try { await Promise.all(Array.from({ length: Math.min(viaProvider ? PROVIDER_PARALLEL : PHRASE_PARALLEL, phrases.length) }, worker)); } finally { clearTimeout(timer); }
  if (budget.signal.aborted && merged.size) log(`هوش مصنوعی «${model}»: مهلت زمانی تمام شد؛ نتیجهٔ عبارت‌های تمام‌شده (${faNum(merged.size)} دامنه) نگه داشته شد`);
  if (failed === phrases.length) throw firstError instanceof Error ? firstError : new AiError("جست‌وجو ناموفق بود");
  if (phrases.length > 1) log(`هوش مصنوعی «${model}»: جمعاً ${faNum(merged.size)} دامنهٔ یکتا از ${faNum(phrases.length - failed)} جست‌وجوی جدا (${faNum(webResults)} نتیجهٔ وب برای هر کدام)`);
  return [...merged.values()];
}

async function searchOnce(deps: AppDeps, model: string, need: RequestForQuery, queries: string[], requestId: number, log: (m: string) => void, extra: { signal?: AbortSignal; jobId?: number; onCost?: (usd: number) => void; webResults: number; viaProvider?: boolean; resultTarget?: number; knownDomains?: string[] }): Promise<Hit[]> {
  // با هدف N نتیجه، هر پرسش بیش از ~۱٫۵N فروشگاه نمی‌خواهد (۶۰ فروشگاه برای ۲۰ نتیجه هزینهٔ بی‌دلیل است)
  const maxShops = extra.resultTarget ? Math.min(maxShopsFor(extra.webResults), Math.max(8, Math.ceil(extra.resultTarget * 1.5))) : maxShopsFor(extra.webResults);
  const known = [...new Set((extra.knownDomains ?? []).filter(Boolean))].slice(0, 200);
  const user = JSON.stringify({ need: need.title, description: need.description, brief: need.brief?.length ? need.brief : undefined, product: need.product, category: need.category, searchPhrases: queries, alreadyKnownDomains: known.length ? known : undefined });
  const { reply, citations: rawCitations, usage } = await chatJsonDetailed(deps, "ai_search", systemFor(maxShops, !!extra.viaProvider, known.length > 0), user, {
    model, requestId, jobId: extra.jobId, signal: extra.signal, timeoutMs: extra.viaProvider ? PROVIDER_CALL_MS : 75_000, jsonMode: false, plugins: [{ id: "web", max_results: extra.webResults }],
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
    const o = it as { name?: unknown; domain?: unknown; city?: unknown; reason?: unknown };
    const domain = typeof o.domain === "string" ? normalizeDomain(o.domain) : null;
    if (!domain || seen.has(domain) || isMarketplace(domain) || isForeignDomain(domain)) continue;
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
  return shops.map((s) => ({ name: s.name, city: s.city, domain: s.domain, source: `ai:${model}`, evidence: evidenceForDomain(citations, s.domain, s.reason) }));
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
