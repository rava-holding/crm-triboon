import { normalizeDomain, faNum } from "@triboon/shared";
import type { AppDeps } from "../context";
import { readSecret, readSetting } from "../routes/settings";
import type { FoundShop } from "./sources";
import { assertSearchBudget, recordSearch } from "./search-usage";
import { withSearchExcludes } from "./known";

const SOCIAL = /(^|\.)(instagram|facebook|twitter|x|linkedin|youtube|aparat|telegram|t|wikipedia|pinterest|tiktok|google|bing)\.(com|org|ir|me|net)$/i;

export interface WebHit { link: string; title: string }

/** نتایج جست‌وجو → فروشگاه‌های کاندید (دامنهٔ یکتا، بدون شبکه‌های اجتماعی؛ بازارچه‌ها در runner حذف می‌شوند). */
export function hitsToShops(hits: WebHit[], source: string, query?: string): FoundShop[] {
  const out = new Map<string, FoundShop>();
  for (const h of hits) {
    const domain = normalizeDomain(h.link);
    if (!domain || SOCIAL.test(domain) || out.has(domain)) continue;
    out.set(domain, { name: h.title.replace(/\s+[-|–].*$/, "").trim().slice(0, 120) || domain, city: null, domain, source, evidence: h.title.slice(0, 200), ...(query ? { queries: [query] } : {}) });
  }
  return [...out.values()];
}

/**
 * جست‌وجوی وب با API رسمی (Google Programmable Search یا SerpAPI)؛ اسکرپ مستقیم گوگل نداریم.
 * برای نیاز «میکروفون»، عبارت «خرید میکروفون» را می‌پرسد تا فروشگاه‌ها بالا بیایند.
 */
/** جست‌وجوی خام (بدون پیشوند «خرید») با API رسمی؛ خروجی لینک و عنوان. */
export interface SearchMeta {
  purpose?: "seo" | "seo_insights" | "discovery" | "test";
  requestId?: number | null;
  jobId?: number | null;
  /** دامنه‌های قبلاً دیده‌شده — در پرس‌وجو حذف می‌شوند */
  excludeDomains?: string[];
  /** صفحهٔ نتایج (۱ = اول؛ Serper/Google CSE) */
  page?: number;
}

/** پارامترهای مؤثر جست‌وجو (زبان/منطقه/تعداد) برای کلید کش تحلیل سئو؛ باید با بدنهٔ `rawWebSearch` هم‌خوان باشد. */
export function webSearchSeoCacheScope(provider: string): string {
  if (provider === "google_cse") return "gl=ir|lr=lang_fa|num=10";
  if (provider === "serper") return "hl=fa|gl=ir|num=10";
  if (provider === "serpapi") return "hl=fa|gl=ir|num=20";
  return "default";
}

export function webSearchSeoCacheProvider(provider: string): string {
  return `${provider}|${webSearchSeoCacheScope(provider)}`;
}

/** جست‌وجوی خام با ثبت مصرف و سقف اعتبار؛ هر فراخوانی (موفق یا ناموفق) یک ردیف در search_usage می‌گیرد. */
export async function rawWebSearch(deps: AppDeps, q: string, signal?: AbortSignal, meta: SearchMeta = {}): Promise<{ provider: string; hits: WebHit[] }> {
  const provider = String(await readSetting(deps.db, "discovery.webSearchProvider"));
  if (provider === "none") return { provider, hits: [] };
  await assertSearchBudget(deps);
  try {
    const r = await providerSearch(deps, provider, q, signal, meta.page ?? 1);
    await recordSearch(deps.db, { provider, purpose: meta.purpose ?? "discovery", query: q, ok: true, requestId: meta.requestId, jobId: meta.jobId });
    return r;
  } catch (e) {
    await recordSearch(deps.db, { provider, purpose: meta.purpose ?? "discovery", query: q, ok: false, requestId: meta.requestId, jobId: meta.jobId });
    throw e;
  }
}

async function providerSearch(
  deps: AppDeps,
  provider: string,
  q: string,
  signal?: AbortSignal,
  page = 1,
): Promise<{ provider: string; hits: WebHit[] }> {
  const key = await readSecret(deps, "discovery.webSearchKey");
  if (!key) throw new Error("کلید جست‌وجوی گوگل در تنظیمات وارد نشده است");
  const safePage = Math.min(10, Math.max(1, Math.floor(page)));
  let hits: WebHit[] = [];
  // رلهٔ Cloudflare برای میزبان‌هایی که IP سرور را مسدود می‌کنند (Serper، SerpAPI): /serper/… و /serpapi/…
  const relay = String(await readSetting(deps.db, "discovery.searchRelayUrl") ?? "").trim().replace(/\/+$/, "");
  const viaRelay = (service: "serper" | "serpapi", direct: string) => (relay ? `${relay}/${service}${direct.slice(direct.indexOf("/", 8))}` : direct);
  if (provider === "google_cse") {
    const cx = String(await readSetting(deps.db, "discovery.googleCx")).trim();
    if (!cx) throw new Error("شناسهٔ موتور جست‌وجو (cx) وارد نشده است");
    const url = new URL("https://www.googleapis.com/customsearch/v1");
    const start = safePage > 1 ? String((safePage - 1) * 10 + 1) : undefined;
    const params: Record<string, string> = { key, cx, q, num: "10", gl: "ir", lr: "lang_fa" };
    if (start) params.start = start;
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
    const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000) });
    const data = (await res.json().catch(() => null)) as { items?: { link: string; title: string }[]; error?: { message?: string } } | null;
    if (!res.ok) throw new Error(`گوگل ${res.status}${data?.error?.message ? `: ${data.error.message}` : ""}`);
    hits = data?.items ?? [];
  } else if (provider === "serper") {
    const body: Record<string, unknown> = { q, gl: "ir", hl: "fa", num: 10 };
    if (safePage > 1) body.page = safePage;
    const res = await fetch(viaRelay("serper", "https://google.serper.dev/search"), {
      method: "POST", headers: { "X-API-KEY": key, "content-type": "application/json" }, body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000),
    });
    const data = (await res.json().catch(() => null)) as { organic?: { link: string; title: string }[]; message?: string } | null;
    if (!res.ok) throw new Error(`Serper ${res.status}${data?.message ? `: ${data.message}` : ""}`);
    hits = data?.organic ?? [];
  } else {
    const url = new URL(viaRelay("serpapi", "https://serpapi.com/search.json"));
    const entries: Record<string, string> = { engine: "google", q, api_key: key, hl: "fa", gl: "ir", num: "20" };
    if (safePage > 1) entries.start = String((safePage - 1) * 10);
    Object.entries(entries).forEach(([k, v]) => url.searchParams.set(k, v));
    const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000) });
    const data = (await res.json().catch(() => null)) as { organic_results?: { link: string; title: string }[]; error?: string } | null;
    if (!res.ok) throw new Error(`SerpAPI ${res.status}${data?.error ? `: ${data.error}` : ""}`);
    hits = data?.organic_results ?? [];
  }
  return { provider, hits };
}

export async function searchWeb(deps: AppDeps, query: string, log: (m: string) => void, signal?: AbortSignal, meta?: SearchMeta & { /** متن واقعی جست‌وجو؛ اگر نباشد «خرید …» */ searchText?: string }): Promise<FoundShop[]> {
  const q = withSearchExcludes(meta?.searchText ?? `خرید ${query}`, meta?.excludeDomains ?? []);
  const { provider, hits } = await rawWebSearch(deps, q, signal, { purpose: "discovery", ...meta });
  if (provider === "none") return [];
  const shops = hitsToShops(hits, provider === "google_cse" ? "google" : provider === "serper" ? "google" : "serpapi", query);
  const pageNote = meta?.page && meta.page > 1 ? ` (صفحه ${faNum(meta.page)})` : "";
  log(`گوگل${pageNote}: ${faNum(shops.length)} دامنه از ${faNum(hits.length)} نتیجه`);
  return shops;
}

/** آیا Provider فعلی از صفحه‌بندی کنترل‌شده پشتیبانی می‌کند (مسیر discovery). */
export async function discoveryWebSearchSupportsPagination(deps: AppDeps): Promise<boolean> {
  const provider = String(await readSetting(deps.db, "discovery.webSearchProvider"));
  return provider === "serper" || provider === "google_cse" || provider === "serpapi";
}

export function isSearchCreditExhaustedError(e: unknown): boolean {
  return e instanceof Error && /سقف اعتبار جست‌وجوی وب/.test(e.message);
}
