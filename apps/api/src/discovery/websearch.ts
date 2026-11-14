import { normalizeDomain, faNum } from "@triboon/shared";
import type { AppDeps } from "../context";
import { readSecret, readSetting } from "../routes/settings";
import type { FoundShop } from "./sources";

const SOCIAL = /(^|\.)(instagram|facebook|twitter|x|linkedin|youtube|aparat|telegram|t|wikipedia|pinterest|tiktok|google|bing)\.(com|org|ir|me|net)$/i;

export interface WebHit { link: string; title: string }

/** نتایج جست‌وجو → فروشگاه‌های کاندید (دامنهٔ یکتا، بدون شبکه‌های اجتماعی؛ بازارچه‌ها در runner حذف می‌شوند). */
export function hitsToShops(hits: WebHit[], source: string, _query?: string): FoundShop[] {
  const out = new Map<string, FoundShop>();
  for (const h of hits) {
    const domain = normalizeDomain(h.link);
    if (!domain || SOCIAL.test(domain) || out.has(domain)) continue;
    out.set(domain, { name: h.title.replace(/\s+[-|–].*$/, "").trim().slice(0, 120) || domain, city: null, domain, source, evidence: h.title.slice(0, 200) });
  }
  return [...out.values()];
}

/**
 * جست‌وجوی وب با API رسمی (Google Programmable Search یا SerpAPI)؛ اسکرپ مستقیم گوگل نداریم.
 * برای نیاز «میکروفون»، عبارت «خرید میکروفون» را می‌پرسد تا فروشگاه‌ها بالا بیایند.
 */
/** جست‌وجوی خام (بدون پیشوند «خرید») با API رسمی؛ خروجی لینک و عنوان. */
export async function rawWebSearch(deps: AppDeps, q: string, signal?: AbortSignal): Promise<{ provider: string; hits: WebHit[] }> {
  const provider = String(await readSetting(deps.db, "discovery.webSearchProvider"));
  if (provider === "none") return { provider, hits: [] };
  const key = await readSecret(deps, "discovery.webSearchKey");
  if (!key) throw new Error("کلید جست‌وجوی گوگل در تنظیمات وارد نشده است");
  let hits: WebHit[] = [];
  // رلهٔ Cloudflare برای میزبان‌هایی که IP سرور را مسدود می‌کنند (Serper، SerpAPI): /serper/… و /serpapi/…
  const relay = String(await readSetting(deps.db, "discovery.searchRelayUrl") ?? "").trim().replace(/\/+$/, "");
  const viaRelay = (service: "serper" | "serpapi", direct: string) => (relay ? `${relay}/${service}${direct.slice(direct.indexOf("/", 8))}` : direct);
  if (provider === "google_cse") {
    const cx = String(await readSetting(deps.db, "discovery.googleCx")).trim();
    if (!cx) throw new Error("شناسهٔ موتور جست‌وجو (cx) وارد نشده است");
    const url = new URL("https://www.googleapis.com/customsearch/v1");
    Object.entries({ key, cx, q, num: "10", gl: "ir", lr: "lang_fa" }).forEach(([k, v]) => url.searchParams.set(k, v));
    const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000) });
    const data = (await res.json().catch(() => null)) as { items?: { link: string; title: string }[]; error?: { message?: string } } | null;
    if (!res.ok) throw new Error(`گوگل ${res.status}${data?.error?.message ? `: ${data.error.message}` : ""}`);
    hits = data?.items ?? [];
  } else if (provider === "serper") {
    const res = await fetch(viaRelay("serper", "https://google.serper.dev/search"), {
      method: "POST", headers: { "X-API-KEY": key, "content-type": "application/json" }, body: JSON.stringify({ q, gl: "ir", hl: "fa", num: 10 }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000),
    });
    const data = (await res.json().catch(() => null)) as { organic?: { link: string; title: string }[]; message?: string } | null;
    if (!res.ok) throw new Error(`Serper ${res.status}${data?.message ? `: ${data.message}` : ""}`);
    hits = data?.organic ?? [];
  } else {
    const url = new URL(viaRelay("serpapi", "https://serpapi.com/search.json"));
    Object.entries({ engine: "google", q, api_key: key, hl: "fa", gl: "ir", num: "20" }).forEach(([k, v]) => url.searchParams.set(k, v));
    const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000) });
    const data = (await res.json().catch(() => null)) as { organic_results?: { link: string; title: string }[]; error?: string } | null;
    if (!res.ok) throw new Error(`SerpAPI ${res.status}${data?.error ? `: ${data.error}` : ""}`);
    hits = data?.organic_results ?? [];
  }
  return { provider, hits };
}

export async function searchWeb(deps: AppDeps, query: string, log: (m: string) => void, signal?: AbortSignal): Promise<FoundShop[]> {
  const { provider, hits } = await rawWebSearch(deps, `خرید ${query}`, signal);
  if (provider === "none") return [];
  const shops = hitsToShops(hits, provider === "google_cse" ? "google" : provider === "serper" ? "google" : "serpapi", query);
  log(`گوگل: ${faNum(shops.length)} دامنه از ${faNum(hits.length)} نتیجه`);
  return shops;
}
