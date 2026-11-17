import { classifyRel, hasReportageSignal, isNonEditorialHost, normalizeDomain, registrableDomain, type SeoFacts } from "@triboon/shared";
import { eq } from "drizzle-orm";
import type { AppDeps } from "../context";
import { readSecret, readSetting } from "../routes/settings";
import { rawWebSearch, type WebHit } from "../discovery/websearch";
import { reachSearch } from "../integrations/reach";
import { htmlLinks, htmlToPlainText, mainContentHtml, pageHeadings, safeFetch } from "../lib/safe-fetch";
import { seoChecks } from "../db/schema";

/* ---------- بررسی بک‌لینک / رپورتاژ یک دامنه ----------
 * وب‌سرچ برای صفحه‌هایی که از دامنه حرف می‌زنند → خواندن «متن اصلی» صفحه (بدون منو/فوتر/سایدبار) و تأیید لینک واقعی (href) با rel →
 * تشخیص رپورتاژ از نشانهٔ قوی در خود صفحه یا rel="sponsored". تجمیع‌گرها و پلتفرم‌ها (ترب، ایمالز، شبکه‌های اجتماعی…) شمرده نمی‌شوند.
 * Open PageRank (اختیاری، رایگان) اعتبار دامنه و لینک‌دهنده‌ها را می‌دهد.
 * فقط نتیجهٔ موفق در دیتابیس ۳۰ روز کش می‌شود؛ شکست (جست‌وجو خطا داد) هرگز کش نمی‌شود تا دفعهٔ بعد دوباره امتحان شود. */

const TTL = 30 * 86_400_000;
const MAX_PAGES = 8;
const SEARCH_LIMIT = 10;
const RETRY_DELAY_MS = process.env.NODE_ENV === "test" ? 5 : 1500;
const CONCURRENCY = 3;
/** بودجهٔ زمانی کل مرحلهٔ رپورتاژ در یک کشف؛ دامنه‌ای که نرسید «بررسی نشد» می‌ماند و کش نمی‌شود */
const STAGE_BUDGET_MS = 90_000;

export type SeoStatus = "ok" | "no_search" | "error";
export interface SeoCheck { facts: SeoFacts | null; status: SeoStatus; /** دلیل فارسی وقتی status ok نیست */ reason?: string }

const cache = new Map<string, { at: number; check: SeoCheck }>();
export const clearSeoCache = () => cache.clear();

const hostOf = (u: string) => normalizeDomain(u);
const isSame = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`) || domain.endsWith(`.${host}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * جست‌وجو با زنجیرهٔ پشتیبان: اول جست‌وجوی رسمی (SerpAPI/گوگل) اگر کلیدش تنظیم است، بعد agent-reach (Exa).
 * اگر یکی خطا داد یا متوقف بود (مثلاً «exa is temporarily paused») همان پرسش با بعدی امتحان می‌شود؛ هر پرسش یک بار دوباره هم تلاش می‌کند.
 * `ok` = چند پرسش واقعاً پاسخ دادند.
 */
async function searchHits(deps: AppDeps, queries: string[], signal?: AbortSignal): Promise<{ hits: WebHit[]; ok: number } | "no_search"> {
  const provider = String(await readSetting(deps.db, "discovery.webSearchProvider"));
  const reach = (await readSetting(deps.db, "reach.enabled")) === true;
  const hasKey = provider !== "none" && !!(await readSecret(deps, "discovery.webSearchKey"));
  if (!hasKey && !reach) return "no_search";
  const engines: ((q: string) => Promise<WebHit[]>)[] = [];
  if (hasKey) engines.push(async (q) => (await rawWebSearch(deps, q, signal, { purpose: "seo" })).hits);
  if (reach) engines.push(async (q) => (await reachSearch(q, SEARCH_LIMIT)).filter((i) => i.url).map((i) => ({ link: i.url!, title: i.title ?? "" })));
  const out: WebHit[] = [];
  let ok = 0;
  await Promise.all(queries.map(async (q) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      for (const engine of engines) {
        if (signal?.aborted) return;
        try { out.push(...(await engine(q))); ok++; return; } catch { /* موتور بعدی */ }
      }
      if (attempt === 0) await sleep(RETRY_DELAY_MS);
    }
  }));
  return { hits: out, ok };
}

/** نمرهٔ Open PageRank چند دامنه در یک درخواست (تا ۱۰۰)؛ بدون کلید یا با خطا، نقشهٔ خالی. */
async function openPageRank(deps: AppDeps, domains: string[], signal?: AbortSignal): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const key = await readSecret(deps, "seo.openPageRankKey");
  if (!key || !domains.length) return out;
  try {
    const url = new URL("https://openpagerank.com/api/v1.0/getPageRank");
    for (const d of [...new Set(domains)].slice(0, 100)) url.searchParams.append("domains[]", d);
    const res = await fetch(url, { headers: { "API-OPR": key }, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000) });
    if (!res.ok) return out;
    const d = (await res.json()) as { response?: { status_code?: number; domain?: string; page_rank_decimal?: number | null }[] };
    for (const r of d.response ?? []) if (r.status_code === 200 && r.domain && typeof r.page_rank_decimal === "number") out.set(r.domain.toLowerCase().replace(/^www\./, ""), Math.round(r.page_rank_decimal * 10) / 10);
  } catch { /* بدون OPR ادامه می‌دهیم */ }
  return out;
}

/** تحلیل یک صفحهٔ لینک‌دهنده (خالص: برای تست جدا از شبکه): آیا در متن اصلی به دامنه لینک دارد؟ با چه rel؟ رپورتاژ است؟ */
export function analyzeLinkingPage(html: string, pageUrl: string, domain: string, title: string): { linked: boolean; rel: ReturnType<typeof classifyRel>; reportage: boolean } {
  const main = mainContentHtml(html);
  let best: ReturnType<typeof classifyRel> | null = null;
  const rank = { followed: 0, ugc: 1, nofollow: 2, sponsored: 3 } as const;
  for (const l of htmlLinks(main)) {
    let target: string | null = null;
    try { target = hostOf(new URL(l.href, pageUrl).href); } catch { /* لینک نامعتبر */ }
    if (!target || !isSame(target, domain)) continue;
    const kind = classifyRel(l.rel);
    // اگر چند لینک هست، «بهترین» برای سایت (دنبال‌شونده) ملاک است، مگر sponsored که همیشه نشانه است
    if (kind === "sponsored") { best = "sponsored"; break; }
    if (best === null || rank[kind] < rank[best]) best = kind;
  }
  if (best === null) return { linked: false, rel: "followed", reportage: false };
  const { title: t, heading } = pageHeadings(html);
  const reportage = best === "sponsored" || hasReportageSignal({ title: title || t, heading, url: pageUrl, articleText: htmlToPlainText(main, { max: 3000 }) });
  return { linked: true, rel: best, reportage };
}

/**
 * بررسی یک دامنه. `ok` فقط وقتی که واقعاً چند جست‌وجو پاسخ دادند؛ در غیر این‌صورت `error` (کش نمی‌شود) یا `no_search`.
 * facts تهی همراه status غیر ok است؛ معیار در امتیاز نمی‌آید و دلیلش در `reason` هست.
 */
export async function checkSeoActivity(deps: AppDeps, rawDomain: string | null, brand: string, signal?: AbortSignal): Promise<SeoCheck> {
  const domain = rawDomain ? normalizeDomain(rawDomain) : null;
  if (!domain) return { facts: null, status: "error", reason: "دامنه نامعتبر است" };
  const hit = cache.get(domain);
  if (hit && Date.now() - hit.at < TTL) return hit.check;
  if (hit) cache.delete(domain);
  // کش ماندگار: فقط نتیجهٔ موفقِ کمتر از ۳۰ روز پیش
  try {
    const [row] = await deps.db.select().from(seoChecks).where(eq(seoChecks.domain, domain)).limit(1);
    if (row?.facts && Date.now() - row.checkedAt.getTime() < TTL) {
      const check: SeoCheck = { facts: row.facts, status: "ok" };
      cache.set(domain, { at: row.checkedAt.getTime(), check });
      return check;
    }
  } catch { /* کش اختیاری است */ }

  const name = brand.replace(/["']/g, "").trim().slice(0, 60);
  const label = domain.split(".")[0];
  const queries = [`"${domain}" رپورتاژ`, `"${domain}" معرفی بک‌لینک`, name && name !== domain ? `"${name}" رپورتاژ آگهی` : `"${label}" رپورتاژ آگهی`];
  const found = await searchHits(deps, queries, signal);
  if (found === "no_search") {
    // کش نمی‌شود: با فعال‌شدن جست‌وجو معیار باید فوراً کار کند
    return { facts: null, status: "no_search", reason: "جست‌وجوی وب در تنظیمات فعال نیست" };
  }
  // هیچ جست‌وجویی پاسخ نداد، یا همه بی‌نتیجه بودند (دامنه همیشه دست‌کم صفحهٔ خودش را دارد): شکست است نه «لینکی نبود»
  if (!found.ok || !found.hits.length) return { facts: null, status: "error", reason: !found.ok ? "جست‌وجو خطا داد" : "جست‌وجو نتیجه‌ای نداد" };

  // یکتاسازی بر اساس دامنهٔ ثبت‌شده؛ خود سایت و تجمیع‌گرها/پلتفرم‌ها کنار می‌روند
  const byHost = new Map<string, WebHit>();
  for (const h of found.hits) {
    const host = hostOf(h.link);
    if (!host || isSame(host, domain) || isNonEditorialHost(host)) continue;
    const key = registrableDomain(host);
    if (!byHost.has(key)) byHost.set(key, h);
  }
  const samples: NonNullable<SeoFacts["samples"]> = [];
  const followedHosts: string[] = [];
  let referring = 0, reportage = 0, followed = 0;
  await Promise.all([...byHost.entries()].slice(0, MAX_PAGES).map(async ([host, h]) => {
    try {
      const page = await safeFetch(h.link, { timeoutMs: 8000, maxBytes: 600_000, accept: "text/html", signal });
      if (page.status >= 400) return;
      const a = analyzeLinkingPage(page.text, page.url, domain, h.title);
      if (!a.linked) return;
      referring++;
      if (a.rel === "followed") { followed++; followedHosts.push(host); }
      if (a.reportage) reportage++;
      if (samples.length < 5) samples.push({ host, url: h.link, type: a.reportage ? "reportage" : "link", rel: a.rel });
    } catch { /* صفحه خوانده نشد */ }
  }));
  const opr = await openPageRank(deps, [domain, ...followedHosts], signal);
  const linkOprs = followedHosts.map((x) => opr.get(x)).filter((x): x is number => x != null);
  const facts: SeoFacts = {
    referringHosts: referring, reportageHosts: reportage, followedHosts: followed, opr: opr.get(domain) ?? null,
    ...(linkOprs.length ? { linkingOpr: Math.round((linkOprs.reduce((a, b) => a + b, 0) / linkOprs.length) * 10) / 10 } : {}),
    samples,
  };
  const check: SeoCheck = { facts, status: "ok" };
  cache.set(domain, { at: Date.now(), check });
  try {
    await deps.db.insert(seoChecks).values({ domain, facts, checkedAt: new Date() })
      .onConflictDoUpdate({ target: seoChecks.domain, set: { facts, checkedAt: new Date() } });
  } catch { /* کش اختیاری است */ }
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  return check;
}

export interface SeoRunResult {
  /** چند دامنه برای بررسی انتخاب شدند */
  total: number;
  /** نتیجهٔ موفق داشتند (حتی اگر لینکی نبود) */
  ok: number;
  /** از ok، چندتا لینک یا رپورتاژ پیدا شد */
  withSignal: number;
  /** ناموفق‌ها با دلیل (جست‌وجو خطا داد، بودجهٔ زمانی تمام شد، …) */
  failed: { domain: string; reason: string }[];
  /** جست‌وجوی وب اصلاً فعال نبود */
  noSearch: boolean;
}

/**
 * برای N کاندید برتر (تنظیم seo.checkTop؛ ۰ = خاموش) با حداکثر ۳ بررسی هم‌زمان و بودجهٔ زمانی کل مرحله اجرا می‌شود و facts.seo را پر می‌کند.
 * شکست‌ها شمرده و با دلیل برگردانده می‌شوند تا مرحله صادقانه گزارش بدهد.
 */
export async function attachSeoFacts(deps: AppDeps, items: { domain: string | null; name: string; set: (s: SeoFacts) => void; /** دلیل بررسی‌نشدن برای یادداشت امتیاز */ fail?: (reason: string) => void }[], signal?: AbortSignal, onProgress?: (done: number, total: number) => void): Promise<SeoRunResult> {
  // سقف تعداد را فراخوان تعیین می‌کند؛ seo.checkTop فقط روشن/خاموش بودن بررسی را در runner مشخص می‌کند
  const scope = items;
  const res: SeoRunResult = { total: scope.length, ok: 0, withSignal: 0, failed: [], noSearch: false };
  const budget = AbortSignal.timeout(STAGE_BUDGET_MS);
  const sig = signal ? AbortSignal.any([signal, budget]) : budget;
  let next = 0, done = 0;
  onProgress?.(0, scope.length);
  const worker = async () => {
    while (next < scope.length) {
      const it = scope[next++];
      const label = it.domain ?? it.name;
      if (budget.aborted) { res.failed.push({ domain: label, reason: "بودجهٔ زمانی مرحله تمام شد" }); it.fail?.("بودجهٔ زمانی مرحله تمام شد؛ در کشف بعدی بررسی می‌شود"); }
      else {
        const r = await checkSeoActivity(deps, it.domain, it.name, sig);
        if (r.status === "ok" && r.facts) { it.set(r.facts); res.ok++; if (r.facts.referringHosts || r.facts.reportageHosts) res.withSignal++; }
        else if (r.status === "no_search") { res.noSearch = true; it.fail?.(r.reason ?? "جست‌وجوی وب فعال نیست"); }
        else { res.failed.push({ domain: label, reason: r.reason ?? "بررسی ناموفق بود" }); it.fail?.(`${r.reason ?? "ناموفق"}؛ دفعهٔ بعد دوباره امتحان می‌شود`); }
      }
      onProgress?.(++done, scope.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, scope.length) }, worker));
  return res;
}
