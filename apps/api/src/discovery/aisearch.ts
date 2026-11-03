import { normalizeDomain, faNum } from "@triboon/shared";
import type { AppDeps } from "../context";
import { AiError, aiConfig, chatJsonDetailed } from "../ai/llm";
import type { RequestForQuery } from "./queries";
import { assertPublicUrl } from "../integrations/reach";
import { isForeignDomain, isMarketplace, type FoundShop } from "./sources";

/** حداکثر نتیجه‌ای که از هر مدل می‌خواهیم و حداکثر نتیجهٔ وب‌سرچ که OpenRouter به مدل می‌دهد. */
const MAX_SHOPS = 15;
const WEB_RESULTS = 8;
const VERIFY_TIMEOUT_MS = 8_000;
const VERIFY_PARALLEL = 5;

const SYSTEM = `You are a sourcing researcher for an Iranian barter team. Use web search to find ONLINE SHOPS or SUPPLIERS in Iran that sell the needed product. Rules: only independent shops or manufacturers with their own website (no marketplaces such as Digikala, Basalam, Torob, Divar), Persian-language Iranian businesses preferred, never invent a domain: every domain must come from a page you actually found. Reply with JSON only: {"shops":[{"name":"shop name","domain":"example.ir","city":"city or null","reason":"one short Persian sentence on why it fits"}]} with at most ${MAX_SHOPS} shops.`;

const hostOf = (url: string) => { try { return normalizeDomain(new URL(url).hostname) ?? null; } catch { return null; } };

/**
 * سایتی که هیچ پاسخی نمی‌دهد (دامنهٔ ساختگی) حذف شود؛ هر پاسخ HTTP یعنی دامنه وجود دارد.
 * دامنه را مدل می‌دهد و ممکن است از صفحهٔ وب تزریق شده باشد، پس مثل بقیهٔ خواندن‌های بیرونی
 * با محافظ SSRF (آدرس داخلی/خصوصی رد) و بررسی دوبارهٔ هر ریدایرکت انجام می‌شود.
 */
async function reachable(domain: string): Promise<boolean> {
  try {
    let cur = await assertPublicUrl(`https://${domain}`);
    for (let hop = 0; hop < 4; hop++) {
      const res = await fetch(cur, { method: "GET", redirect: "manual", headers: { "user-agent": "Mozilla/5.0 (compatible; TriboonBarter/1.0)" }, signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS) });
      void res.body?.cancel();
      const loc = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && loc) { cur = await assertPublicUrl(new URL(loc, cur).toString()); continue; }
      return true;
    }
    return true;
  } catch { return false; }
}

async function verifyAll(domains: string[]): Promise<Set<string>> {
  const ok = new Set<string>();
  for (let i = 0; i < domains.length; i += VERIFY_PARALLEL) {
    const batch = domains.slice(i, i + VERIFY_PARALLEL);
    (await Promise.all(batch.map(reachable))).forEach((good, j) => { if (good) ok.add(batch[j]); });
  }
  return ok;
}

/**
 * یک مدل OpenRouter را با افزونهٔ وب‌سرچ اجرا می‌کند و فروشگاه‌های پیشنهادی را برمی‌گرداند.
 * مدلی که بدون استناد به منبع وب جواب بدهد رد می‌شود (یعنی وب‌سرچ واقعاً اجرا نشده)؛
 * دامنه‌ای که نه در منبع‌های وب بود و نه از سایتش پاسخ آمد حذف می‌شود.
 */
export async function searchWithAiModel(deps: AppDeps, model: string, need: RequestForQuery, queries: string[], requestId: number, log: (m: string) => void): Promise<FoundShop[]> {
  const user = JSON.stringify({ need: need.title, description: need.description, product: need.product, category: need.category, searchPhrases: queries });
  const { reply, citations, usage } = await chatJsonDetailed(deps, "ai_search", SYSTEM, user, {
    model, requestId, timeoutMs: 150_000, jsonMode: false, plugins: [{ id: "web", max_results: WEB_RESULTS }],
  });
  if (citations.length === 0) throw new AiError("بدون وب‌سرچ پاسخ داد (منبعی ارائه نشد)");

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
  const alive = await verifyAll(toCheck);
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
  const cfg = await aiConfig(deps);
  if (!cfg) return [];
  try {
    const res = await fetch(`${cfg.baseUrl}/models`, { headers: { authorization: `Bearer ${cfg.key}` }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return modelCache?.list ?? [];
    const data = (await res.json()) as { data?: { id?: string; name?: string; context_length?: number; pricing?: { prompt?: string; completion?: string } }[] };
    const perM = (v?: string) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n * 1e6 * 100) / 100 : null; };
    const list = (data.data ?? []).filter((m): m is { id: string; name?: string; context_length?: number; pricing?: { prompt?: string; completion?: string } } => typeof m.id === "string")
      .map((m) => ({ id: m.id, name: m.name ?? m.id, contextLength: m.context_length ?? null, promptPerM: perM(m.pricing?.prompt), completionPerM: perM(m.pricing?.completion) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    modelCache = { at: Date.now(), list };
    return list;
  } catch { return modelCache?.list ?? []; }
}

/** فقط برای تست‌ها */
export const resetAiModelCache = () => { modelCache = null; };
