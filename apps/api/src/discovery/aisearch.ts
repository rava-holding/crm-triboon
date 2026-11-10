import { normalizeDomain, faNum } from "@triboon/shared";
import type { AppDeps } from "../context";
import { AiError, DEFAULT_BASE, aiConfig, chatJsonDetailed } from "../ai/llm";
import type { RequestForQuery } from "./queries";
import { safeFetch } from "../lib/safe-fetch";
import { readSetting } from "../routes/settings";
import { isForeignDomain, isMarketplace, type FoundShop } from "./sources";

/** حداکثر نتیجه‌ای که از هر مدل می‌خواهیم و حداکثر نتیجهٔ وب‌سرچ که OpenRouter به مدل می‌دهد. */
const MAX_SHOPS = 15;
const WEB_RESULTS = 8;
const VERIFY_TIMEOUT_MS = 8_000;
const VERIFY_PARALLEL = 5;

const SYSTEM = `You are a sourcing researcher for an Iranian barter team. Use web search to find ONLINE SHOPS or SUPPLIERS in Iran that sell the needed product. Rules: only independent shops or manufacturers with their own website (no marketplaces such as Digikala, Basalam, Torob, Divar), Persian-language Iranian businesses preferred, never invent a domain: every domain must come from a page you actually found. If "brief" is present it holds the answers the requester gave to clarifying questions; honour them. Reply with JSON only: {"shops":[{"name":"shop name","domain":"example.ir","city":"city or null","reason":"one short Persian sentence on why it fits"}]} with at most ${MAX_SHOPS} shops.`;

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

/**
 * یک مدل OpenRouter را با افزونهٔ وب‌سرچ اجرا می‌کند و فروشگاه‌های پیشنهادی را برمی‌گرداند.
 * مدلی که بدون استناد به منبع وب جواب بدهد رد می‌شود (یعنی وب‌سرچ واقعاً اجرا نشده)؛
 * دامنه‌ای که نه در منبع‌های وب بود و نه از سایتش پاسخ آمد حذف می‌شود.
 */
export async function searchWithAiModel(deps: AppDeps, model: string, need: RequestForQuery, queries: string[], requestId: number, log: (m: string) => void, extra: { signal?: AbortSignal; jobId?: number; onCost?: (usd: number) => void } = {}): Promise<FoundShop[]> {
  const user = JSON.stringify({ need: need.title, description: need.description, brief: need.brief?.length ? need.brief : undefined, product: need.product, category: need.category, searchPhrases: queries });
  const { reply, citations, usage } = await chatJsonDetailed(deps, "ai_search", SYSTEM, user, {
    model, requestId, jobId: extra.jobId, signal: extra.signal, timeoutMs: 150_000, jsonMode: false, plugins: [{ id: "web", max_results: WEB_RESULTS }],
  });
  extra.onCost?.(usage.costUsd);
  if (citations.length === 0) throw new AiError(`بدون وب‌سرچ پاسخ داد (منبعی ارائه نشد${usage.costUsd ? `؛ هزینهٔ همین پرسش $${usage.costUsd.toFixed(3)} شد` : ""}). مدل دیگری برای جست‌وجوی فروشگاه انتخاب کنید`);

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
    if (picked.length >= MAX_SHOPS) break;
  }

  const toCheck = picked.filter((p) => !cited.has(p.domain)).map((p) => p.domain);
  const alive = await verifyAll(toCheck, extra.signal);
  const shops = picked.filter((p) => cited.has(p.domain) || alive.has(p.domain));
  const dropped = picked.length - shops.length;
  const evidenceUrl = (domain: string) => citations.find((c) => hostOf(c.url) === domain)?.url ?? citations[0].url;
  log(`هوش مصنوعی «${model}»: ${faNum(shops.length)} دامنه از ${faNum(citations.length)} منبع وب${dropped ? ` (${faNum(dropped)} دامنهٔ تأییدنشده حذف شد)` : ""}${usage.costUsd ? ` · هزینه ${usage.costUsd.toFixed(3)} دلار` : ""}`);
  return shops.map((s) => ({ name: s.name, city: s.city, domain: s.domain, source: `ai:${model}`, evidence: [s.reason, evidenceUrl(s.domain)].filter(Boolean).join(" · ") }));
}

export interface AiModelOption { id: string; name: string; contextLength: number | null; promptPerM: number | null; completionPerM: number | null }
let modelCache: { at: number; list: AiModelOption[] } | null = null;
const MODEL_TTL_MS = 60 * 60_000;

/** فهرست زندهٔ مدل‌های OpenRouter (کش یک‌ساعته)؛ اگر در دسترس نبود لیست خالی و ورود دستی شناسه کافی است. */
export async function listAiModels(deps: AppDeps): Promise<AiModelOption[]> {
  if (modelCache && Date.now() - modelCache.at < MODEL_TTL_MS) return modelCache.list;
  // فهرست مدل‌های OpenRouter عمومی است و کلید لازم ندارد؛ پس برای انتخاب مدل حتی پیش از وارد کردن کلید هم کار می‌کند (از رلهٔ تنظیم‌شده هم عبور می‌کند)
  const cfg = await aiConfig(deps);
  const relay = String(await readSetting(deps.db, "ai.relayUrl") ?? "").trim().replace(/\/+$/, "");
  const baseUrl = cfg?.baseUrl ?? (relay || DEFAULT_BASE);
  try {
    const res = await fetch(`${baseUrl}/models`, { headers: cfg ? { authorization: `Bearer ${cfg.key}` } : {}, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return modelCache?.list ?? [];
    const data = (await res.json()) as { data?: { id?: string; name?: string; context_length?: number; pricing?: { prompt?: string; completion?: string } }[] };
    const perM = (v?: string) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n * 1e6 * 100) / 100 : null; };
    // نسخه‌های «:batch» ناهم‌زمان‌اند و با chat/completions کار نمی‌کنند (OpenRouter: «cannot be used with the chat/completions endpoint»)
    const list = (data.data ?? []).filter((m) => !/:batch$/.test(m.id ?? "")).filter((m): m is { id: string; name?: string; context_length?: number; pricing?: { prompt?: string; completion?: string } } => typeof m.id === "string")
      .map((m) => ({ id: m.id, name: m.name ?? m.id, contextLength: m.context_length ?? null, promptPerM: perM(m.pricing?.prompt), completionPerM: perM(m.pricing?.completion) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    modelCache = { at: Date.now(), list };
    return list;
  } catch { return modelCache?.list ?? []; }
}

/** فقط برای تست‌ها */
export const resetAiModelCache = () => { modelCache = null; };
