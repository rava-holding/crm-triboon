import { normalizeDomain, faNum } from "@triboon/shared";
import { safeFetch } from "../lib/safe-fetch";

/** rank: جایگاه در نتایج همان عبارت (از صفر)؛ فقط برای گوگل پر می‌شود. */
export interface FoundShop { snippet?: string; pageUrl?: string; name: string; city: string | null; domain: string; source: string; evidence: string; rank?: number;
  /** عبارت(های) جست‌وجویی که این فروشگاه را آورد (برای «با کدام جست‌وجو پیدا شد؟») */ queries?: string[] }

const UA = "Mozilla/5.0 (compatible; TriboonBarter/1.0)";
const get = (url: string, ms = 15_000, signal?: AbortSignal) => fetch(url, { headers: { "user-agent": UA, accept: "application/json,text/html" }, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms) });

/** کارها را با حداکثر n هم‌زمانی اجرا می‌کند و نتیجه‌ها را به همان ترتیب برمی‌گرداند. */
async function mapLimit<T, R>(items: readonly T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

/** بازارچه‌ها فروشگاه مستقل نیستند؛ از کاندیدها حذف می‌شوند. */
export const MARKETPLACES = [
  "basalam.com", "digikala.com", "torob.com", "emalls.ir", "snappshop.ir", "snappfood.ir",
  "divar.ir", "sheypoor.com", "amazon.com", "aliexpress.com",
];
/** دایرکتوری / لیست آگهی — نه فروشگاه مستقل */
export const AGGREGATOR_DOMAINS = ["avval.ir", "vista.ir", "niazerooz.com", "my.niazerooz.com", "sheypoor.com", "divar.ir"];
/** دامنهٔ کشوری غیر ایران (bunnings.com.au) فروشندهٔ بازار ایران نیست؛ پسوندهای عمومی دوحرفی مستثنی‌اند. */
const GENERIC_TLDS = new Set(["ir", "co", "io", "me", "ai", "tv", "cc", "to", "app"]);
export const isForeignDomain = (domain: string) => { const tld = domain.split(".").pop() ?? ""; return tld.length === 2 && !GENERIC_TLDS.has(tld); };
export const isMarketplace = (domain: string) => MARKETPLACES.some((m) => domain === m || domain.endsWith(`.${m}`));
export const isAggregator = (domain: string) =>
  AGGREGATOR_DOMAINS.some((m) => domain === m || domain.endsWith(`.${m}`) || domain.includes(`.${m}`));

/** اگر آدرس یک ریدایرکتور باشد (relay.basalam.com/r?to=…)، مقصد واقعی را برمی‌گرداند. */
function unwrap(u: string): string {
  try {
    const url = new URL(u.replace(/&amp;/g, "&"));
    const inner = url.searchParams.get("to") ?? url.searchParams.get("url");
    return inner && /^https?:\/\//i.test(inner) ? inner : u;
  } catch { return u; }
}

/**
 * لینک «رفتن به فروشگاه» ترب/ایمالز را دنبال می‌کند و دامنهٔ فروشگاه را برمی‌گرداند.
 * ریدایرکت‌ها به سایت فروشگاه (ناشناس) می‌رسند، پس با محافظ SSRF و سقف حجم خوانده می‌شود؛
 * اگر ریدایرکت HTTP به بیرون از بازار رسید، همان دامنهٔ نهایی ملاک است، وگرنه از HTML صفحه.
 */
export async function resolveShopDomain(url: string, market: string, signal?: AbortSignal): Promise<string | null> {
  try {
    const res = await safeFetch(url, { timeoutMs: 10_000, maxBytes: 400_000, signal });
    const final = normalizeDomain(res.url);
    if (final && !final.endsWith(market)) return final;
    return res.status >= 200 && res.status < 300 ? shopDomainFromRedirectPage(res.text) : null;
  } catch { return null; }
}

/** اولین آدرس فروشگاه را از صفحهٔ «انتقال به سایت فروشگاه» (ترب/ایمالز) بیرون می‌کشد. */
export function shopDomainFromRedirectPage(html: string): string | null {
  const urls = html.match(/https?:\/\/[^\s"'<>\\]+/g) ?? [];
  for (const raw of urls) {
    if (/torob\.com|emalls\.ir|w3\.org|google|gstatic|fonts|static/i.test(raw) && !/[?&]to=/.test(raw)) continue;
    const d = normalizeDomain(unwrap(raw));
    if (d) return d;
  }
  return null;
}

interface TorobProduct { name1: string; more_info_url: string; is_adv?: boolean }
interface TorobShop { shop_name: string; shop_name2?: string; shop_id: number; page_url: string }

/** شناسهٔ دسته در بازارها عددی است (ترب: category، ایمالز: ~Category~)؛ مقدار نامعتبر نادیده گرفته می‌شود. */
const marketRef = (v: string | null | undefined) => (v && /^\d{1,9}$/.test(v.trim()) ? v.trim() : null);

export async function searchTorob(query: string, opts: { products: number; shopsPerProduct: number; category?: string | null; signal?: AbortSignal }, log: (m: string) => void): Promise<FoundShop[]> {
  const cat = marketRef(opts.category);
  const find = async (category: string | null) => {
    const res = await get(`https://api.torob.com/v4/base-product/search/?q=${encodeURIComponent(query)}&page=0&size=24${category ? `&category=${category}` : ""}`, 15_000, opts.signal);
    if (!res.ok) throw new Error(`ترب پاسخ ${res.status} داد`);
    const search = (await res.json()) as { results?: TorobProduct[] };
    return (search.results ?? []).filter((p) => !p.is_adv && p.more_info_url).slice(0, opts.products);
  };
  // محدودکردن به دسته؛ اگر نتیجه‌ای نبود یک بار بدون دسته تکرار می‌شود
  let products = cat ? await find(cat).catch((e) => { if (opts.signal?.aborted) throw e; return []; }) : [];
  if (cat && products.length) log(`ترب: محدود به دستهٔ ${cat}`);
  else if (cat) log("ترب: در دستهٔ تعیین‌شده نتیجه‌ای نبود؛ بدون دسته تکرار شد");
  if (!products.length) products = await find(null);
  log(`ترب: ${faNum(products.length)} محصول برای «${query}»`);
  // صفحهٔ فروشندگان هر محصول با هم‌زمانی ۳؛ ترتیب نتیجه همان ترتیب محصول‌هاست
  const details = await mapLimit(products, 3, async (p) => {
    const dr = await get(p.more_info_url, 15_000, opts.signal).catch(() => null);
    if (!dr?.ok) return { p, shops: [] as TorobShop[] };
    const d = (await dr.json().catch(() => null)) as { products_info?: { result?: TorobShop[] } } | null;
    return { p, shops: d?.products_info?.result ?? [] };
  });
  const out: FoundShop[] = [];
  const seenShop = new Set<number>();
  for (const { p, shops: all } of details) {
    const shops = all.filter((s) => !seenShop.has(s.shop_id)).slice(0, opts.shopsPerProduct);
    // تبدیل لینک ترب به دامنهٔ فروشگاه؛ هم‌زمانی کم و مؤدبانه
    for (let i = 0; i < shops.length; i += 4) {
      await Promise.all(shops.slice(i, i + 4).map(async (s) => {
        seenShop.add(s.shop_id);
        const domain = await resolveShopDomain(s.page_url, "torob.com", opts.signal);
        if (domain) out.push({ name: s.shop_name, city: s.shop_name2 ?? null, domain, source: "torob", evidence: p.name1 });
      }));
    }
  }
  return out;
}

/** منبع عمومی: صفحهٔ نتایج هر وب‌سایت (مثل ایمالز) را می‌گیرد و دامنه‌های بیرونی لینک‌ها را برمی‌گرداند. */
export async function searchGenericPage(urlTemplate: string, query: string, source: string, log: (m: string) => void, signal?: AbortSignal): Promise<FoundShop[]> {
  const url = urlTemplate.replace("{q}", encodeURIComponent(query));
  const own = normalizeDomain(url);
  const res = await get(url, 15_000, signal);
  if (!res.ok) throw new Error(`${source} پاسخ ${res.status} داد`);
  const html = await res.text();
  const found = new Map<string, FoundShop>();
  for (const m of html.matchAll(/href=["'](https?:\/\/[^"']+)["']/gi)) {
    const d = normalizeDomain(m[1]);
    if (d && d !== own && !/google|instagram|telegram|aparat|twitter|facebook|youtube|linkedin|whatsapp|wa\.me/.test(d)) {
      if (!found.has(d)) found.set(d, { name: d, city: null, domain: d, source, evidence: "" });
    }
  }
  log(`${source}: ${faNum(found.size)} دامنه از صفحهٔ نتایج`);
  return [...found.values()].slice(0, 40);
}


/* ---------- ایمالز ---------- */
export interface EmallsShopRow { name: string; city: string | null; clickUrl: string }

const decodeHtml = (t: string) => t.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
const reverse = (t: string) => [...t].reverse().join("");

/** لینک محصول‌های صفحهٔ نتایج جست‌وجو. */
export function parseEmallsProducts(html: string): { name: string; path: string }[] {
  return [...html.matchAll(/class="prd-name" href="([^"]+)"[^>]*>([^<]*)</g)].map((m) => ({ path: decodeHtml(m[1]), name: decodeHtml(m[2]).trim() }));
}

/** ردیف فروشگاه‌های صفحهٔ محصول: نام، شهر و لینک خروج (در صفحه برعکس نوشته شده است). */
export function parseEmallsShops(html: string): EmallsShopRow[] {
  const out: EmallsShopRow[] = [];
  for (const chunk of html.split('class="shop-row exId-').slice(1)) {
    const name = chunk.match(/data-sname="([^"]*)"/)?.[1];
    const city = chunk.match(/data-city="([^"]*)"/)?.[1] ?? null;
    const rev = [...chunk.matchAll(/data-esrever="([^"]+)"/g)].map((m) => reverse(decodeHtml(m[1]))).find((u) => /^https:\/\/click\.emalls\.ir\/click\?/.test(u));
    if (name && rev) out.push({ name: decodeHtml(name), city: city ? decodeHtml(city).split("-").pop() ?? null : null, clickUrl: rev });
  }
  return out;
}

export async function searchEmalls(query: string, opts: { products: number; shopsPerProduct: number; category?: string | null; signal?: AbortSignal }, log: (m: string) => void): Promise<FoundShop[]> {
  const cat = marketRef(opts.category);
  const find = async (category: string | null) => {
    const res = await get(`https://emalls.ir/%D9%84%DB%8C%D8%B3%D8%AA-%D9%82%DB%8C%D9%85%D8%AA${category ? `~Category~${category}` : ""}~skey~${encodeURIComponent(query)}`, 15_000, opts.signal);
    if (!res.ok) throw new Error(`ایمالز پاسخ ${res.status} داد`);
    return parseEmallsProducts(await res.text()).slice(0, opts.products);
  };
  let products = cat ? await find(cat).catch((e) => { if (opts.signal?.aborted) throw e; return []; }) : [];
  if (cat && products.length) log(`ایمالز: محدود به دستهٔ ${cat}`);
  else if (cat) log("ایمالز: در دستهٔ تعیین‌شده نتیجه‌ای نبود؛ بدون دسته تکرار شد");
  if (!products.length) products = await find(null);
  log(`ایمالز: ${faNum(products.length)} محصول برای «${query}»`);
  const pages = await mapLimit(products, 3, async (p) => ({ p, page: await get(`https://emalls.ir${encodeURI(p.path)}`, 15_000, opts.signal).then((r) => (r.ok ? r.text() : "")).catch(() => "") }));
  const out: FoundShop[] = [];
  const seen = new Set<string>();
  for (const { p, page } of pages) {
    const shops = parseEmallsShops(page).filter((s) => !seen.has(s.name)).slice(0, opts.shopsPerProduct);
    for (let i = 0; i < shops.length; i += 4) {
      await Promise.all(shops.slice(i, i + 4).map(async (s) => {
        seen.add(s.name);
        const domain = await resolveShopDomain(s.clickUrl, "emalls.ir", opts.signal);
        if (domain) out.push({ name: s.name.trim(), city: s.city?.trim() ?? null, domain, source: "emalls", evidence: p.name });
      }));
    }
  }
  return out;
}
