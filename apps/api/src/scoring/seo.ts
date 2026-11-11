import { normalizeDomain, type SeoFacts } from "@triboon/shared";
import type { AppDeps } from "../context";
import { readSecret, readSetting } from "../routes/settings";
import { rawWebSearch, type WebHit } from "../discovery/websearch";
import { reachSearch } from "../integrations/reach";
import { htmlAnchors, safeFetch } from "../lib/safe-fetch";
import { eq } from "drizzle-orm";
import { seoChecks } from "../db/schema";

/* ---------- بررسی بک‌لینک / رپورتاژ یک دامنه ----------
 * وب‌سرچ برای صفحه‌هایی که از دامنه حرف می‌زنند → خواندن صفحه و تأیید لینک واقعی (href) به دامنه → تشخیص رپورتاژ.
 * Open PageRank (اختیاری، رایگان) اعتبار دامنه را می‌دهد. نتیجه در دیتابیس ۳۰ روز (و در حافظه هم‌زمان) کش می‌شود تا کشف‌های بعدی و ری‌استارت دوباره نگردند. */

const TTL = 30 * 86_400_000;
/** بررسی‌نشدنی (تنظیم جست‌وجو نبود) زود دوباره امتحان می‌شود تا با تنظیم‌شدن جست‌وجو معیار کار کند */
const TTL_EMPTY = 3 * 86_400_000;
const MAX_PAGES = 8;
const cache = new Map<string, { at: number; facts: SeoFacts | null }>();
export const clearSeoCache = () => cache.clear();

const REPORTAGE = /رپورتاژ|حمایت\s*شده|اسپانسر|sponsored|advertorial|پست\s*مهمان|guest\s*post/i;
const hostOf = (u: string) => normalizeDomain(u);
const isSame = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`) || domain.endsWith(`.${host}`);

async function searchHits(deps: AppDeps, queries: string[], signal?: AbortSignal): Promise<WebHit[] | null> {
  const provider = String(await readSetting(deps.db, "discovery.webSearchProvider"));
  const reach = (await readSetting(deps.db, "reach.enabled")) === true;
  if (provider === "none" && !reach) return null;
  const out: WebHit[] = [];
  let ok = 0;
  await Promise.all(queries.map(async (q) => {
    try {
      if (provider !== "none") out.push(...(await rawWebSearch(deps, q, signal)).hits);
      else out.push(...(await reachSearch(q, 8)).filter((i) => i.url).map((i) => ({ link: i.url!, title: i.title ?? "" })));
      ok++;
    } catch { /* یک جست‌وجو ناموفق؛ بقیه ادامه می‌دهند */ }
  }));
  return ok ? out : null;
}

async function openPageRank(deps: AppDeps, domain: string, signal?: AbortSignal): Promise<number | null> {
  const key = await readSecret(deps, "seo.openPageRankKey");
  if (!key) return null;
  try {
    const url = new URL("https://openpagerank.com/api/v1.0/getPageRank");
    url.searchParams.append("domains[]", domain);
    const res = await fetch(url, { headers: { "API-OPR": key }, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const d = (await res.json()) as { response?: { status_code?: number; page_rank_decimal?: number | null }[] };
    const r = d.response?.[0];
    return r?.status_code === 200 && typeof r.page_rank_decimal === "number" ? Math.round(r.page_rank_decimal * 10) / 10 : null;
  } catch { return null; }
}

/** null = بررسی ممکن نبود (جست‌وجو تنظیم نشده یا همه ناموفق) و معیار در امتیاز نمی‌آید. */
export async function checkSeoActivity(deps: AppDeps, rawDomain: string | null, brand: string, signal?: AbortSignal): Promise<SeoFacts | null> {
  const domain = rawDomain ? normalizeDomain(rawDomain) : null;
  if (!domain) return null;
  const hit = cache.get(domain);
  if (hit && Date.now() - hit.at < (hit.facts ? TTL : TTL_EMPTY)) return hit.facts;
  // کش ماندگار: بررسی کمتر از ۳۰ روز پیش (یا ۳ روز برای بی‌نتیجه) دوباره انجام نمی‌شود
  try {
    const [row] = await deps.db.select().from(seoChecks).where(eq(seoChecks.domain, domain)).limit(1);
    if (row && Date.now() - row.checkedAt.getTime() < (row.facts ? TTL : TTL_EMPTY)) {
      cache.set(domain, { at: row.checkedAt.getTime(), facts: row.facts ?? null });
      return row.facts ?? null;
    }
  } catch { /* کش اختیاری است */ }

  const name = brand.replace(/["']/g, "").trim().slice(0, 60);
  const queries = [`"${domain}" رپورتاژ`, `"${domain}" -site:${domain}`, ...(name && name !== domain ? [`"${name}" رپورتاژ آگهی`] : [])];
  const [hits, opr] = await Promise.all([searchHits(deps, queries, signal), openPageRank(deps, domain, signal)]);
  let facts: SeoFacts | null = null;
  if (hits || opr != null) {
    const byHost = new Map<string, WebHit>();
    for (const h of hits ?? []) {
      const host = hostOf(h.link);
      if (host && !isSame(host, domain) && !byHost.has(host)) byHost.set(host, h);
    }
    const samples: NonNullable<SeoFacts["samples"]> = [];
    let referring = 0, reportage = 0;
    await Promise.all([...byHost.entries()].slice(0, MAX_PAGES).map(async ([host, h]) => {
      try {
        const page = await safeFetch(h.link, { timeoutMs: 8000, maxBytes: 600_000, accept: "text/html", signal });
        if (page.status >= 400) return;
        let linked = false;
        for (const [href] of htmlAnchors(page.text)) {
          let target: string | null = null;
          try { target = hostOf(new URL(href, page.url).href); } catch { /* لینک نامعتبر */ }
          if (target && isSame(target, domain)) { linked = true; break; }
        }
        if (!linked) return;
        const isReportage = REPORTAGE.test(h.title) || REPORTAGE.test(page.text.slice(0, 200_000));
        referring++;
        if (isReportage) reportage++;
        if (samples.length < 5) samples.push({ host, url: h.link, type: isReportage ? "reportage" : "link" });
      } catch { /* صفحه خوانده نشد */ }
    }));
    facts = { referringHosts: referring, reportageHosts: reportage, opr, samples };
  }
  cache.set(domain, { at: Date.now(), facts });
  try {
    await deps.db.insert(seoChecks).values({ domain, facts, checkedAt: new Date() })
      .onConflictDoUpdate({ target: seoChecks.domain, set: { facts, checkedAt: new Date() } });
  } catch { /* کش اختیاری است */ }
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  return facts;
}

/** برای N کاندید برتر اجرا می‌شود و facts.seo را پر می‌کند (تنظیم seo.checkTop؛ ۰ = خاموش). */
export async function attachSeoFacts(deps: AppDeps, items: { domain: string | null; name: string; set: (s: SeoFacts) => void }[], signal?: AbortSignal, onProgress?: (done: number, total: number) => void): Promise<number> {
  const top = Number(await readSetting(deps.db, "seo.checkTop")) || 0;
  const scope = items.slice(0, top);
  let done = 0, found = 0;
  onProgress?.(0, scope.length);
  await Promise.all(scope.map(async (it) => {
    const s = await checkSeoActivity(deps, it.domain, it.name, signal);
    if (s) { it.set(s); found++; }
    onProgress?.(++done, scope.length);
  }));
  return found;
}
