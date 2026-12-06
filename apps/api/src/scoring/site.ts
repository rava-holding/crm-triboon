import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { siteTexts } from "../db/schema";
import { htmlAnchors, htmlToPlainText, safeFetch } from "../lib/safe-fetch";
import { renderHtml } from "../lib/render";

/** HTML → متن (لینک‌ها نگه داشته می‌شوند تا نشانه‌هایی مثل اینماد/اینستاگرام دیده شوند). هزینهٔ خطی. */
export const htmlToText = (html: string) => htmlToPlainText(html, { keepLinks: true });

/** HTML یک صفحه با محافظ SSRF (بررسی IP هنگام اتصال)، ریدایرکت دستی و سقف حجم؛ شکست = null. */
export async function fetchHtml(raw: string, opts: { timeoutMs?: number } = {}): Promise<{ url: string; html: string } | null> {
  try {
    const res = await safeFetch(raw, { timeoutMs: opts.timeoutMs ?? 8000, maxBytes: 1_500_000, accept: "text/html", maxRedirects: 3 });
    if (res.status < 200 || res.status >= 300 || !/html|text/.test(res.contentType)) return null;
    return { url: res.url, html: res.text };
  } catch { return null; /* سایت در دسترس نیست یا آدرس مجاز نیست */ }
}

/** متنی کوتاه‌تر از این یعنی صفحه احتمالاً با JavaScript ساخته می‌شود و HTML ساده خالی بوده است. */
const THIN_TEXT = 400;
const MAX_TEXT = 12_000;
const MAX_SUBPAGES = 2;
const MEM_TTL = 24 * 3600_000;
const DB_TTL = 30 * 24 * 3600_000;
const DB_TTL_EMPTY = 3 * 24 * 3600_000;
const domainGap = () => Number(process.env.SITE_DOMAIN_GAP_MS ?? 1000);
const textCache = new Map<string, { at: number; text: string | null }>();
/** HTML صفحهٔ اصلی برای تحلیل سئو (همان کش حافظهٔ متن سایت) */
const homeHtmlCache = new Map<string, { at: number; url: string; html: string; status: number; fetchMs: number }>();

/** کش ماندگار (جدول site_texts)؛ با SITE_CACHE=0 یا بدون ثبت پایگاه‌داده خاموش است. */
let cacheDb: Db | null = null;
export const registerSiteCache = (db: Db | null) => { cacheDb = db; };
const dbCacheOn = () => cacheDb !== null && process.env.SITE_CACHE !== "0";

async function dbGet(domain: string): Promise<{ text: string | null } | null> {
  if (!dbCacheOn()) return null;
  try {
    const [r] = await cacheDb!.select().from(siteTexts).where(eq(siteTexts.domain, domain)).limit(1);
    if (!r) return null;
    const ttl = r.text ? DB_TTL : DB_TTL_EMPTY;
    return Date.now() - r.fetchedAt.getTime() < ttl ? { text: r.text } : null;
  } catch { return null; }
}
async function dbPut(domain: string, text: string | null, pages: number) {
  if (!dbCacheOn()) return;
  try {
    await cacheDb!.insert(siteTexts).values({ domain, text, pages, fetchedAt: new Date() })
      .onConflictDoUpdate({ target: siteTexts.domain, set: { text, pages, fetchedAt: new Date() } });
  } catch { /* کش اختیاری است */ }
}

/** فاصلهٔ حداقلی بین درخواست‌های هر دامنه (ادب در برابر سایت‌ها)؛ درخواست‌های هم‌زمان یک دامنه صف می‌شوند. */
const nextSlot = new Map<string, number>();
async function politeWait(domain: string) {
  const gap = domainGap();
  if (gap <= 0) return;
  const now = Date.now();
  const at = Math.max(now, nextSlot.get(domain) ?? 0);
  nextSlot.set(domain, at + gap);
  if (nextSlot.size > 1000) nextSlot.delete(nextSlot.keys().next().value!);
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

/** robots.txt: فقط «ممنوعیت کل سایت» برای همهٔ ربات‌ها (Disallow: /) رعایت می‌شود؛ هر خطایی یعنی مجاز. */
async function robotsAllows(domain: string): Promise<boolean> {
  try {
    await politeWait(domain);
    const res = await safeFetch(`https://${domain}/robots.txt`, { timeoutMs: 4000, maxBytes: 100_000, accept: "text/plain", maxRedirects: 2 });
    if (res.status < 200 || res.status >= 300 || !/text\/plain/.test(res.contentType)) return true;
    let applies = false;
    for (const line of res.text.split(/\r?\n/)) {
      const l = line.replace(/#.*$/, "").trim();
      const m = l.match(/^([a-z-]+)\s*:\s*(.*)$/i);
      if (!m) continue;
      const key = m[1].toLowerCase(), val = m[2].trim();
      if (key === "user-agent") applies = val === "*" || /triboon/i.test(val);
      else if (applies && key === "disallow" && val === "/") return false;
    }
    return true;
  } catch { return true; }
}

const SUBPAGE = /contact|about|تماس|درباره/i;
/** لینک صفحهٔ تماس و درباره (همان سایت، بدون تکرار)؛ تماس اول. */
function subpageLinks(html: string, base: string): string[] {
  let host: string;
  try { host = new URL(base).hostname.replace(/^www\./, ""); } catch { return []; }
  const seen = new Set<string>(), found: { url: string; rank: number }[] = [];
  for (const [href, label] of htmlAnchors(html)) {
    if (/^(mailto|tel|javascript|#)/i.test(href.trim())) continue;
    let u: URL;
    try { u = new URL(href, base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/^www\./, "") !== host) continue;
    u.hash = "";
    const key = u.origin + u.pathname.replace(/\/+$/, "") + u.search;
    if (seen.has(key) || u.pathname === "/" || u.pathname === "") continue;
    const hay = decodeURIComponent(u.pathname) + " " + label.replace(/<[^>]*>/g, " ");
    if (!SUBPAGE.test(hay)) continue;
    seen.add(key);
    found.push({ url: u.toString(), rank: /contact|تماس/i.test(hay) ? 0 : 1 });
  }
  return found.sort((a, b) => a.rank - b.rank).slice(0, MAX_SUBPAGES).map((f) => f.url);
}

/** HTML ساده؛ اگر متن کم بود (SPA) رندر با مرورگر. متن و آدرس نهایی. */
async function readPage(url: string, opts: { timeoutMs?: number; domainKey?: string }): Promise<{ url: string; html: string; text: string; status: number; fetchMs: number } | null> {
  const t0 = Date.now();
  const page = await fetchHtml(url, opts);
  if (!page) return null;
  let html = page.html, text = htmlToText(html);
  if (text.length < THIN_TEXT) {
    const rendered = await renderHtml(page.url);
    const rt = rendered ? htmlToText(rendered.html) : "";
    if (rendered && rt.length > text.length) { html = rendered.html; text = rt; }
  }
  const out = { url: page.url, html, text, status: 200, fetchMs: Date.now() - t0 };
  if (opts.domainKey) {
    homeHtmlCache.set(opts.domainKey, { at: Date.now(), url: out.url, html: out.html, status: out.status, fetchMs: out.fetchMs });
    if (homeHtmlCache.size > 500) homeHtmlCache.delete(homeHtmlCache.keys().next().value!);
  }
  return out;
}

/** HTML تازهٔ صفحهٔ اصلی از کش مرحلهٔ خواندن سایت (در صورت وجود). */
export function getCachedHomeHtml(domain: string): { url: string; html: string; status: number; fetchMs: number } | null {
  const hit = homeHtmlCache.get(domain);
  if (!hit || Date.now() - hit.at > MEM_TTL) return null;
  return { url: hit.url, html: hit.html, status: hit.status, fetchMs: hit.fetchMs };
}

/**
 * متن یک سایت برای معیارهای «نشانه در سایت» و کلیدواژه: صفحهٔ اصلی + حداکثر دو صفحهٔ «تماس/درباره».
 * اول HTML ساده، اگر خالی بود رندر با مرورگر. بین درخواست‌های هر دامنه فاصله می‌افتد.
 * نتیجه در حافظه (یک روز) و در پایگاه‌داده (۳۰ روز؛ ناموفق ۳ روز) کش می‌شود.
 */
export async function fetchSiteText(domain: string, opts: { timeoutMs?: number } = {}): Promise<string | null> {
  const mem = textCache.get(domain);
  if (mem && Date.now() - mem.at < MEM_TTL) return mem.text;
  const persisted = await dbGet(domain);
  if (persisted) { textCache.set(domain, { at: Date.now(), text: persisted.text }); return persisted.text; }
  let text: string | null = null, pages = 0;
  if (await robotsAllows(domain)) {
    await politeWait(domain);
    const home = await readPage(`https://${domain}/`, { ...opts, domainKey: domain });
    if (home) {
      const parts = [home.text]; pages = 1;
      for (const url of subpageLinks(home.html, home.url)) {
        await politeWait(domain);
        const sub = await readPage(url, opts);
        if (sub?.text) { parts.push(sub.text); pages++; }
      }
      text = parts.join("\n\n").slice(0, MAX_TEXT);
    }
  }
  textCache.set(domain, { at: Date.now(), text });
  if (textCache.size > 500) textCache.delete(textCache.keys().next().value!);
  await dbPut(domain, text, pages);
  return text;
}

/** برای تست‌ها. */
export const clearSiteTextCache = () => { textCache.clear(); homeHtmlCache.clear(); nextSlot.clear(); };

/**
 * چند سایت را با هم‌زمانی کم می‌خواند؛ نتیجه Map دامنه → متن.
 * هر سایت سقف زمان خودش را دارد و کل کار هم یک بودجهٔ زمانی؛ سایت کند (یا رندر سنگین) بقیه را معطل نمی‌کند و
 * سایتی که به موقع تمام نشد کنار می‌رود (خواندنش در پس‌زمینه ادامه دارد و در کش می‌نشیند). کارگرها از یک صف مشترک برمی‌دارند.
 */
export async function fetchSites(domains: string[], concurrency = 4, onProgress?: (done: number, total: number) => void, opts: { budgetMs?: number; perSiteMs?: number } = {}): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const budget = opts.budgetMs ?? 120_000, perSite = opts.perSiteMs ?? 25_000;
  const deadline = Date.now() + budget;
  let next = 0, done = 0;
  const worker = async () => {
    while (next < domains.length && Date.now() < deadline) {
      const d = domains[next++];
      const left = Math.max(1, Math.min(perSite, deadline - Date.now()));
      let timer: ReturnType<typeof setTimeout> | undefined;
      const t = await Promise.race([
        fetchSiteText(d).catch(() => null),
        new Promise<null>((r) => { timer = setTimeout(() => r(null), left); }),
      ]);
      clearTimeout(timer);
      if (t) out.set(d, t);
      onProgress?.(++done, domains.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, domains.length) }, worker));
  return out;
}
