import {
  extractLinkEvidenceFromMain,
  inferMediaType,
  editorialHost,
  isTransientSearchError,
  normalizeDomain,
  sanitizeEvidenceUrl,
  type SeoActivityStatus,
  type SeoFacts,
} from "@triboon/shared";
import { eq } from "drizzle-orm";
import type { AppDeps } from "../context";
import { readSecret, readSetting } from "../routes/settings";
import { rawWebSearch, type SearchMeta, type WebHit } from "../discovery/websearch";
import { reachSearchGated } from "../discovery/reach-gated";
import { openPageRankGated } from "../discovery/open-pagerank-gated";
import {
  bucketOffpageEvidence,
  createOffpageAdaptiveState,
  nextAdaptiveQuery,
  planInitialOffpageQueries,
  planSupplementalOffpageQueries,
  recordOffpageHits,
  shouldStopAdaptiveOffpage,
} from "@triboon/shared";
import { load } from "cheerio";
import { pageHeadings, safeFetch } from "../lib/safe-fetch";
import { seoChecks } from "../db/schema";
import type { SeoToolRegistryState } from "@triboon/shared";
import { loadSeoToolRegistry } from "../seo-tools/load-registry";
import { enrichSeoFactsOffpageBatch } from "../seo-tools/offpage-enrich";
import { shouldRunOpenPageRank, shouldRunSerperLinkSearch } from "../seo-tools/gates";

/* ---------- بررسی بک‌لینک / رپورتاژ یک دامنه ----------
 * وب‌سرچ برای صفحه‌هایی که از دامنه حرف می‌زنند → خواندن «متن اصلی» صفحه (بدون منو/فوتر/سایدبار) و تأیید لینک واقعی (href) با rel →
 * تشخیص رپورتاژ از نشانهٔ قوی در خود صفحه یا rel="sponsored". تجمیع‌گرها و پلتفرم‌ها (ترب، ایمالز، شبکه‌های اجتماعی…) شمرده نمی‌شوند.
 * Open PageRank (اختیاری، رایگان) اعتبار دامنه و لینک‌دهنده‌ها را می‌دهد.
 * فقط نتیجهٔ موفق در دیتابیس برای مدت تنظیم‌شده کش می‌شود؛ شکست (جست‌وجو خطا داد) هرگز کش نمی‌شود تا دفعهٔ بعد دوباره امتحان شود. */

async function current(deps: AppDeps, check: SeoCheck, at: number) {
  const days = Number(await readSetting(deps.db, check.facts?.referringHosts ? "discovery.offpageCacheDays" : "discovery.offpageEmptyDays"));
  return !check.facts?.coverage?.partial && Date.now() - at < days * 86_400_000;
}
// Limit concurrent reads of a single publisher across independent domain tasks.
const publishers = new Map<string, Set<() => void>>();
async function readPublisher<T>(host: string, fetch: () => Promise<T>, signal?: AbortSignal) {
  while (publishers.has(host)) {
    signal?.throwIfAborted();
    await new Promise<void>(resolve => publishers.get(host)!.add(resolve));
  }
  signal?.throwIfAborted();
  const waiting = new Set<() => void>();
  publishers.set(host, waiting);
  try { return await fetch(); }
  finally {
    publishers.delete(host);
    for (const resume of waiting) resume();
  }
}

export function publicationKey(url: string) {
  const u = new URL(url);
  u.hash = "";
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|gclid$|fbclid$|srsltid$)/i.test(k)) u.searchParams.delete(k);
  u.searchParams.sort();
  return u.href;
}
/** کش حافظه برای خطای موقت جست‌وجو (فاز ۵)؛ در DB ذخیره نمی‌شود */
const ERROR_TTL = 10 * 60 * 1000;
const QUERY_HIT_TTL = 10 * 60 * 1000;
const MAX_PAGES = 8;
const SEARCH_LIMIT = 10;
const RETRY_DELAY_MS = process.env.NODE_ENV === "test" ? 5 : 1500;
const CONCURRENCY = 3;
const CONCURRENCY_PHASE5 = 2;
/** بودجهٔ زمانی کل مرحلهٔ رپورتاژ در یک کشف؛ دامنه‌ای که نرسید «بررسی نشد» می‌ماند و کش نمی‌شود */
const STAGE_BUDGET_MS = 90_000;

export type SeoStatus = "ok" | "no_search" | "error";
export interface SeoCheck { facts: SeoFacts | null; status: SeoStatus; /** دلیل فارسی وقتی status ok نیست */ reason?: string; /** خطای موقت شبکه/Serper؛ به DB کش نمی‌شود */ transient?: boolean }

export type AnalyzeLinkOpts = { serpTitle?: string; strictPageSignals?: boolean };

const cache = new Map<string, { at: number; check: SeoCheck }>();
const errorCache = new Map<string, { at: number; reason: string }>();
const queryHitCache = new Map<string, { at: number; hits: WebHit[] }>();
export const clearSeoCache = () => { cache.clear(); errorCache.clear(); queryHitCache.clear(); };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * جست‌وجو با زنجیرهٔ پشتیبان: اول جست‌وجوی رسمی (SerpAPI/گوگل) اگر کلیدش تنظیم است، بعد agent-reach (Exa).
 * اگر یکی خطا داد یا متوقف بود (مثلاً «exa is temporarily paused») همان پرسش با بعدی امتحان می‌شود؛ هر پرسش یک بار دوباره هم تلاش می‌کند.
 * `ok` = چند پرسش واقعاً پاسخ دادند.
 */
type SearchResult = { hits: WebHit[]; ok: number; lastError?: string };

async function searchHits(deps: AppDeps, queries: string[], signal?: AbortSignal, phase5 = false, meta: SeoActivityMeta = {}): Promise<SearchResult | "no_search"> {
  const provider = String(await readSetting(deps.db, "discovery.webSearchProvider"));
  const reach = (await readSetting(deps.db, "reach.enabled")) === true;
  const hasKey = provider !== "none" && !!(await readSecret(deps, "discovery.webSearchKey"));
  if (!hasKey && !reach) return "no_search";
  const engines: ((q: string) => Promise<WebHit[]>)[] = [];
  const purpose = meta.purpose ?? "seo";
  if (hasKey) engines.push(async (q) => (await rawWebSearch(deps, q, signal, { purpose, page: meta.page, reviewKey: meta.reviewKey, jobId: meta.jobId, requestId: meta.requestId, searchDedupe: meta.searchDedupe })).hits);
  if (reach && !meta.page) engines.push(async (q) => (await reachSearchGated(deps, q, SEARCH_LIMIT, { purpose, jobId: meta.jobId, requestId: meta.requestId })).filter((i) => i.url).map((i) => ({ link: i.url!, title: i.title ?? "" })));
  const out: WebHit[] = [];
  let ok = 0;
  let lastError = "";
  const runQuery = async (q: string) => {
    if (phase5) {
      const cached = queryHitCache.get(q);
      if (!meta.refresh && cached && Date.now() - cached.at < QUERY_HIT_TTL) { out.push(...cached.hits); ok++; return; }
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      for (const engine of engines) {
        if (signal?.aborted) return;
        try {
          const hits = await engine(q);
          out.push(...hits);
          if (phase5 && !meta.page) queryHitCache.set(q, { at: Date.now(), hits });
          if (queryHitCache.size > 200) queryHitCache.delete(queryHitCache.keys().next().value!);
          ok++;
          return;
        } catch (e) {
          lastError = e instanceof Error ? e.message : String(e);
        }
      }
      if (meta.purpose === "discovery_backlink") break; // HTTP retries are budgeted in rawWebSearch
      if (attempt === 0) await sleep(RETRY_DELAY_MS);
    }
  };
  if (phase5) {
    for (const q of queries) { if (signal?.aborted) break; await runQuery(q); }
  } else {
    await Promise.all(queries.map(runQuery));
  }
  return { hits: out, ok, lastError: lastError || undefined };
}

/** نمرهٔ Open PageRank چند دامنه در یک درخواست (تا ۱۰۰)؛ بدون کلید یا با خطا، نقشهٔ خالی. */
async function openPageRank(
  deps: AppDeps,
  domains: string[],
  signal?: AbortSignal,
  jobId?: number | null,
  registry?: SeoToolRegistryState,
): Promise<Map<string, number>> {
  const reg = registry ?? (await loadSeoToolRegistry(deps));
  if (!shouldRunOpenPageRank(reg)) return new Map();
  const hasKey = !!(await readSecret(deps, "seo.openPageRankKey"));
  if (!hasKey) return new Map();
  try {
    return await openPageRankGated(deps, domains, signal, jobId);
  } catch {
    return new Map();
  }
}

/** Reuse verified discovery samples without issuing another paid web search. */
export async function analyzeStoredOffpage(
  deps: AppDeps, domain: string, evidence: SeoFacts | null | undefined,
  registry: SeoToolRegistryState, signal?: AbortSignal, jobId?: number,
): Promise<SeoFacts> {
  const samples = evidence?.samples ?? [];
  const result: SeoFacts = { ...evidence, seoEvidence: buildSeoEvidence(samples, []), offpageBuckets: bucketOffpageEvidence(samples, []) };
  const opr = await openPageRank(deps, [domain], signal, jobId, registry);
  if (opr.has(domain)) result.opr = opr.get(domain)!;
  await enrichSeoFactsOffpageBatch(deps, [domain], (_, patch) => Object.assign(result, patch), registry, signal, { skipOps: true });
  if (result.referringHosts == null && !samples.length && result.opr == null && result.ahrefsDr == null) {
    throw new Error("ابزار اعتبار دامنه پاسخی نداد و شواهد ذخیره‌شده‌ای موجود نیست.");
  }
  return result;
}

/** تحلیل یک صفحهٔ لینک‌دهنده (خالص: برای تست جدا از شبکه) */
export function analyzeLinkingPage(
  html: string, pageUrl: string, domain: string,
  serpTitleOrOpts: string | AnalyzeLinkOpts = "",
) {
  let serpTitle = "";
  let strict = false;
  if (typeof serpTitleOrOpts === "string") serpTitle = serpTitleOrOpts;
  else { serpTitle = serpTitleOrOpts.serpTitle ?? ""; strict = !!serpTitleOrOpts.strictPageSignals; }
  const $ = load(html);
  const title = $("title").first().text().trim() || null;
  $("script,style,noscript,template,nav,footer,aside,body > header,[hidden],[aria-hidden=true],[role=navigation],[role=contentinfo],.sidebar,.related-posts,.comments,#comments").remove();
  const articles = $("article");
  const main = articles.length === 1 ? articles : $("main").length ? $("main").first() : $("body");
  const heading = main.find("h1").first().text().trim() || null;
  const fullText = main.text().replace(/\s+/g, " ").trim();
  const articleText = fullText.length > 3000 ? fullText.slice(0, 2200) + " " + fullText.slice(-799) : fullText;
  let base = pageUrl;
  try { base = new URL($("base[href]").first().attr("href") || pageUrl, pageUrl).href; } catch { /* use page URL */ }
  const links = main.find("a[href]").slice(0, 2000).toArray().flatMap((node) => {
    const el = $(node);
    const href = el.attr("href")?.trim();
    if (!href || href.length > 2048 || href.startsWith("#")) return [];
    try {
      return [{ href: new URL(href, base).href, label: el.text().trim() || el.find("img").first().attr("alt") || "", rel: el.attr("rel") ?? null }];
    } catch { return []; }
  });
  const ev = extractLinkEvidenceFromMain({
    mainHtml: html, // keep JSON-LD and publication metadata for date extraction
    pageUrl,
    targetDomain: domain,
    pageTitle: title,
    pageHeading: heading,
    serpTitle,
    strictPageSignals: strict,
    articleText,
    links,
  });
  return {
    linked: ev.linked,
    rel: ev.rel,
    reportage: ev.reportage,
    backlink: ev.backlink,
    targetUrl: ev.targetUrl,
    anchorText: ev.anchorText,
    articleTitle: ev.articleTitle,
    publicationDate: ev.publicationDate,
    publicationDateSource: ev.publicationDateSource,
    advertorialKind: ev.advertorialKind,
  };
}

function buildSeoEvidence(samples: NonNullable<SeoFacts["samples"]>, inferred: string[]): SeoFacts["seoEvidence"] {
  const documentedNotes = samples.filter((s) => s.documented).map((s) => {
    const act = s.activity === "reportage" ? "رپورتاژ تأییدشده" : "بک‌لینک";
    const media = s.mediaType && s.mediaType !== "unknown" ? ` (${s.mediaType})` : "";
    return `${s.host}${media}: ${act} — ${s.url}`;
  });
  const inferredNotes = inferred.filter(Boolean);
  if (!documentedNotes.length && !inferredNotes.length) return undefined;
  return { documentedNotes, inferredNotes };
}

/**
 * بررسی یک دامنه. `ok` فقط وقتی که واقعاً چند جست‌وجو پاسخ دادند؛ در غیر این‌صورت `error` (کش نمی‌شود) یا `no_search`.
 * facts تهی همراه status غیر ok است؛ معیار در امتیاز نمی‌آید و دلیلش در `reason` هست.
 */
/** فقط کش معتبر (حافظه + DB)؛ بدون تماس خارجی. */
export async function peekSeoCache(deps: AppDeps, rawDomain: string | null): Promise<SeoCheck | null> {
  const domain = rawDomain ? normalizeDomain(rawDomain) : null;
  if (!domain) return null;
  const hit = cache.get(domain);
  if (hit && await current(deps, hit.check, hit.at)) return hit.check;
  try {
    const [row] = await deps.db.select().from(seoChecks).where(eq(seoChecks.domain, domain)).limit(1);
    if (row?.facts && await current(deps, { facts: row.facts, status: "ok" }, row.checkedAt.getTime())) {
      const check: SeoCheck = { facts: row.facts, status: "ok" };
      cache.set(domain, { at: row.checkedAt.getTime(), check });
      return check;
    }
  } catch { /* optional */ }
  return null;
}

export type SeoActivityMeta = Pick<SearchMeta, "jobId" | "requestId" | "searchDedupe" | "purpose"> & { registry?: SeoToolRegistryState; refresh?: boolean; deep?: boolean; reviewKey?: string; page?: number };

export async function checkSeoActivity(deps: AppDeps, rawDomain: string | null, brand: string, signal?: AbortSignal, phase5 = false, meta: SeoActivityMeta = {}): Promise<SeoCheck> {
  const domain = rawDomain ? normalizeDomain(rawDomain) : null;
  if (!domain) return { facts: null, status: "error", reason: "دامنه نامعتبر است" };
  const registry = meta.registry ?? (await loadSeoToolRegistry(deps));
  const cachedOnly = meta.refresh ? null : await peekSeoCache(deps, domain);
  const initial = meta.purpose === "discovery_backlink";
  if (cachedOnly && (!initial || cachedOnly.facts?.coverage && cachedOnly.facts.referringHosts != null)) return cachedOnly;
  if (phase5 && !meta.refresh && !initial) {
    const err = errorCache.get(domain);
    if (err && Date.now() - err.at < ERROR_TTL) {
      return { facts: null, status: "error", reason: "جست‌وجوی وب موقتاً در دسترس نبود (کش کوتاه‌مدت)", transient: true };
    }
    if (err) errorCache.delete(domain);
  }
  const name = brand.replace(/["']/g, "").trim().slice(0, 60);
  const label = domain.split(".")[0];
  const runSerper = shouldRunSerperLinkSearch(registry);
  if (!runSerper && !initial) {
    const oprMap = await openPageRank(deps, [domain], signal, meta.jobId, registry);
    const domainOpr = oprMap.get(domain) ?? null;
    const facts: SeoFacts = { opr: domainOpr };
    const check: SeoCheck = { facts, status: "ok" };
    cache.set(domain, { at: Date.now(), check });
    try {
      await deps.db.insert(seoChecks).values({ domain, facts, checkedAt: new Date() })
        .onConflictDoUpdate({ target: seoChecks.domain, set: { facts, checkedAt: new Date() } });
    } catch { /* optional */ }
    return check;
  }

  const queries = planInitialOffpageQueries(domain, name || label);
  const adaptiveState = phase5 ? createOffpageAdaptiveState() : null;
  const usedQueries = new Set(queries);
  let attempted = queries.length;
  let found = await searchHits(deps, queries, signal, phase5, meta);
  if (found === "no_search") {
    return { facts: null, status: "no_search", reason: "جست‌وجوی وب در تنظیمات فعال نیست" };
  }
  if (phase5 && adaptiveState && found.ok) {
    recordOffpageHits(adaptiveState, found.hits);
    const budget = { maxQueries: queries.length + 4, queriesUsed: queries.length, minYieldPerQuery: 1 };
    const supplemental = planSupplementalOffpageQueries(domain, name || label);
    while (meta.deep || !shouldStopAdaptiveOffpage(budget, adaptiveState, adaptiveState.seenHosts.size)) {
      const q = nextAdaptiveQuery(domain, name, supplemental, usedQueries);
      if (!q) break;
      usedQueries.add(q);
      budget.queriesUsed++;
      attempted++;
      const extra = await searchHits(deps, [q], signal, phase5, meta);
      if (extra === "no_search" || !extra.ok) break;
      recordOffpageHits(adaptiveState, extra.hits);
      found = { hits: [...found.hits, ...extra.hits], ok: found.ok + extra.ok, lastError: extra.lastError ?? found.lastError };
    }
  }
  if (meta.deep && found.ok && !signal?.aborted && await readSetting(deps.db, "discovery.webSearchProvider") !== "none") {
    attempted += queries.length;
    const more = await searchHits(deps, queries, signal, true, { ...meta, page: 2 });
    if (more !== "no_search") found = { ...found, hits: [...found.hits, ...more.hits], ok: found.ok + more.ok };
  }
  if (!found.ok || (!found.hits.length && found.ok < queries.length)) {
    const base = /اعتبار|بودجه|تعرفه|سقف/.test(found.lastError ?? "") ? "سقف هزینه، تعرفه یا اعتبار جست‌وجو را بررسی کنید"
      : !found.ok ? "جست‌وجو خطا داد" : "جست‌وجو نتیجه‌ای نداد";
    const transient = phase5 && !!found.lastError && isTransientSearchError(found.lastError);
    if (transient) {
      errorCache.set(domain, { at: Date.now(), reason: found.lastError! });
      if (errorCache.size > 300) errorCache.delete(errorCache.keys().next().value!);
      return { facts: null, status: "error", reason: "جست‌وجوی وب موقتاً در دسترس نبود", transient: true };
    }
    return { facts: null, status: "error", reason: base };
  }

  // Give each publisher a turn before trying alternate pages from the same site.
  const byHost = new Map<string, WebHit[]>();
  const seenPages = new Set<string>();
  for (const h of found.hits) {
    const host = editorialHost(h.link, domain);
    if (!host) continue;
    const key = publicationKey(h.link);
    if (seenPages.has(key)) continue;
    seenPages.add(key);
    const group = byHost.get(host) ?? [];
    group.push(h);
    byHost.set(host, group);
  }
  const baseLimit = Number(await readSetting(deps.db, "discovery.offpagePages"));
  const limit = meta.deep ? Math.max(baseLimit, Number(await readSetting(deps.db, "discovery.offpageDeepPages"))) : phase5 ? baseLimit : MAX_PAGES;
  const pageEntries = [...byHost.values()].flatMap((group) => group.map((hit, rank) => ({ hit, rank })))
    .sort((a, b) => a.rank - b.rank).slice(0, limit);
  const seenFinal = new Set<string>(), verified = new Set<string>(), ads = new Set<string>();
  let failedReads = 0, readable = 0;
  const samples: NonNullable<SeoFacts["samples"]> = [];
  const followedHosts: string[] = [];
  const inferred: string[] = [];
  let referring = 0, reportage = 0, followed = 0;
  for (const { hit: h } of pageEntries) {
    if (signal?.aborted) break;
    let host = editorialHost(h.link, domain)!;

    try {
      const read = () => readPublisher(host, () => safeFetch(h.link, { timeoutMs: 8000, maxBytes: 600_000, accept: "text/html", signal }), signal);
      let page = await read().catch(() => null);
      // Retry just this publisher page, without replaying successful pages or paid searches.
      for (let retry = 0; initial && retry < 2 && !signal?.aborted; retry++) {
        if (page && page.status < 500 && page.status !== 408 && page.status !== 429
          && !(page.status === 200 && !page.text.trim())) break;
        await sleep(RETRY_DELAY_MS * (2 ** retry));
        if (signal?.aborted) break;
        page = await read().catch(() => null);
      }
      if (!page) { failedReads++; continue; }
      const finalHost = editorialHost(page.url, domain);
      if (!finalHost || seenFinal.has(publicationKey(page.url))) continue;
      host = finalHost;
      if (page.status !== 200 || !page.text.trim() || (page.contentType && !/html|text\/plain/i.test(page.contentType))) {
        failedReads++;
        if (phase5) inferred.push(`صفحهٔ ${host} پاسخ ${page.status} داد؛ در نتایج جست‌وجو بود`);
        continue;
      }
      seenFinal.add(publicationKey(page.url));
      readable++;
      const a = phase5
        ? analyzeLinkingPage(page.text, page.url, domain, { serpTitle: h.title, strictPageSignals: true })
        : analyzeLinkingPage(page.text, page.url, domain, h.title);
      if (!a.linked) {
        if (phase5) inferred.push(`در ${host} لینک به دامنه در متن اصلی تأیید نشد (عنوان جست‌وجو: ${h.title.slice(0, 80)})`);
        continue;
      }
      verified.add(host);
      referring = verified.size;
      if (a.rel === "followed" && !followedHosts.includes(host)) { followed++; followedHosts.push(host); }
      if (a.reportage) ads.add(host);
      reportage = ads.size;
      {
        const verifiedAt = new Date().toISOString();
        const { title: pageTitle } = pageHeadings(page.text);
        let safeTarget: string | undefined;
        if (a.targetUrl) {
          try { safeTarget = sanitizeEvidenceUrl(new URL(a.targetUrl, page.url).href); } catch { safeTarget = undefined; }
        }
        const row: NonNullable<SeoFacts["samples"]>[0] = {
          host,
          url: sanitizeEvidenceUrl(publicationKey(page.url)),
          type: a.reportage ? "reportage" : "link",
          rel: a.rel,
          targetUrl: safeTarget,
          anchorText: a.anchorText ?? undefined,
          articleTitle: a.articleTitle ?? pageTitle ?? undefined,
          publicationDate: a.publicationDate ?? undefined,
          publicationDateSource: a.publicationDateSource ?? undefined,
          verifiedAt,
          liveBacklinkVerified: true,
          advertorialKind: a.advertorialKind,
        };
        row.mediaType = inferMediaType(page.url, pageTitle ?? "");
        row.activity = a.reportage ? "reportage" : "backlink";
        row.documented = true;
        samples.push(row);
      }
    } catch {
      failedReads++;
      if (phase5) inferred.push(`خواندن صفحهٔ ${host} ناموفق بود`);
    }
  }
  if (signal?.aborted || (!readable && failedReads)) {
    return { facts: null, status: "error", transient: true, reason: signal?.aborted
      ? "بررسی صفحه‌های لینک‌دهنده متوقف شد" : "برخی صفحه‌های لینک‌دهنده قابل خواندن نبودند" };
  }
  if (phase5 && !pageEntries.length && found.hits.length) {
    inferred.push("نتیجهٔ جست‌وجو بود ولی میزبان ویرایشی معتبر برای بررسی نماند");
  }
  const opr = initial ? new Map<string, number>() : await openPageRank(deps, [domain, ...followedHosts], signal, meta.jobId, registry);
  const linkOprs = followedHosts.map((x) => opr.get(x)).filter((x): x is number => x != null);
  const domainOpr = opr.get(domain);
  if (phase5 && domainOpr != null) inferred.push(`OPR دامنه (تخمین اعتبار): ${domainOpr}`);
  if (phase5 && linkOprs.length) inferred.push(`میانگین OPR لینک‌دهنده‌های دنبال‌شونده: ${Math.round((linkOprs.reduce((x, y) => x + y, 0) / linkOprs.length) * 10) / 10}`);
  const facts: SeoFacts = {
    coverage: { at: new Date().toISOString(), queries: attempted, successful: found.ok, pages: readable,
      failed: failedReads, partial: !!failedReads || found.ok < attempted, deep: !!meta.deep, truncated: seenPages.size > limit },
    referringHosts: referring, reportageHosts: reportage, followedHosts: followed, opr: domainOpr ?? null,
    ...(linkOprs.length ? { linkingOpr: Math.round((linkOprs.reduce((a, b) => a + b, 0) / linkOprs.length) * 10) / 10 } : {}),
    samples,
    ...(phase5 ? {
      seoEvidence: buildSeoEvidence(samples, inferred),
      offpageBuckets: bucketOffpageEvidence(samples, inferred),
    } : {}),
  };
  const check: SeoCheck = { facts, status: "ok" };
  if (signal?.aborted || facts.coverage?.partial) return check;
  cache.set(domain, { at: Date.now(), check });
  try {
    await deps.db.insert(seoChecks).values({ domain, facts, checkedAt: new Date() })
      .onConflictDoUpdate({ target: seoChecks.domain, set: { facts, checkedAt: new Date() } });
  } catch { /* کش اختیاری است */ }
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  return check;
}

export interface SeoRunResult {
  total: number;
  ok: number;
  withSignal: number;
  budgetSkipped: number;
  cancelled: number;
  /** خطای سرویس / جست‌وجو (نه بودجهٔ صف) */
  failed: { domain: string; reason: string }[];
  noSearch: boolean;
  /** از کش معتبر بدون تماس خارجی */
  cacheHits: number;
}

/**
 * برای N کاندید برتر (تنظیم seo.checkTop؛ ۰ = خاموش) با حداکثر ۳ بررسی هم‌زمان و بودجهٔ زمانی کل مرحله اجرا می‌شود و facts.seo را پر می‌کند.
 * شکست‌ها شمرده و با دلیل برگردانده می‌شوند تا مرحله صادقانه گزارش بدهد.
 */
type SeoFactItem = {
  persist?: () => Promise<void>;
  domain: string | null;
  name: string;
  set: (s: SeoFacts) => void;
  fail?: (reason: string) => void;
  setStatus?: (s: SeoActivityStatus) => void;
};

function applySeoActivityStatus(it: SeoFactItem, status: SeoActivityStatus, facts?: SeoFacts | null) {
  it.setStatus?.(status);
  if (facts) it.set(facts);
}

function activityStatusFromCheck(r: SeoCheck, facts: SeoFacts | null | undefined): SeoActivityStatus {
  if (r.status === "ok" && facts) {
    const n = facts.referringHosts ?? 0;
    const rph = facts.reportageHosts ?? 0;
    const samples = facts.samples?.length ?? 0;
    return n || rph || samples ? "completed_with_evidence" : "completed_no_evidence";
  }
  if (r.transient) return "failed";
  return "failed";
}

export type SeoAttachMeta = Pick<SearchMeta, "jobId" | "requestId" | "searchDedupe" | "purpose"> & { phase5?: boolean; stageBudgetMs?: number; registry?: SeoToolRegistryState; refresh?: boolean; deep?: boolean; reviewKey?: string; page?: number };

export async function attachSeoFacts(deps: AppDeps, items: SeoFactItem[], signal?: AbortSignal, onProgress?: (done: number, total: number) => void, meta: SeoAttachMeta = {}): Promise<SeoRunResult> {
  const phase5 = meta.phase5 ?? (await readSetting(deps.db, "discovery.seoPhase5")) === true;
  const registry = meta.registry ?? (await loadSeoToolRegistry(deps));
  const runMeta = { ...meta, registry };
  const appliedFacts = new Map<string, { it: SeoFactItem; facts: SeoFacts }>();
  const res: SeoRunResult = { total: items.length, ok: 0, withSignal: 0, budgetSkipped: 0, cancelled: 0, failed: [], noSearch: false, cacheHits: 0 };
  if (!items.length) return res;

  type Row = { it: SeoFactItem; order: number; cached: SeoCheck | null };
  const rows: Row[] = await Promise.all(items.map(async (it, order) => ({
    it,
    order,
    cached: meta.refresh ? null : await peekSeoCache(deps, it.domain),
  })));
  rows.sort((a, b) => {
    const ac = a.cached?.status === "ok" ? 0 : 1;
    const bc = b.cached?.status === "ok" ? 0 : 1;
    if (ac !== bc) return ac - bc;
    return a.order - b.order;
  });

  const stageBudgetMs = meta.stageBudgetMs ?? STAGE_BUDGET_MS;
  // Every saved smart-discovery domain gets a turn, subject to job cancellation.
  const budget = meta.purpose === "discovery_backlink" ? new AbortController().signal : AbortSignal.timeout(stageBudgetMs);
  const sig = signal ? AbortSignal.any([signal, budget]) : budget;
  let next = 0;
  let done = 0;
  const workers = phase5 ? CONCURRENCY_PHASE5 : CONCURRENCY;
  onProgress?.(0, rows.length);

  const finishCached = (row: Row) => {
    const c = row.cached!;
    const facts = c.facts;
    if (c.status === "ok" && facts) {
      applySeoActivityStatus(row.it, activityStatusFromCheck(c, facts), facts);
      res.ok++;
      res.cacheHits++;
      if (facts.referringHosts || facts.reportageHosts) res.withSignal++;
    }
  };

  const worker = async () => {
    while (next < rows.length) {
      const row = rows[next++];
      const it = row.it;
      const label = it.domain ?? it.name;
      const finish = async () => {
        if (it.persist) {
          try { await it.persist(); }
          catch (err) { console.error("SEO checkpoint", label, err); } // final rescore retries the write
        }
        onProgress?.(++done, rows.length);
      };
      it.setStatus?.("queued");

      if (row.cached?.status === "ok" && row.cached.facts && (meta.purpose !== "discovery_backlink" || row.cached.facts.coverage && row.cached.facts.referringHosts != null)) {
        finishCached(row);
        const dom = it.domain ? normalizeDomain(it.domain) : null;
        if (dom) appliedFacts.set(dom, { it, facts: row.cached.facts });
        await finish();
        continue;
      }

      if (signal?.aborted) {
        res.cancelled++;
        it.setStatus?.("cancelled");
        it.fail?.("کشف لغو شد");
        await finish();
        continue;
      }

      if (budget.aborted) {
        res.budgetSkipped++;
        it.setStatus?.("budget_skipped");
        it.fail?.("بودجهٔ زمانی مرحله تمام شد؛ با امتیازدهی دوباره (پس از تأیید) یا بررسی دامنه در نیاز دیگر");
        await finish();
        continue;
      }

      const r = await checkSeoActivity(deps, it.domain, it.name, sig, phase5, runMeta)
        .catch((): SeoCheck => ({ status: "error", facts: null, reason: "خطای بررسی دامنه" }));
      if (sig.aborted && r.status !== "ok") {
        if (signal?.aborted) res.cancelled++;
        else res.budgetSkipped++;
        it.setStatus?.(signal?.aborted ? "cancelled" : "budget_skipped");
        it.fail?.(signal?.aborted ? "کشف لغو شد" : "مهلت بررسی بک‌لینک تمام شد");
      } else if (r.status === "ok" && r.facts) {
        applySeoActivityStatus(it, activityStatusFromCheck(r, r.facts), r.facts);
        const dom = it.domain ? normalizeDomain(it.domain) : null;
        if (dom) appliedFacts.set(dom, { it, facts: r.facts });
        res.ok++;
        if (r.facts.referringHosts || r.facts.reportageHosts) res.withSignal++;
      } else if (r.status === "no_search") {
        res.noSearch = true;
        it.setStatus?.("failed");
        it.fail?.(r.reason ?? "جست‌وجوی وب فعال نیست");
      } else {
        it.setStatus?.("failed");
        res.failed.push({ domain: label, reason: r.reason ?? "بررسی ناموفق بود" });
        it.fail?.(r.transient ? (r.reason ?? "جست‌وجوی وب موقتاً در دسترس نبود") : `${r.reason ?? "ناموفق"}؛ دفعهٔ بعد دوباره امتحان می‌شود`);
      }
      await finish();
    }
  };

  await Promise.all(Array.from({ length: Math.min(workers, rows.length) }, worker));

  if (appliedFacts.size && meta.purpose !== "discovery_backlink") {
    await enrichSeoFactsOffpageBatch(
      deps,
      [...appliedFacts.keys()],
      (d, patch) => {
        const row = appliedFacts.get(d);
        if (!row) return;
        const merged = { ...row.facts, ...patch };
        row.it.set(merged);
        appliedFacts.set(d, { ...row, facts: merged });
      },
      registry,
      signal,
      { phase5 },
    );
  }

  return res;
}
