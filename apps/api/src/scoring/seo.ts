import { withOffpageSearchSlot } from "../discovery/offpage-capacity";
import { publisherLeads } from "./publisher-leads";
import {
  extractLinkEvidenceFromMain,
  inferMediaType,
  editorialHost,
  isTransientSearchError,
  normalizeDomain,
  offpageCoverageIsMateriallyIncomplete,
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
  offpageScanLimits,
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
import { runAuthorityProvidersBatch } from "../seo-tools/offpage-authority-batch";
import { shouldRunAhrefsDr, shouldRunOpenPageRank, shouldRunSerperLinkSearch } from "../seo-tools/gates";
import { shouldRunOpsBulk } from "../seo-tools/offpage-enrich";
import {
  scoreExternalCompositeFromSeoFacts,
  stampOffpageAnalysisMeta,
  type OffpageProviderRun,
} from "@triboon/shared";
import { isDiscoveryJobBudgetError } from "../discovery/paid-budget-hub";

/* ---------- بررسی بک‌لینک / رپورتاژ یک دامنه ----------
 * وب‌سرچ برای صفحه‌هایی که از دامنه حرف می‌زنند → خواندن «متن اصلی» صفحه (بدون منو/فوتر/سایدبار) و تأیید لینک واقعی (href) با rel →
 * تشخیص رپورتاژ از نشانهٔ قوی در خود صفحه. تجمیع‌گرها و پلتفرم‌ها (ترب، ایمالز، شبکه‌های اجتماعی…) شمرده نمی‌شوند.
 * Open PageRank (اختیاری، رایگان) اعتبار دامنه و لینک‌دهنده‌ها را می‌دهد.
 * فقط نتیجهٔ موفق در دیتابیس ۳۰ روز کش می‌شود؛ شکست (جست‌وجو خطا داد) هرگز کش نمی‌شود تا دفعهٔ بعد دوباره امتحان شود. */

const TTL = 30 * 86_400_000;
/** کش حافظه برای خطای موقت جست‌وجو (فاز ۵)؛ در DB ذخیره نمی‌شود */
const ERROR_TTL = 60 * 60 * 1000;
const QUERY_HIT_TTL = 10 * 60 * 1000;
const SEARCH_LIMIT = 10;
const PAGE_READ_CONCURRENCY = 6;

async function mapPool<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      out[idx] = await fn(items[idx]!, idx);
    }
  });
  await Promise.all(workers);
  return out;
}
const RETRY_DELAY_MS = process.env.NODE_ENV === "test" ? 5 : 1500;
const CONCURRENCY = 3;
const CONCURRENCY_PHASE5 = 2;
/** بودجهٔ زمانی کل مرحلهٔ رپورتاژ در یک کشف؛ دامنه‌ای که نرسید «بررسی نشد» می‌ماند و کش نمی‌شود */
const STAGE_BUDGET_MS = 90_000;

export type SeoStatus = "ok" | "no_search" | "error";
export interface SeoCheck { facts: SeoFacts | null; status: SeoStatus; /** دلیل فارسی وقتی status ok نیست */ reason?: string; /** خطای موقت شبکه/Serper؛ به DB کش نمی‌شود */ transient?: boolean }

/** Interleave publishers. A search snippet prioritizes a read, never proves a link. */
export function prioritizePublisherPages(groups: WebHit[][], domain: string) {
  function priority(hit: WebHit) {
    const text = hit.title + " " + (hit.snippet ?? "");
    const nonEditorial = ["directory", "social"].includes(inferMediaType(hit.link, hit.title));
    const disclosure = /ر[یي]?پورتاژ|محتوای حمایت|advertorial|sponsored|\/(?:pr|reportage)\//i.test(text + " " + hit.link);
    return (nonEditorial ? -5 : 0) + (text.toLowerCase().includes(domain) ? 2 : 0) + (disclosure ? 3 : 0);
  }
  return groups.flatMap(group => group.map(hit => ({ hit, priority: priority(hit) }))
    .sort((a,b) => b.priority - a.priority).map((page, rank) => ({ ...page, rank })))
    .sort((a,b) => a.rank - b.rank || b.priority - a.priority);
}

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
type SearchResult = { held?: boolean; hits: WebHit[]; ok: number; lastError?: string };

async function searchHits(deps: AppDeps, queries: string[], signal?: AbortSignal, phase5 = false, meta: SeoActivityMeta = {}): Promise<SearchResult | "no_search"> {
  const provider = String(await readSetting(deps.db, "discovery.webSearchProvider"));
  const reach = (await readSetting(deps.db, "reach.enabled")) === true;
  const hasKey = provider !== "none" && !!(await readSecret(deps, "discovery.webSearchKey"));
  if (!hasKey && !reach) return "no_search";
  const engines: ((q: string) => Promise<WebHit[]>)[] = [];
  const purpose = meta.purpose ?? "seo";
  if (hasKey) engines.push(async (q) => (await rawWebSearch(deps, q, signal, { purpose, jobId: meta.jobId, requestId: meta.requestId, searchDedupe: meta.searchDedupe, reviewKey: meta.refresh ? meta.reviewKey : undefined })).hits);
  if (reach) engines.push(async (q) => (await reachSearchGated(deps, q, SEARCH_LIMIT, { purpose, jobId: meta.jobId, requestId: meta.requestId })).filter((i) => i.url).map((i) => ({ link: i.url!, title: i.title ?? "" })));
  const ordered: WebHit[][] = [];
  let ok = 0;
  let anyHeld = false;
  let lastError = "";
  const runQuery = async (q: string, index: number) => {
    if (phase5 && !meta.refresh) {
      const cached = queryHitCache.get(provider + "|" + reach + "|" + q);
      if (cached && Date.now() - cached.at < QUERY_HIT_TTL) { ordered[index] = cached.hits; ok++; return; }
    }
    // rawWebSearch already handles safe retries after dispatch. Do not wait on
    // the same reservation again, but still allow independent fallback engines.
    let held = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      for (const engine of engines) {
        if (held && engine === engines[0]) continue;
        if (signal?.aborted) return;
        try {
          const hits = await engine(q);
          ordered[index] = hits;
          if (phase5) queryHitCache.set(provider + "|" + reach + "|" + q, { at: Date.now(), hits });
          if (queryHitCache.size > 200) queryHitCache.delete(queryHitCache.keys().next().value!);
          ok++;
          return;
        } catch (e) {
          if (e instanceof Error && "searchReservationHeld" in e && e.searchReservationHeld) anyHeld = held = true;
          lastError = e instanceof Error ? e.message : String(e);
        }
      }
      if (held && engines.length === 1) return;
      if (attempt === 0) await sleep(RETRY_DELAY_MS);
    }
  };
  // Initial queries are independent. Keep the planner's order for page budgets.
  if (phase5) {
    const slots = await readSetting(deps.db, "discovery.offpageWorkers");
    await mapPool(queries, 2, (q, i) => withOffpageSearchSlot(deps, slots, signal, () => runQuery(q, i)));
  } else {
    await mapPool(queries, 3, runQuery);
  }
  return { hits: ordered.flat(), held: anyHeld, ok, lastError: lastError || undefined };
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
  const result: SeoFacts = {
    ...evidence,
    seoEvidence: buildSeoEvidence(samples, []),
    offpageBuckets: bucketOffpageEvidence(samples, []),
    offpageProviders: {
      ...(evidence?.offpageProviders ?? {}),
      serper_search: evidence?.offpageProviders?.serper_search ? { ...evidence.offpageProviders.serper_search, cached: true } : {
        state: samples.length ? "completed" : "skipped",
        at: new Date().toISOString(),
        cached: true,
        message: samples.length ? "شواهد ذخیره‌شده" : "بدون شواهد لینک",
      },
    },
  };
  const { enrichDomainsThroughOrchestrator } = await import("../seo-tools/offpage-orchestrator");
  await enrichDomainsThroughOrchestrator(deps, [domain], (_, patch) => {
    const providers = { ...result.offpageProviders, ...patch.offpageProviders };
    Object.assign(result, patch, { offpageProviders: providers });
  }, registry, signal, { jobId });
  const composite = scoreExternalCompositeFromSeoFacts(result);
  Object.assign(result, stampOffpageAnalysisMeta({ ...result, offpageCompositeScore: composite }, result.offpageProviders ?? {}));
  if (result.referringHosts == null && !samples.length && result.opr == null && result.ahrefsDr == null && result.opsProfileScore == null) {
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
  const body = main.text().replace(/\s+/g, " ").trim();
  // Publishers often place the disclosure at the very end of a long article.
  const disclosure = body.slice(3000).match(/(?:این (?:مطلب|مقاله|محتوا|خبر)|محتوای این (?:خبر|مطلب)).{0,55}(?:ری?پورتاژ|محتوای حمایت شده)/u);
  const articleText = disclosure ? body.slice(0, 2850) + " " + disclosure[0] : body.slice(0, 3000);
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
/** فقط کش ۳۰روزه (حافظه + DB)؛ بدون تماس خارجی. */
export async function peekSeoCache(deps: AppDeps, rawDomain: string | null): Promise<SeoCheck | null> {
  const domain = rawDomain ? normalizeDomain(rawDomain) : null;
  if (!domain) return null;
  const hit = cache.get(domain);
  if (hit && Date.now() - hit.at < TTL) return hit.check;
  try {
    const [row] = await deps.db.select().from(seoChecks).where(eq(seoChecks.domain, domain)).limit(1);
    if (row?.facts && Date.now() - row.checkedAt.getTime() < TTL) {
      const check: SeoCheck = { facts: row.facts, status: "ok" };
      cache.set(domain, { at: row.checkedAt.getTime(), check });
      return check;
    }
  } catch { /* optional */ }
  return null;
}

type AuthorityResults = Pick<Awaited<ReturnType<typeof runAuthorityProvidersBatch>>, "byDomain">;

async function authorityGroup(deps: AppDeps, domains: string[], registry: SeoToolRegistryState,
  signal: AbortSignal | undefined, jobId: number | null | undefined, phase5: boolean): Promise<AuthorityResults> {
  try {
    return await runAuthorityProvidersBatch(deps, domains, registry, signal, { jobId, phase5 });
  } catch {
    const failed: OffpageProviderRun = { state: "failed", at: new Date().toISOString(), message: "دریافت اعتبار دامنه ناموفق بود" };
    return { byDomain: new Map(domains.map(d => [d, { patch: {}, providers: {
      open_pagerank: failed, ahrefs_dr: failed, openpagescore: failed,
    } }])) };
  }
}

export type SeoActivityMeta = Pick<SearchMeta, "jobId" | "requestId" | "searchDedupe" | "purpose"> & {
  registry?: SeoToolRegistryState; refresh?: boolean; deep?: boolean; reviewKey?: string; page?: number;
  activityHint?: string;
  authorityFor?: (domain: string) => Promise<AuthorityResults>;
  /** فقط لینک/Serper — اعتبار دامنه در flush گروهی worker */
  deferAuthorityBatch?: boolean;
};

export async function checkSeoActivity(deps: AppDeps, rawDomain: string | null, brand: string, signal?: AbortSignal, phase5 = false, meta: SeoActivityMeta = {}): Promise<SeoCheck> {
  const domain = rawDomain ? normalizeDomain(rawDomain) : null;
  if (!domain) return { facts: null, status: "error", reason: "دامنه نامعتبر است" };
  const registry = meta.registry ?? (await loadSeoToolRegistry(deps));
  const authority = () => meta.authorityFor?.(domain) ??
    authorityGroup(deps, [domain], registry, signal, meta.jobId, phase5);
  const cachedOnly = shouldRunSerperLinkSearch(registry) ? await peekSeoCache(deps, domain) : null;
  const initial = meta.purpose === "discovery_backlink";
  if (!meta.refresh && cachedOnly?.facts?.referringHosts != null && (!meta.deep || cachedOnly.facts.coverage?.deep)) {
    if (!registry.customized) return cachedOnly;
    const saved = cachedOnly.facts;
    const base: SeoFacts = { ...saved, opr: null, ahrefsDr: null, opsProfileScore: null,
      offpageProviders: { serper_search: { state: "completed", ...saved.offpageProviders?.serper_search, cached: true } } };
    const auth = meta.deferAuthorityBatch ? undefined :
      (await authority()).byDomain.get(domain);
    return { status: "ok", facts: stampOffpageAnalysisMeta({ ...base, ...auth?.patch }, auth?.providers ?? {}) };
  }
  if (phase5 && !initial && !meta.refresh && !registry.customized && shouldRunSerperLinkSearch(registry)) {
    const err = errorCache.get(domain);
    if (err && Date.now() - err.at < ERROR_TTL) {
      return { facts: null, status: "error", reason: "جست‌وجوی وب موقتاً در دسترس نبود (کش کوتاه‌مدت)", transient: true };
    }
    if (err) errorCache.delete(domain);
  }
  const name = brand.replace(/["']/g, "").trim().slice(0, 60);
  const label = domain.split(".")[0];
  const runSerper = shouldRunSerperLinkSearch(registry);
  const serperSkipped = (r: string): OffpageProviderRun => ({
    state: "skipped", at: new Date().toISOString(), message: r,
  });

  const deferAuthority = meta.deferAuthorityBatch === true;
  const authorityPromise = deferAuthority ? null : authority();

  if (!runSerper) {
    const { byDomain } = deferAuthority
      ? { byDomain: new Map() }
      : await authorityPromise!;
    const auth = byDomain.get(domain) ?? { patch: {}, providers: {} };
    const base: SeoFacts = {
      ...auth.patch,
      offpageProviders: {
        ...auth.providers,
        serper_search: serperSkipped("در مرکز ابزار سئو خاموش است"),
      },
    };
    const facts = stampOffpageAnalysisMeta(
      {
        ...base,
        offpageCompositeScore: scoreExternalCompositeFromSeoFacts(base),
      },
      base.offpageProviders ?? {},
      "جست‌وجوی لینک اجرا نشد؛ فقط اعتبار دامنه",
    );
    const check: SeoCheck = { facts, status: "ok" };
    // Authority-only results cannot replace verified search evidence.
    return check;
  }

  const serperT0 = Date.now();
  const limits = offpageScanLimits(!!meta.deep);
  const queries = planInitialOffpageQueries(domain, name || label);
  const adaptiveState = phase5 ? createOffpageAdaptiveState() : null;
  const usedQueries = new Set(queries);
  let attempted = queries.length;
  let found = await searchHits(deps, queries, signal, phase5, meta);
  if (found === "no_search") {
    const { byDomain } = deferAuthority
      ? { byDomain: new Map() }
      : await authorityPromise!.catch(() => ({ byDomain: new Map() }));
    const auth = byDomain.get(domain);
    if (auth && (auth.patch.opr != null || auth.patch.ahrefsDr != null || auth.patch.opsProfileScore != null)) {
      const facts = stampOffpageAnalysisMeta({
        ...auth.patch,
        offpageProviders: {
          ...auth.providers,
          serper_search: { state: "failed", at: new Date().toISOString(), message: "جست‌وجوی وب فعال نیست" },
        },
        offpageCompositeScore: scoreExternalCompositeFromSeoFacts(auth.patch as SeoFacts),
      }, auth.providers, "جست‌وجو غیرفعال");
      return { facts, status: "no_search", reason: "جست‌وجوی وب در تنظیمات فعال نیست" };
    }
    return { facts: null, status: "no_search", reason: "جست‌وجوی وب در تنظیمات فعال نیست" };
  }
  // Recover a transient outage with one distinct query within the original cap.
  // Never do this for a held charge or a configuration error.
  const recover = !found.ok && !found.held && found.lastError && isTransientSearchError(found.lastError);
  if (phase5 && adaptiveState && (found.ok || recover)) {
    recordOffpageHits(adaptiveState, found.hits);
    const budget = { maxQueries: queries.length + limits.extraQueries, queriesUsed: queries.length, minYieldPerQuery: 1 };
    const supplemental = planSupplementalOffpageQueries(domain, name || label, meta.activityHint, limits.extraQueries);
    if (meta.deep && !signal?.aborted && await shouldRunOpsBulk(deps, registry, phase5)) {
      // A graph edge is only a lead. Require an editorial link on a live page.
      const leads = await publisherLeads(deps, domain, signal).catch(() => []);
      supplemental.unshift(...leads);
    }
    while (!signal?.aborted && !/بودجه|سقف|تعرفه/.test(found.lastError ?? "") && !shouldStopAdaptiveOffpage(budget, adaptiveState, adaptiveState.seenHosts.size)) {
      // With no dry streak one more query cannot trigger the two-strike stop.
      // Keep the worker semaphore and apply results in planner order.
      const batch: string[] = [];
      const width = adaptiveState.consecutiveLowYield === 0 ? 2 : 1;
      while (batch.length < width && budget.queriesUsed < budget.maxQueries) {
        const q = nextAdaptiveQuery(domain, name, supplemental, usedQueries);
        if (!q) break;
        usedQueries.add(q);
        batch.push(q);
        budget.queriesUsed++;
        attempted++;
      }
      if (!batch.length) break;
      const results = await Promise.all(batch.map(q => searchHits(deps, [q], signal, phase5, meta)));
      for (const extra of results) {
        if (extra === "no_search") continue;
        if (extra.ok) {
          recordOffpageHits(adaptiveState, extra.hits);
          found.hits.push(...extra.hits);
          found.ok += extra.ok;
        }
        if (extra.lastError && !/بودجه|سقف|تعرفه/.test(found.lastError ?? "")) found.lastError = extra.lastError;
      }
      if (!found.ok || results.every(extra => extra === "no_search")) break;
    }
  }
  const authorityOnly = async (note: string, successful: number, failed: number): Promise<SeoCheck | undefined> => {
    const authority = (await authorityPromise)?.byDomain.get(domain);
    if (!signal?.aborted && authority && Object.values(authority.providers).some(p => p?.state === "completed")) {
      const providers = { ...authority.providers, serper_search: {
        state: "failed" as const, at: new Date().toISOString(), httpRequests: attempted, message: note,
      } };
      const facts = stampOffpageAnalysisMeta({
        ...authority.patch, offpageProviders: providers,
        coverage: { at: new Date().toISOString(), partial: true, deep: !!meta.deep,
          queries: attempted, successful, pages: 0, failed, truncated: false },
      }, providers, note);
      return { status: "ok", facts };
    }
  };
  if (!found.ok || (!found.hits.length && found.ok < queries.length)) {
    // A failed web search says nothing about the authority providers or link count.
    // The queue defers authority and keeps its own retry policy.
    const partial = await authorityOnly("پوشش جست‌وجوی لینک کافی نبود؛ فقط اطلاعات اعتبار دامنه به‌روز شد.", found.ok, 0);
    if (partial) return partial;
    const base = !found.ok ? "جست‌وجو خطا داد" : "جست‌وجو نتیجه‌ای نداد";
    const detail = found.lastError?.trim() ?? "";
    if (detail && isDiscoveryJobBudgetError(detail)) {
      return { facts: null, status: "error", reason: detail };
    }
    const transient = phase5 && !!found.lastError && isTransientSearchError(found.lastError);
    if (transient) {
      errorCache.set(domain, { at: Date.now(), reason: found.lastError! });
      if (errorCache.size > 300) errorCache.delete(errorCache.keys().next().value!);
      return { facts: null, status: "error", reason: "جست‌وجوی وب موقتاً در دسترس نبود", transient: true };
    }
    return { facts: null, status: "error", reason: detail && !found.ok ? detail : base };
  }

  // Give each publisher a turn before trying alternate pages from the same site.
  const byHost = new Map<string, WebHit[]>();
  const seenPages = new Set<string>();
  // Previously verified publishers may fall out of search. Re-read their
  // pages within the same cap and require a live link again.
  const revisits = (cachedOnly?.facts?.samples ?? []).filter(s => s.verifiedAt && editorialHost(s.url, domain)).slice(0, 3)
    .map(s => ({ link: s.url, title: s.articleTitle ?? "" }));
  const revisitKeys = new Set(revisits.map(h => articleKey(h.link)));
  for (const h of [...revisits, ...found.hits]) {
    const host = editorialHost(h.link, domain);
    if (!host) continue;
    const key = articleKey(h.link);
    if (seenPages.has(key)) continue;
    seenPages.add(key);
    const group = byHost.get(host) ?? [];
    group.push(h);
    byHost.set(host, group);
  }
  const pages = prioritizePublisherPages([...byHost.values()], domain);
  if (revisitKeys.size) pages.sort((a, b) => Number(revisitKeys.has(articleKey(b.hit.link))) - Number(revisitKeys.has(articleKey(a.hit.link))));
  const pageEntries = pages.slice(0, limits.maxPages);
  const hostPlans: { host: string; hits: WebHit[] }[] = [];
  const hostAt = new Map<string, number>();
  for (const { hit } of pageEntries) {
    const host = editorialHost(hit.link, domain);
    if (!host) continue;
    let at = hostAt.get(host);
    if (at == null) {
      at = hostPlans.length;
      hostAt.set(host, at);
      hostPlans.push({ host, hits: [] });
    }
    hostPlans[at]!.hits.push(hit);
  }
  type HostScan = {
    failedReads: number;
    readable: number;
    inferred: string[];
    samples: NonNullable<SeoFacts["samples"]>;
  };
  // Use idle slots for a second read per publisher. Keep original evidence order.
  const readPlans = hostPlans.flatMap(plan => {
    if (plan.hits.length < 2 || (hostPlans.length > PAGE_READ_CONCURRENCY / 2 && plan.hits.length < 4)) return [plan];
    const mid = Math.ceil(plan.hits.length / 2);
    return [{ ...plan, hits: plan.hits.slice(0, mid) }, { ...plan, hits: plan.hits.slice(mid) }];
  });
  const scanned = await mapPool(readPlans, PAGE_READ_CONCURRENCY, async (plan): Promise<HostScan> => {
    const out: HostScan = { failedReads: 0, readable: 0, inferred: [], samples: [] };
    for (const h of plan.hits) {
      if (signal?.aborted) break;
      let host = plan.host;
      try {
        const read = () => {
          const deadline = AbortSignal.timeout(10_000);
          return safeFetch(h.link, { timeoutMs: 8000, maxBytes: 1_200_000, accept: "text/html",
            signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
        };
        let page = await read().catch(() => null);
        if ((initial || meta.deep) && !signal?.aborted && (!page || page.status >= 500 || page.status === 408)) {
          await sleep(RETRY_DELAY_MS);
          if (signal?.aborted) break;
          page = await read().catch(() => null);
        }
        if (!page) { out.failedReads++; continue; }
        const finalHost = editorialHost(page.url, domain);
        if (!finalHost) continue;
        host = finalHost;
        if (page.status !== 200 || !page.text.trim() || (page.contentType && !/html|text\/plain/i.test(page.contentType))) {
          out.failedReads++;
          if (phase5) out.inferred.push(`صفحهٔ ${host} پاسخ ${page.status} داد؛ در نتایج جست‌وجو بود`);
          continue;
        }
        out.readable++;
        const a = phase5
          ? analyzeLinkingPage(page.text, page.url, domain, { serpTitle: h.title, strictPageSignals: true })
          : analyzeLinkingPage(page.text, page.url, domain, h.title);
        if (!a.linked) {
          if (phase5) out.inferred.push(`در ${host} لینک به دامنه در متن اصلی تأیید نشد (عنوان جست‌وجو: ${h.title.slice(0, 80)})`);
          continue;
        }
        const verifiedAt = new Date().toISOString();
        const { title: pageTitle } = pageHeadings(page.text);
        let safeTarget: string | undefined;
        if (a.targetUrl) {
          try { safeTarget = sanitizeEvidenceUrl(new URL(a.targetUrl, page.url).href); } catch { safeTarget = undefined; }
        }
        const row: NonNullable<SeoFacts["samples"]>[number] = {
          host,
          url: sanitizeEvidenceUrl(articleKey(page.url)),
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
        out.samples.push(row);
      } catch {
        out.failedReads++;
        if (phase5) out.inferred.push(`خواندن صفحهٔ ${host} ناموفق بود`);
      }
    }
    return out;
  });
  let failedReads = 0, readable = 0;
  const samples: NonNullable<SeoFacts["samples"]> = [];
  const inferred: string[] = [];
  const verified = new Set<string>();
  for (const row of scanned) {
    failedReads += row.failedReads;
    readable += row.readable;
    inferred.push(...row.inferred);
    for (const sample of row.samples) {
      if (verified.has(sample.url)) continue;
      verified.add(sample.url);
      if (samples.length < limits.maxSamples) samples.push(sample);
    }
  }
  const referring = new Set(samples.map(s => s.host)).size;
  const reportage = new Set(samples.filter(s => s.type === "reportage").map(s => s.host)).size;
  const followedHosts = [...new Set(samples.filter(s => s.rel === "followed").map(s => s.host))];
  const followed = followedHosts.length;
  if (!signal?.aborted && !readable && failedReads) {
    const partial = await authorityOnly("صفحه‌های لینک‌دهنده خوانده نشدند؛ فقط اعتبار دامنه به‌روز شد.", found.ok, failedReads);
    if (partial) return partial;
  }
  if (signal?.aborted || (!readable && failedReads)) {
    return { facts: null, status: "error", transient: true, reason: signal?.aborted
      ? "بررسی صفحه‌های لینک‌دهنده متوقف شد" : "برخی صفحه‌های لینک‌دهنده قابل خواندن نبودند" };
  }
  if (phase5 && !pageEntries.length && found.hits.length) {
    inferred.push("نتیجهٔ جست‌وجو بود ولی میزبان ویرایشی معتبر برای بررسی نماند");
  }
  const authByDomain = deferAuthority ? new Map() : (await authorityPromise!).byDomain;
  const auth = authByDomain.get(domain);
  let domainOpr = auth?.patch.opr ?? null;
  let linkingOpr: number | undefined;
  if (followedHosts.length && shouldRunOpenPageRank(registry)) {
    const linkerScores = await openPageRank(deps, followedHosts, signal, meta.jobId, registry);
    const linkOprs = followedHosts.map((x) => linkerScores.get(x)).filter((x): x is number => x != null);
    if (linkOprs.length) {
      linkingOpr = Math.round((linkOprs.reduce((a, b) => a + b, 0) / linkOprs.length) * 10) / 10;
      if (phase5) inferred.push(`میانگین OPR لینک‌دهنده‌های دنبال‌شونده: ${linkingOpr}`);
    }
  }
  if (phase5 && domainOpr != null) inferred.push(`OPR دامنه (تخمین اعتبار): ${domainOpr}`);
  const coveragePayload = {
    queries: attempted,
    successful: found.ok,
    pages: readable,
    failed: failedReads,
  };
  const coveragePartial = offpageCoverageIsMateriallyIncomplete(coveragePayload)
    || (!referring && !readable && found.hits.length > 0 && !pageEntries.length);
  const serperRun: OffpageProviderRun = {
    state: coveragePartial ? "partial" : "completed",
    at: new Date().toISOString(),
    durationMs: Date.now() - serperT0,
    httpRequests: attempted,
    message: `${found.ok} از ${attempted} جست‌وجو · ${readable} صفحه`,
  };
  const mergedProviders = {
    ...(auth?.providers ?? {}),
    serper_search: serperRun,
  };
  let facts: SeoFacts = {
    ...(auth?.patch ?? {}),
    coverage: {
      at: new Date().toISOString(),
      ...coveragePayload,
      partial: coveragePartial,
      deep: !!meta.deep,
      truncated: pages.length > pageEntries.length,
    },
    referringHosts: referring,
    reportageHosts: reportage,
    followedHosts: followed,
    opr: domainOpr ?? auth?.patch.opr ?? null,
    ...(linkingOpr != null ? { linkingOpr } : {}),
    samples,
    ...(phase5 ? {
      seoEvidence: buildSeoEvidence(samples, inferred),
      offpageBuckets: bucketOffpageEvidence(samples, inferred),
    } : {}),
    offpageProviders: mergedProviders,
  };
  facts = stampOffpageAnalysisMeta(
    { ...facts, offpageCompositeScore: scoreExternalCompositeFromSeoFacts(facts) },
    mergedProviders,
    coveragePartial ? "برخی جست‌وجوها یا صفحات رسانه ناقص بود" : undefined,
  );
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
  /** از کش ۳۰روزه بدون تماس خارجی */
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
    if (facts.offpageProviders?.serper_search?.state === "failed") return "failed";
    const n = facts.referringHosts ?? 0;
    const rph = facts.reportageHosts ?? 0;
    const samples = facts.samples?.length ?? 0;
    return n || rph || samples ? "completed_with_evidence" : "completed_no_evidence";
  }
  if (r.transient) return "failed";
  return "failed";
}

export type SeoAttachMeta = Pick<SearchMeta, "jobId" | "requestId" | "searchDedupe" | "purpose"> & {
  activityHint?: string;
  phase5?: boolean; stageBudgetMs?: number; registry?: SeoToolRegistryState;
  refresh?: boolean; deep?: boolean; reviewKey?: string; page?: number;
  deferAuthorityBatch?: boolean;
};

export async function attachSeoFacts(deps: AppDeps, items: SeoFactItem[], signal?: AbortSignal, onProgress?: (done: number, total: number) => void, meta: SeoAttachMeta = {}): Promise<SeoRunResult> {
  const phase5 = meta.phase5 ?? (await readSetting(deps.db, "discovery.seoPhase5")) === true;
  const registry = meta.registry ?? (await loadSeoToolRegistry(deps));
  const runMeta: SeoActivityMeta = { ...meta, registry };
  const appliedFacts = new Map<string, { it: SeoFactItem; facts: SeoFacts }>();
  const res: SeoRunResult = { total: items.length, ok: 0, withSignal: 0, budgetSkipped: 0, cancelled: 0, failed: [], noSearch: false, cacheHits: 0 };
  if (!items.length) return res;

  type Row = { it: SeoFactItem; order: number; cached: SeoCheck | null };
  const rows: Row[] = await Promise.all(items.map(async (it, order) => ({
    it,
    order,
    cached: meta.refresh || !shouldRunSerperLinkSearch(registry) || registry.customized
      ? null : await peekSeoCache(deps, it.domain),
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
  // Share each authority request across a bounded group. The durable worker
  // owns its own flush and must not issue these requests here as well.
  if (phase5 && registry.customized && !meta.deferAuthorityBatch && rows.length > 1) {
    const domains = [...new Set(rows.map(r => normalizeDomain(r.it.domain)).filter((d): d is string => !!d))];
    const groups = new Map<string, () => Promise<AuthorityResults>>();
    for (let i = 0; i < domains.length; i += 20) {
      const group = domains.slice(i, i + 20);
      let result: Promise<AuthorityResults> | undefined;
      const start = () => result ??= authorityGroup(deps, group, registry, sig, meta.jobId, phase5);
      group.forEach(d => groups.set(d, start));
    }
    runMeta.authorityFor = d => groups.get(d)!();
  }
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

      if (row.cached?.status === "ok" && row.cached.facts && (!meta.deep || row.cached.facts.coverage?.deep) && (meta.purpose !== "discovery_backlink" || row.cached.facts.referringHosts != null)) {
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

      const r = await checkSeoActivity(deps, it.domain, it.name, sig, phase5, {
        ...runMeta,
        deferAuthorityBatch: meta.deferAuthorityBatch,
      })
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

  if (appliedFacts.size && !meta.deferAuthorityBatch) {
    const wantOps = await shouldRunOpsBulk(deps, registry, phase5);
    const wantDr = shouldRunAhrefsDr(registry);
    const authorityKeys = [...appliedFacts.keys()].filter((d) => {
      const f = appliedFacts.get(d)!.facts;
      const p = f.offpageProviders;
      const settled = (id: keyof NonNullable<typeof p>) => {
        const st = p?.[id]?.state;
        return st === "completed" || st === "skipped" || st === "partial" || st === "failed";
      };
      if (wantDr && f.ahrefsDr == null && !settled("ahrefs_dr")) return true;
      if (wantOps && f.opsProfileScore == null && !settled("openpagescore")) return true;
      if (f.opr == null && !settled("open_pagerank")) return true;
      return false;
    });
    if (authorityKeys.length) {
      await enrichSeoFactsOffpageBatch(
        deps,
        authorityKeys,
        (d, patch) => {
          const row = appliedFacts.get(d);
          if (!row) return;
          const merged = stampOffpageAnalysisMeta(
            { ...row.facts, ...patch, offpageCompositeScore: scoreExternalCompositeFromSeoFacts({ ...row.facts, ...patch }) },
            { ...(row.facts.offpageProviders ?? {}), ...(patch.offpageProviders ?? {}) },
          );
          row.it.set(merged);
          appliedFacts.set(d, { ...row, facts: merged });
        },
        registry,
        signal,
        { phase5, jobId: meta.jobId },
      );
    }
  }

  return res;
}


function articleKey(raw: string): string {
  const url = new URL(raw);
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_.*|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
  }
  return url.href;
}
