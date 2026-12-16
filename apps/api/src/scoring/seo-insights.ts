import {
  buildTechnicalSection,
  detectTechnologies,
  emptyGoogleSection,
  analyzeInternalLinks,
  buildMultiPageAudit,
  buildProfessionalGoogleKeywords,
  emptyMultiPageField,
  internalPathsFromLinkStats,
  normalizeDomain,
  parseCanonical,
  parseInternalSeo,
  pickImportantPages,
  parseMobileViewport,
  parseRobotsTxt,
  evaluateRobotsForCrawler,
  classifySitemapXml,
  buildSeoTechnicalEnhance,
  redirectChainFlags,
  type RobotsFetchStatus,
  type RedirectEvidenceStatus,
  parseSchemaTypes,
  type SeoAnalysisExternal,
  type SeoAnalysisGoogle,
  type SeoAnalysisGoogleKeyword,
  type SeoAnalysisInternal,
  type SeoAnalysisReport,
  type SeoAnalysisTechnical,
  type SeoAnalysisTechnology,
  type SeoFacts,
  type SeoField,
  isToolEnabled,
} from "@triboon/shared";
import { and, eq } from "drizzle-orm";
import type { AppDeps } from "../context";
import { seoInsightBrands, seoInsightKeywords, seoInsightReports } from "../db/schema";
import { readSecret, readSetting } from "../routes/settings";
import { rawWebSearch, webSearchSeoCacheProvider, type SearchMeta } from "../discovery/websearch";
import { safeFetch } from "../lib/safe-fetch";
import { fetchHtml, getCachedHomeHtml } from "./site";
import { fetchSeoSessionPage, getSeoSessionHome, seedSeoSessionPage } from "./seo-page-session";
import { createRedirectFollowGuard, type RobotsHostLoader } from "./seo-broken-links-probe";
import { loadSeoToolRegistry } from "../seo-tools/load-registry";
import { shouldRunOnPageCategory } from "../seo-tools/gates";
import { runRegistryTechnicalExternal } from "../seo-tools/technical-external";
import { cheerioPageTitle } from "../seo-tools/cheerio-html";
import { safeBoundedCrawl } from "../seo-tools/safe-bounded-crawl";
import { runOnPageOrchestrator } from "../seo-tools/onpage-orchestrator";

const REPORT_TTL = 30 * 86_400_000;
const KEYWORD_TTL = 24 * 3600_000;
const INSIGHTS_MAX_TOP = 20;

const memKeyword = new Map<string, { at: number; position: number | null }>();

export const clearSeoInsightsCache = () => { memKeyword.clear(); };

const hostOf = (url: string) => {
  try { return normalizeDomain(new URL(url).hostname) ?? ""; } catch { return ""; }
};

async function activeSearchProvider(deps: AppDeps): Promise<string | null> {
  const provider = String(await readSetting(deps.db, "discovery.webSearchProvider"));
  if (provider === "none") return null;
  return (await readSecret(deps, "discovery.webSearchKey")) ? provider : null;
}

type PersistedBody = { internal: SeoAnalysisInternal; technical: SeoAnalysisTechnical; technologies: SeoField<SeoAnalysisTechnology[]> };

type HtmlSectionsBody = PersistedBody & {
  multiPage?: SeoField<import("@triboon/shared").SeoMultiPageAudit | null>;
  onPageProviders?: import("@triboon/shared").OnPageProviderRuns;
  onPageEnhance?: import("@triboon/shared").OnPageEnhancePayload;
  onPageScoreDetail?: import("@triboon/shared").OnPageScoreDetail;
};

async function loadPersistedBody(deps: AppDeps, domain: string): Promise<PersistedBody | null> {
  try {
    const [row] = await deps.db.select().from(seoInsightReports).where(eq(seoInsightReports.domain, domain)).limit(1);
    if (!row || Date.now() - row.checkedAt.getTime() >= REPORT_TTL) return null;
    return row.body as PersistedBody;
  } catch { return null; }
}

async function savePersistedBody(deps: AppDeps, domain: string, body: PersistedBody) {
  try {
    await deps.db.insert(seoInsightReports).values({ domain, body, checkedAt: new Date() })
      .onConflictDoUpdate({ target: seoInsightReports.domain, set: { body, checkedAt: new Date() } });
  } catch { /* کش اختیاری */ }
}

async function loadKeywordFromDb(deps: AppDeps, domain: string, keyword: string, providerKey: string): Promise<number | null | undefined> {
  const memKey = `${providerKey}::${domain}::${keyword}`;
  const mem = memKeyword.get(memKey);
  if (mem && Date.now() - mem.at < KEYWORD_TTL) return mem.position;
  try {
    const [hit] = await deps.db.select().from(seoInsightKeywords).where(and(
      eq(seoInsightKeywords.domain, domain),
      eq(seoInsightKeywords.keyword, keyword),
      eq(seoInsightKeywords.provider, providerKey),
    )).limit(1);
    if (!hit || Date.now() - hit.checkedAt.getTime() >= KEYWORD_TTL) return undefined;
    memKeyword.set(memKey, { at: hit.checkedAt.getTime(), position: hit.position });
    return hit.position;
  } catch { return undefined; }
}

async function saveKeyword(deps: AppDeps, domain: string, keyword: string, providerKey: string, position: number | null) {
  const memKey = `${providerKey}::${domain}::${keyword}`;
  memKeyword.set(memKey, { at: Date.now(), position });
  if (memKeyword.size > 500) memKeyword.delete(memKeyword.keys().next().value!);
  try {
    await deps.db.insert(seoInsightKeywords).values({ domain, keyword, provider: providerKey, position, checkedAt: new Date() })
      .onConflictDoUpdate({ target: [seoInsightKeywords.domain, seoInsightKeywords.keyword, seoInsightKeywords.provider], set: { position, checkedAt: new Date() } });
  } catch { /* optional */ }
}

async function loadBrand(deps: AppDeps, domain: string, brandKey: string, providerKey: string) {
  try {
    const [hit] = await deps.db.select().from(seoInsightBrands).where(and(
      eq(seoInsightBrands.domain, domain),
      eq(seoInsightBrands.brandKey, brandKey),
      eq(seoInsightBrands.provider, providerKey),
    )).limit(1);
    if (!hit || Date.now() - hit.checkedAt.getTime() >= KEYWORD_TTL) return undefined;
    return hit.result;
  } catch { return undefined; }
}

async function saveBrand(deps: AppDeps, domain: string, brandKey: string, providerKey: string, result: { checked: boolean; note: string; editorialCount: number }) {
  try {
    await deps.db.insert(seoInsightBrands).values({ domain, brandKey, provider: providerKey, result, checkedAt: new Date() })
      .onConflictDoUpdate({ target: [seoInsightBrands.domain, seoInsightBrands.brandKey, seoInsightBrands.provider], set: { result, checkedAt: new Date() } });
  } catch { /* optional */ }
}

function buildExternalFromSeo(seo: SeoFacts | null | undefined, seoNote: string | null | undefined, brandMention: SeoField<{ checked: boolean; note: string } | null>): SeoAnalysisExternal {
  const field = <T>(value: T, kind: SeoField<T>["kind"], note?: string): SeoField<T> => ({ value, kind, note });
  const documented: SeoAnalysisExternal["documented"] = [];
  const inferred: SeoAnalysisExternal["inferred"] = [];
  const checked = seo != null;
  for (const s of seo?.samples ?? []) {
    const item = {
      label: `${s.host}: ${s.activity === "reportage" ? "رپورتاژ تأییدشده" : "بک‌لینک"}`,
      url: s.url,
      kind: (s.documented ? "documented" : "inferred") as "documented" | "inferred",
    };
    if (s.documented) documented.push(item);
    else inferred.push(item);
  }
  for (const n of seo?.seoEvidence?.documentedNotes ?? []) documented.push({ label: n, kind: "documented" });
  for (const n of seo?.seoEvidence?.inferredNotes ?? []) inferred.push({ label: n, kind: "inferred" });
  const unavailNote = checked ? undefined : (seoNote ?? "بررسی بک‌لینک/رپورتاژ انجام نشده یا در دسترس نیست");
  const hostsKind: SeoField<number | null>["kind"] = checked ? "documented" : "unavailable";
  const zeroRefNote = checked && seo!.referringHosts === 0
    ? "صفر در بررسی انجام‌شده؛ معادل نبود بک‌لینک در کل وب نیست"
    : undefined;
  return {
    referringHosts: field(checked ? (seo!.referringHosts ?? null) : null, hostsKind, zeroRefNote ?? unavailNote),
    reportageHosts: field(checked ? (seo!.reportageHosts ?? null) : null, hostsKind, checked && seo!.reportageHosts === 0 ? "صفر رپورتاژ در بررسی محدود؛ نتیجهٔ منفی مستند" : undefined),
    followedHosts: field(checked ? (seo!.followedHosts ?? null) : null, hostsKind),
    documented,
    inferred,
    brandMention,
  };
}

async function loadHomePage(
  domain: string,
  signal?: AbortSignal,
  opts: {
    captureRedirects?: boolean;
    allowNetworkFetch?: boolean;
    beforeFollowRedirect?: (nextUrl: URL, fromUrl: URL) => boolean | Promise<boolean>;
  } = {},
): Promise<{
  url: string;
  html: string;
  status: number;
  fetchMs: number;
  requestedUrl: string;
  redirectTrace?: import("../lib/safe-fetch").SafeFetchRedirectTrace;
  redirectEvidence: RedirectEvidenceStatus;
  fromCache: boolean;
} | null> {
  const requestedUrl = `https://${domain}/`;
  const cached = getCachedHomeHtml(domain);
  if (cached) {
    return {
      ...cached,
      requestedUrl,
      redirectEvidence: opts.captureRedirects ? "unavailable" : "unavailable",
      fromCache: true,
    };
  }
  if (opts.allowNetworkFetch === false) return null;
  const t0 = Date.now();
  try {
    const res = await safeFetch(requestedUrl, {
      timeoutMs: 8000,
      maxBytes: 1_500_000,
      accept: "text/html",
      maxRedirects: 3,
      signal,
      captureRedirects: opts.captureRedirects,
      beforeFollowRedirect: opts.beforeFollowRedirect,
    });
    return {
      url: res.url,
      html: res.text,
      status: res.status,
      fetchMs: Date.now() - t0,
      requestedUrl,
      redirectTrace: res.redirectTrace,
      redirectEvidence: opts.captureRedirects && res.redirectTrace ? "documented" : "unavailable",
      fromCache: false,
    };
  } catch {
    const viaFetch = await fetchHtml(`https://${domain}/`);
    if (!viaFetch) return null;
    return {
      url: viaFetch.url,
      html: viaFetch.html,
      status: 200,
      fetchMs: Date.now() - t0,
      requestedUrl,
      redirectEvidence: "unavailable",
      fromCache: false,
    };
  }
}

async function loadRobots(
  domain: string,
  signal?: AbortSignal,
): Promise<{ text: string; classic: ReturnType<typeof parseRobotsTxt>; status: RobotsFetchStatus }> {
  try {
    const res = await safeFetch(`https://${domain}/robots.txt`, { timeoutMs: 4000, maxBytes: 100_000, accept: "text/plain", maxRedirects: 2, signal });
    if (res.status === 404) return { text: "", classic: parseRobotsTxt(""), status: "missing" };
    if (res.status < 200 || res.status >= 300) return { text: "", classic: parseRobotsTxt(""), status: "fetch_failed" };
    return { text: res.text, classic: parseRobotsTxt(res.text), status: "available" };
  } catch {
    return { text: "", classic: parseRobotsTxt(""), status: "fetch_failed" };
  }
}

async function robotsEvalForHost(
  host: string,
  signal?: AbortSignal,
): Promise<ReturnType<typeof evaluateRobotsForCrawler> | null | "failed"> {
  const bundle = await loadRobots(host, signal);
  if (bundle.status === "fetch_failed") return "failed";
  return evaluateRobotsForCrawler(bundle.status === "available" ? bundle.text : "");
}

type SitemapProbe = {
  reachable: boolean;
  url: string;
  skipped: boolean;
  httpSuccess: boolean;
  xmlLooksValid: boolean;
  hasUrlset: boolean;
  hasSitemapIndex: boolean;
};

async function probeSitemap(
  domain: string,
  robots: ReturnType<typeof parseRobotsTxt> | null,
  signal?: AbortSignal,
  opts: { pathAllowed?: (url: string) => boolean } = {},
): Promise<SitemapProbe> {
  const raw = [...(robots?.sitemapUrls ?? []), `https://${domain}/sitemap.xml`, `https://${domain}/sitemap_index.xml`];
  const candidates = [...new Set(raw)].filter((u) => !opts.pathAllowed || opts.pathAllowed(u)).slice(0, 4);
  const first = candidates[0] ?? raw[0] ?? `https://${domain}/sitemap.xml`;
  if (!candidates.length) {
    return { reachable: false, url: first, skipped: true, httpSuccess: false, xmlLooksValid: false, hasUrlset: false, hasSitemapIndex: false };
  }
  let lastFail: SitemapProbe | null = null;
  for (const url of candidates) {
    try {
      const res = await safeFetch(url, { timeoutMs: 5000, maxBytes: 50_000, accept: "application/xml,text/xml,text/plain", signal });
      const cls = classifySitemapXml(res.text);
      if (res.status >= 200 && res.status < 400 && cls.basicValid) {
        return { reachable: true, url, skipped: false, httpSuccess: true, xmlLooksValid: true, hasUrlset: cls.hasUrlset, hasSitemapIndex: cls.hasSitemapIndex };
      }
      if (res.status >= 200 && res.status < 400) {
        lastFail = { reachable: false, url, skipped: false, httpSuccess: true, xmlLooksValid: false, hasUrlset: cls.hasUrlset, hasSitemapIndex: cls.hasSitemapIndex };
        continue;
      }
    } catch { /* بعدی */ }
  }
  return lastFail ?? { reachable: false, url: first, skipped: false, httpSuccess: false, xmlLooksValid: false, hasUrlset: false, hasSitemapIndex: false };
}

function keywordRow(keyword: string, position: number | null, outcome: SeoAnalysisGoogleKeyword["outcome"], kind: SeoAnalysisGoogleKeyword["kind"], note: string): SeoAnalysisGoogleKeyword {
  return { keyword, observedPosition: position, outcome, kind, note };
}

async function googleKeywordPositions(
  deps: AppDeps,
  domain: string,
  keywords: string[],
  signal?: AbortSignal,
  meta: Pick<SearchMeta, "jobId" | "requestId" | "searchDedupe"> = {},
): Promise<SeoAnalysisGoogle> {
  const provider = await activeSearchProvider(deps);
  const providerKey = provider ? webSearchSeoCacheProvider(provider) : null;
  if (!provider || !providerKey || !keywords.length) {
    return {
      ...emptyGoogleSection(),
      keywords: keywords.map((keyword) => keywordRow(keyword, null, "unchecked", "unavailable",
        provider ? "جست‌وجوی وب در تنظیمات فعال نیست" : "برای موقعیت در گوگل نیاز به جست‌وجوی وب (با provider و کلید) است")),
    };
  }
  const out: SeoAnalysisGoogleKeyword[] = [];
  for (const keyword of keywords.slice(0, 5)) {
    const cached = await loadKeywordFromDb(deps, domain, keyword, providerKey);
    if (cached !== undefined) {
      out.push(keywordRow(keyword, cached, cached != null ? "ranked" : "not_in_serp", "documented",
        cached != null ? `موقعیت مشاهده‌شده فقط برای «${keyword}» (کش ۲۴ساعته؛ ${providerKey})` : `در ۱۰ نتیجهٔ اول این جست‌وجو نبود (کش ۲۴ساعته؛ نتیجهٔ منفی مستند)`));
      continue;
    }
    if (signal?.aborted) {
      out.push(keywordRow(keyword, null, "unchecked", "unavailable", "بودجهٔ زمانی یا لغو کشف"));
      continue;
    }
    try {
      const { hits } = await rawWebSearch(deps, keyword, signal, { purpose: "seo_insights", jobId: meta.jobId, requestId: meta.requestId, searchDedupe: meta.searchDedupe });
      const idx = hits.findIndex((h) => {
        const host = hostOf(h.link);
        return host === domain || (host && host.endsWith(`.${domain}`));
      });
      const position = idx >= 0 ? idx + 1 : null;
      await saveKeyword(deps, domain, keyword, providerKey, position);
      out.push(keywordRow(keyword, position, position != null ? "ranked" : "not_in_serp", "documented",
        position != null ? `موقعیت مشاهده‌شده فقط برای «${keyword}»؛ معادل رتبهٔ کلی سایت نیست` : `در ۱۰ نتیجهٔ اول این جست‌وجو نبود (نتیجهٔ منفی مستند)`));
    } catch {
      out.push(keywordRow(keyword, null, "unchecked", "unavailable", "جست‌وجو خطا داد یا متوقف شد"));
    }
  }
  return { keywords: out, organicTraffic: emptyGoogleSection().organicTraffic };
}

async function brandMentionCheck(deps: AppDeps, domain: string, brand: string, signal?: AbortSignal, meta: Pick<SearchMeta, "jobId" | "requestId" | "searchDedupe"> = {}): Promise<SeoField<{ checked: boolean; note: string } | null>> {
  const name = brand.replace(/["']/g, "").trim();
  const brandKey = name.toLowerCase().slice(0, 80);
  if (!name || name.toLowerCase() === domain.split(".")[0]) {
    return { value: null, kind: "unavailable", note: "نام برند جدا از دامنه مشخص نبود؛ جست‌وجو انجام نشد" };
  }
  const provider = await activeSearchProvider(deps);
  const providerKey = provider ? webSearchSeoCacheProvider(provider) : null;
  if (!provider || !providerKey) return { value: null, kind: "unavailable", note: "جست‌وجوی وب برای برند فعال نیست" };
  if (signal?.aborted) return { value: null, kind: "unavailable", note: "بودجهٔ زمانی یا لغو کشف" };
  const cached = await loadBrand(deps, domain, brandKey, providerKey);
  if (cached) {
    return {
      value: { checked: cached.checked, note: `${cached.note} (کش ۲۴ساعته)` },
      kind: cached.editorialCount > 0 ? "inferred" : "documented",
    };
  }
  try {
    const q = `"${name}" "${domain}"`;
    const { hits } = await rawWebSearch(deps, q, signal, { purpose: "seo_insights", jobId: meta.jobId, requestId: meta.requestId, searchDedupe: meta.searchDedupe });
    const editorial = hits.filter((h) => hostOf(h.link) && hostOf(h.link) !== domain);
    const result = {
      checked: true,
      editorialCount: editorial.length,
      note: editorial.length
        ? `${editorial.length} نتیجهٔ جست‌وجو با نام برند و دامنه (نیازمند تأیید صفحه برای رپورتاژ/بک‌لینک)`
        : "جست‌وجو انجام شد؛ در نتایج برند+دامنه صفحهٔ ویرایشی دیده نشد (نتیجهٔ منفی مستند)",
    };
    await saveBrand(deps, domain, brandKey, providerKey, result);
    return {
      value: { checked: result.checked, note: result.note },
      kind: editorial.length ? "inferred" : "documented",
    };
  } catch {
    return { value: null, kind: "unavailable", note: "جست‌وجوی برند ناموفق بود" };
  }
}

async function buildMultiPageOnPage(
  deps: AppDeps,
  domain: string,
  homeUrl: string,
  homeHtml: string,
  robotsSitemaps: string[],
  needTerms: string[],
  signal?: AbortSignal,
  maxPages = 8,
): Promise<import("@triboon/shared").SeoField<import("@triboon/shared").SeoMultiPageAudit | null>> {
  const cap = Math.max(1, Math.min(20, maxPages));
  const reg = await loadSeoToolRegistry(deps);
  const links = analyzeInternalLinks(homeHtml, homeUrl);
  let extraPaths: string[] = [];
  if (isToolEnabled(reg, "crawlee_crawl")) {
    const knownPages = new Map<string, { html: string; status: number; fetchMs: number }>();
    try {
      const homeNorm = new URL(homeUrl).href.split("#")[0]!;
      knownPages.set(homeNorm, { html: homeHtml, status: 200, fetchMs: 0 });
    } catch {
      /* ignore */
    }
    const crawl = await safeBoundedCrawl(homeUrl, { maxPages: Math.min(cap, 6), signal, knownPages });
    for (const p of crawl.pages) {
      seedSeoSessionPage(domain, {
        url: p.url,
        html: p.html,
        httpStatus: p.status,
        fetchMs: p.fetchMs,
        source: "crawl",
      });
    }
    extraPaths = crawl.urls.map((u) => {
      try {
        return new URL(u).pathname || "/";
      } catch {
        return "/";
      }
    });
  }
  const picks = pickImportantPages(
    homeUrl,
    [...internalPathsFromLinkStats(links), ...extraPaths],
    { sitemapUrls: robotsSitemaps, needTerms, maxPages: cap },
  );
  const loaded: Parameters<typeof buildMultiPageAudit>[1] = [];
  const pageSlots = picks.map(() => null as Parameters<typeof buildMultiPageAudit>[1][number] | null);
  let pageCursor = 0;
  const pageWorkers = Math.min(3, picks.length);
  await Promise.all(Array.from({ length: pageWorkers }, async () => {
    while (pageCursor < picks.length) {
      const idx = pageCursor++;
      const pick = picks[idx];
      if (!pick || signal?.aborted) return;
      const page = pick.path === "/" || pick.url === homeUrl
        ? getSeoSessionHome(domain) ?? { url: homeUrl, html: homeHtml, httpStatus: 200, fetchMs: null, source: "cache_home" as const }
        : await fetchSeoSessionPage(domain, pick.url, { allowNetwork: true });
      pageSlots[idx] = page
        ? { pick, html: page.html, url: page.url, httpStatus: page.httpStatus, fetchMs: page.fetchMs }
        : { pick, html: "", url: pick.url, httpStatus: null, fetchMs: null, inaccessible: true };
    }
  }));
  for (const slot of pageSlots) if (slot) loaded.push(slot);
  let audit = buildMultiPageAudit(picks, loaded, cap);
  if (isToolEnabled(reg, "cheerio_parse")) {
    const titles = loaded.map((p) => cheerioPageTitle(p.html)).filter(Boolean) as string[];
    const dup = [...new Set(titles.filter((t, i) => titles.indexOf(t) !== i))];
    if (dup.length) {
      audit = { ...audit, duplicateTitles: [...new Set([...(audit.duplicateTitles ?? []), ...dup])] };
    }
  }
  return { value: audit, kind: "documented", note: `${audit.limits.sampled} صفحه نمونه (سقف ${cap}) از sitemap و لینک داخلی` };
}

async function buildHtmlSections(
  deps: AppDeps,
  domain: string,
  pageSpeedReady: boolean,
  signal?: AbortSignal,
  opts: { needTerms?: string[]; analysisExecution?: import("@triboon/shared").DiscoveryAnalysisExecution; manualParts?: { onPage: boolean; technical: boolean }; onPageMaxPages?: number } = {},
): Promise<HtmlSectionsBody | { error: string; partial?: PersistedBody }> {
  const exec = opts.analysisExecution;
  const technicalEnhanceOn = exec?.technicalEnhance === true || ((await readSetting(deps.db, "seo.technicalEnhance")) === true && exec?.technicalEnhance !== false);
  const cached = opts.manualParts ? null : await loadPersistedBody(deps, domain);
  if (cached) return cached;
  let robotsBundle: Awaited<ReturnType<typeof loadRobots>> | null = null;
  let robotsEval = null as ReturnType<typeof evaluateRobotsForCrawler> | null;
  let home: Awaited<ReturnType<typeof loadHomePage>> | null = null;
  let robotsUnavailable = false;

  const hostLoader: RobotsHostLoader = (host) => robotsEvalForHost(host, signal);

  if (technicalEnhanceOn) {
    robotsBundle = await loadRobots(domain, signal);
    robotsUnavailable = robotsBundle.status === "fetch_failed";
    robotsEval = robotsUnavailable
      ? null
      : evaluateRobotsForCrawler(robotsBundle.status === "available" ? robotsBundle.text : "");
    const allowHomeFetch = !robotsUnavailable && (robotsEval?.homePathAllowed ?? true);
    const redirectGuard = !robotsUnavailable ? createRedirectFollowGuard(hostLoader) : undefined;
    home = await loadHomePage(domain, signal, {
      captureRedirects: allowHomeFetch,
      allowNetworkFetch: allowHomeFetch,
      beforeFollowRedirect: redirectGuard,
    });
    if (!home?.html) {
      if (robotsUnavailable) {
        return {
          error: "robots.txt موقتاً در دسترس نبود و HTML کش‌شده‌ای هم موجود نیست؛ تحلیل تکمیلی متوقف شد",
        };
      }
      if (!allowHomeFetch) {
        return {
          error: "طبق robots.txt دریافت صفحهٔ اصلی برای خزندهٔ تریبون مجاز نیست و HTML کش‌شده‌ای هم نبود",
        };
      }
    }
  } else {
    home = await loadHomePage(domain, signal, { captureRedirects: false });
    robotsBundle = await loadRobots(domain, signal);
  }

  if (!home || !home.html) return { error: home ? `صفحهٔ اصلی HTTP ${home.status}` : "صفحهٔ اصلی در دسترس نبود" };
  const registryEarly = await loadSeoToolRegistry(deps);
  const userRequestedOnPage = opts.manualParts?.onPage === true;
  let internal: SeoAnalysisInternal = parseInternalSeo(home.html, home.url);
  let multiPage: SeoField<import("@triboon/shared").SeoMultiPageAudit | null> = emptyMultiPageField();
  let onPageProviders: import("@triboon/shared").OnPageProviderRuns | undefined;
  let onPageEnhance: import("@triboon/shared").OnPageEnhancePayload | undefined;
  let onPageScoreDetail: import("@triboon/shared").OnPageScoreDetail | undefined;

  if (!userRequestedOnPage && opts.manualParts?.onPage !== false) {
    if (isToolEnabled(registryEarly, "playwright_render") && home.html.length < 2800 && !home.fromCache) {
      try {
        const { renderHtml } = await import("../lib/render");
        const rendered = await renderHtml(home.url, { timeoutMs: 25_000 });
        if (rendered?.html && rendered.html.length > home.html.length) {
          home = { ...home, html: rendered.html.slice(0, 1_500_000) };
        }
      } catch {
        /* رندر اختیاری */
      }
    }
    internal = parseInternalSeo(home.html, home.url);
  }
  const robots = robotsBundle
    ? (robotsEval
      ? { allowsAll: robotsEval.allowsAll, disallowRoot: robotsEval.disallowRoot, sitemapUrls: robotsEval.sitemapUrls }
      : robotsBundle.classic)
    : null;
  const pathAllowed = (url: string) => {
    if (technicalEnhanceOn && robotsUnavailable) return false;
    if (!technicalEnhanceOn || !robotsEval) return true;
    try { return robotsEval.pathAllowed(new URL(url).pathname); } catch { return false; }
  };
  const sitemap = opts.manualParts?.technical === false || robotsUnavailable
    ? {
      reachable: false,
      url: `https://${domain}/sitemap.xml`,
      skipped: true,
      httpSuccess: false,
      xmlLooksValid: false,
      hasUrlset: false,
      hasSitemapIndex: false,
    }
    : await probeSitemap(domain, robots, signal, { pathAllowed });

  const multiPageOn = exec?.multiPageOnPage === true || ((await readSetting(deps.db, "seo.multiPageOnPage")) === true && exec?.multiPageOnPage !== false);
  if (opts.manualParts?.onPage !== false && userRequestedOnPage && home?.html) {
    try {
      const orch = await runOnPageOrchestrator({
        domain,
        home: { url: home.url, html: home.html, status: home.status, fetchMs: home.fetchMs, fromCache: home.fromCache },
        robotsSitemapUrls: robots?.sitemapUrls ?? [],
        needTerms: opts.needTerms ?? [],
        maxPages: opts.onPageMaxPages ?? exec?.multiPageMax ?? registryEarly.onPageMaxPages ?? 8,
        multiPageEnabled: multiPageOn,
        signal,
        userRequestedOnPage: true,
        registry: registryEarly,
      });
      home = { ...home, html: orch.mergedHtml };
      internal = orch.internal;
      multiPage = orch.multiPage;
      onPageProviders = orch.onPageProviders;
      onPageEnhance = orch.onPageEnhance;
      onPageScoreDetail = orch.onPageScoreDetail;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "خطا";
      internal = parseInternalSeo(home.html, home.url);
      multiPage = { value: null, kind: "unavailable", note: msg.slice(0, 120) };
    }
  }

  let redirectToDisallowedPath = false;
  if (technicalEnhanceOn && robotsEval && home && !home.fromCache) {
    try {
      if (!robotsEval.pathAllowed(new URL(home.url).pathname)) redirectToDisallowedPath = true;
    } catch { /* نادیده */ }
  }
  const technical = buildTechnicalSection({
    httpStatus: home.status,
    htmlFetchMs: home.fetchMs,
    robots,
    sitemapReachable: sitemap.reachable,
    sitemapUrl: sitemap.url,
    canonical: parseCanonical(home.html),
    schemaTypes: parseSchemaTypes(home.html),
    mobileViewport: parseMobileViewport(home.html),
    pageSpeedEnabledSetting: pageSpeedReady,
  });
  if (technicalEnhanceOn) {
    const redirectEvidence: RedirectEvidenceStatus =
      home.fromCache && !home.redirectTrace ? "unavailable"
        : home.redirectEvidence;
    const hops = redirectEvidence === "documented" && home.redirectTrace?.hops?.length
      ? home.redirectTrace.hops
      : redirectEvidence === "documented"
        ? [{ url: home.requestedUrl, status: home.status }, { url: home.url, status: home.status }]
        : [];
    const flags = redirectEvidence === "documented" ? redirectChainFlags(hops) : { loop: false, long: false };
    const loop = redirectEvidence === "documented" && !!(home.redirectTrace?.loopDetected || flags.loop);
    const long = redirectEvidence === "documented" && !!(home.redirectTrace?.tooManyRedirects || flags.long);
    technical.technicalEnhance = buildSeoTechnicalEnhance({
      requestedUrl: home.requestedUrl,
      finalUrl: home.url,
      finalStatus: home.status,
      redirectHops: hops,
      redirectLoop: loop,
      redirectChainLong: long,
      redirectEvidence,
      html: home.html,
      robotsText: robotsBundle?.status === "available" ? robotsBundle.text : null,
      robotsStatus: robotsBundle?.status ?? "fetch_failed",
      robotsEval,
      sitemapProbedUrl: sitemap.skipped ? null : sitemap.url,
      sitemapHttpSuccess: sitemap.httpSuccess,
      sitemapXmlLooksValid: sitemap.xmlLooksValid,
      sitemapHasUrlset: sitemap.hasUrlset,
      sitemapHasSitemapIndex: sitemap.hasSitemapIndex,
      sitemapSkipped: sitemap.skipped,
      redirectToDisallowedPath,
    });
  }
  const technologies: SeoField<SeoAnalysisTechnology[]> = {
    value: detectTechnologies(home.html),
    kind: "documented",
    note: "شناسایی از اسنیپت HTML صفحهٔ اصلی",
  };
  if (!userRequestedOnPage && opts.manualParts?.onPage !== false && multiPageOn && home?.html) {
    try {
      multiPage = await buildMultiPageOnPage(
        deps,
        domain,
        home.url,
        home.html,
        robots?.sitemapUrls ?? [],
        opts.needTerms ?? [],
        signal,
        opts.onPageMaxPages ?? exec?.multiPageMax ?? 8,
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : "خطa";
      multiPage = {
        value: null,
        kind: "unavailable",
        note: /URI malformed/i.test(msg) ? "مسیر یکی از صفحات sitemap برای fetch نامعتبر بود" : `نمونه‌گیری چندصفحه: ${msg.slice(0, 120)}`,
      };
    }
  }

  const registry = await loadSeoToolRegistry(deps);
  if (registry.customized) {
    if (opts.manualParts?.technical !== false && registry.categories.technical) {
      const ext = await runRegistryTechnicalExternal(deps, registry, home.url, domain, signal);
      if (ext.pageSpeedReady) technical.pageSpeedReady = ext.pageSpeedReady;
      if (ext.psiPerformance != null || ext.psiSeo != null || ext.cruxAvailable != null) {
        const bits = [
          ext.psiPerformance != null ? `عملکرد ${ext.psiPerformance}` : null,
          ext.psiSeo != null ? `سئو ${ext.psiSeo}` : null,
          ext.cruxAvailable === true ? "CrUX: دادهٔ میدانی هست" : ext.cruxAvailable === false ? "CrUX: دادهٔ میدانی نیست" : null,
        ].filter(Boolean).join(" · ");
        if (bits) technical.pageSpeedReady = { value: true, kind: "documented", note: bits };
      }
    }
    if (!shouldRunOnPageCategory(registry)) {
      multiPage = emptyMultiPageField();
    }
  }

  const body = {
    internal,
    technical,
    technologies,
    multiPage,
    onPageProviders,
    onPageEnhance,
    onPageScoreDetail,
  };
  const skipPersist = technicalEnhanceOn && robotsUnavailable;
  if (!opts.manualParts && !skipPersist) await savePersistedBody(deps, domain, { internal, technical, technologies });
  return body;
}

export type AnalyzeSeoInsightsOpts = {
  /** جست‌وجوی پولی موقعیت کلمه در گوگل */
  includeGoogle?: boolean;
  /** جست‌وجوی برند (معمولاً پولی) */
  includeBrandMention?: boolean;
  needPhrases?: string[];
  productLabels?: string[];
  analysisExecution?: import("@triboon/shared").DiscoveryAnalysisExecution;
  manualParts?: { onPage: boolean; technical: boolean };
  onPageMaxPages?: number;
  onSeoInsightTrack?: (id: import("@triboon/shared").SeoInsightTrackId, patch: Partial<import("@triboon/shared").SeoInsightTrackProgress>) => void;
};

export async function analyzeSeoInsights(
  deps: AppDeps,
  raw: { domain: string; name: string; siteText?: string | null; seo?: SeoFacts | null; seoNote?: string | null },
  signal?: AbortSignal,
  meta: Pick<SearchMeta, "jobId" | "requestId" | "searchDedupe"> = {},
  opts: AnalyzeSeoInsightsOpts = {},
): Promise<SeoAnalysisReport> {
  const includeGoogle = opts.includeGoogle !== false;
  const includeBrandMention = opts.includeBrandMention !== false;
  const domain = normalizeDomain(raw.domain);
  const track = opts.onSeoInsightTrack;
  const domainDetail = (prefix: string) => `${prefix} — ${domain}`;
  if (!domain) {
    return {
      status: "error",
      analyzedAt: new Date().toISOString(),
      reason: "دامنه نامعتبر است",
      internal: parseInternalSeo("", ""),
      technical: buildTechnicalSection({ httpStatus: null, htmlFetchMs: null, robots: null, sitemapReachable: null, sitemapUrl: null, canonical: null, schemaTypes: [], mobileViewport: null, pageSpeedEnabledSetting: false }),
      google: emptyGoogleSection(),
      external: buildExternalFromSeo(raw.seo, raw.seoNote, { value: null, kind: "unavailable" }),
      technologies: { value: [], kind: "unavailable" },
    };
  }
  const pageSpeedReady = (await readSetting(deps.db, "seo.pageSpeedReady")) === true;
  const exec = opts.analysisExecution;
  track?.("onPage", { state: "active", domain, detail: domainDetail("در حال تحلیل On-page") });
  track?.("technical", { state: exec?.technicalEnhance ? "active" : "skipped", domain, detail: exec?.technicalEnhance ? domainDetail("در حال بررسی Technical") : undefined });
  const html = await buildHtmlSections(deps, domain, pageSpeedReady, signal, {
    needTerms: [...(opts.needPhrases ?? []), ...(opts.productLabels ?? [])],
    analysisExecution: opts.analysisExecution,
    manualParts: opts.manualParts,
    onPageMaxPages: opts.onPageMaxPages,
  });
  if ("error" in html) {
    track?.("onPage", { state: "failed", domain, detail: html.error.slice(0, 120) });
    track?.("technical", { state: exec?.technicalEnhance ? "failed" : "skipped", domain });
    return {
      status: "error",
      analyzedAt: new Date().toISOString(),
      reason: html.error,
      internal: html.partial?.internal ?? parseInternalSeo("", `https://${domain}/`),
      technical: html.partial?.technical ?? buildTechnicalSection({ httpStatus: null, htmlFetchMs: null, robots: null, sitemapReachable: null, sitemapUrl: null, canonical: null, schemaTypes: [], mobileViewport: null, pageSpeedEnabledSetting: pageSpeedReady }),
      google: emptyGoogleSection(),
      external: buildExternalFromSeo(raw.seo, raw.seoNote, { value: null, kind: "unavailable" }),
      technologies: html.partial?.technologies ?? { value: [], kind: "unavailable" },
    };
  }
  const kwPlan = buildProfessionalGoogleKeywords({
    name: raw.name,
    domain,
    title: html.internal.title.value,
    siteText: raw.siteText,
    h1: html.internal.headings.value?.h1,
    needPhrases: opts.needPhrases,
    productLabels: opts.productLabels,
  });
  const multiPages = "multiPage" in html && html.multiPage?.value?.pages?.length ? html.multiPage.value.pages.length : 1;
  track?.("onPage", { state: "done", domain, done: multiPages, total: exec?.multiPageMax ?? multiPages, detail: domainDetail("On-page") });
  track?.("technical", { state: exec?.technicalEnhance ? "done" : "skipped", domain });
  const keywords = kwPlan.keywords.slice(0, opts.analysisExecution?.googleKeywordMax ?? 5);
  track?.("offPage", { state: raw.seo ? "done" : "skipped", domain, detail: raw.seo ? domainDetail("Off-page از مرحلهٔ بک‌لینک") : "بدون دادهٔ Off-page" });
  track?.("backlinks", { state: raw.seo?.referringHosts != null ? "done" : "skipped", domain, detail: raw.seo ? domainDetail("بک‌لینک") : undefined });
  const google = includeGoogle
    ? await (async () => {
      track?.("googleVisibility", { state: "active", domain, detail: domainDetail("Google Visibility"), done: 0, total: keywords.length });
      const g = await googleKeywordPositions(deps, domain, keywords, signal, meta);
      const doneKw = g.keywords.filter((k) => k.outcome !== "unchecked").length;
      track?.("googleVisibility", { state: g.keywords.some((k) => k.outcome === "unchecked") ? "done" : "done", domain, done: doneKw, total: keywords.length || 1 });
      return g;
    })()
    : emptyGoogleSection();
  if (!includeGoogle) track?.("googleVisibility", { state: "disabled", domain });
  const brandField = includeBrandMention
    ? await (async () => {
      track?.("brandMention", { state: "active", domain, detail: domainDetail("اشاره به برند") });
      const b = await brandMentionCheck(deps, domain, raw.name, signal, meta);
      track?.("brandMention", { state: b.kind === "unavailable" ? "skipped" : "done", domain });
      return b;
    })()
    : { value: null, kind: "unavailable" as const, note: "خارج از محدودهٔ این اجرا" };
  if (!includeBrandMention) track?.("brandMention", { state: "disabled", domain });
  track?.("openPageScore", { state: exec?.openPageScore ? "pending" : "disabled", domain });
  track?.("brokenLinks", { state: exec?.brokenLinks ? "pending" : "disabled", domain });
  const external = opts.manualParts
    ? buildExternalFromSeo(null, null, brandField)
    : buildExternalFromSeo(raw.seo, raw.seoNote, brandField);
  const googlePartial = google.keywords.some((k) => k.outcome === "unchecked");
  return {
    status: googlePartial ? "partial" : "ok",
    analyzedAt: new Date().toISOString(),
    internal: opts.manualParts?.onPage === false ? parseInternalSeo("", "") : html.internal,
    technical: opts.manualParts?.technical === false ? buildTechnicalSection({
      httpStatus: null, htmlFetchMs: null, robots: null, sitemapReachable: null, sitemapUrl: null,
      canonical: null, schemaTypes: [], mobileViewport: null, pageSpeedEnabledSetting: false,
    }) : html.technical,
    google,
    external,
    technologies: opts.manualParts?.onPage === false ? { value: [], kind: "unavailable" } : html.technologies,
    multiPage: "multiPage" in html ? html.multiPage : emptyMultiPageField(),
    onPageProviders: html.onPageProviders,
    onPageEnhance: html.onPageEnhance,
    onPageScoreDetail: html.onPageScoreDetail,
  };
}

export interface AttachSeoInsightsResult { total: number; ok: number; skippedBudget: number; failed: { domain: string; reason: string }[] }

/** تحلیل تکمیلی برای کاندیدهای منتخب؛ شکست یک دامنه کشف را متوقف نمی‌کند. */
export async function attachSeoInsights(
  deps: AppDeps,
  items: { domain: string; name: string; siteText?: string | null; seo?: SeoFacts | null; seoNote?: string | null; set: (r: SeoAnalysisReport) => void; fail?: (why: string) => void }[],
  signal?: AbortSignal,
  onProgress?: (done: number, total: number, detail?: string) => void,
  meta: Pick<SearchMeta, "jobId" | "requestId" | "searchDedupe"> = {},
  opts: AnalyzeSeoInsightsOpts = {},
): Promise<AttachSeoInsightsResult> {
  const exec = opts.analysisExecution;
  const insightsCap = Math.max(
    0,
    exec?.insightsTarget ?? (Number(await readSetting(deps.db, "seo.insightsTop")) || 0),
  );
  const configuredTop = Math.min(INSIGHTS_MAX_TOP, insightsCap, items.length);
  const scope = items.slice(0, configuredTop);
  const budgetSec = exec?.insightsBudgetSec ?? (Number(await readSetting(deps.db, "seo.insightsBudgetSec")) || 60);
  const budgetCapMs = exec?.mode === "professional" ? 300_000 : 180_000;
  const budgetMs = Math.max(15_000, Math.min(budgetCapMs, budgetSec * 1000));
  const budget = AbortSignal.timeout(budgetMs);
  const sig = signal ? AbortSignal.any([signal, budget]) : budget;

  const res: AttachSeoInsightsResult = { total: scope.length, ok: 0, skippedBudget: 0, failed: [] };
  let done = 0;
  let cursor = 0;
  onProgress?.(0, scope.length);
  const workers = Math.min(3, scope.length);
  await Promise.all(Array.from({ length: workers }, async () => {
    while (cursor < scope.length) {
      const it = scope[cursor++];
      if (!it) return;
      onProgress?.(done, scope.length, it.domain ? `در حال تحلیل ${it.domain}` : undefined);
      if (sig.aborted || budget.aborted) {
        const why = budget.aborted && !signal?.aborted ? "بودجهٔ زمانی تحلیل سئو تمام شد" : "کشف لغو شد";
        it.fail?.(why);
        res.failed.push({ domain: it.domain, reason: why });
        if (budget.aborted && !signal?.aborted) res.skippedBudget++;
      } else {
        const itemSig = AbortSignal.any([sig, AbortSignal.timeout(45_000)]);
        try {
          const report = await analyzeSeoInsights(deps, it, itemSig, meta, opts);
          if (report.status === "error") {
            res.failed.push({ domain: it.domain, reason: report.reason ?? "خطا" });
            it.fail?.(report.reason ?? "تحلیل سئو ناموفق بود");
          } else {
            it.set(report);
            res.ok++;
          }
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          res.failed.push({ domain: it.domain, reason: msg });
          it.fail?.(msg);
        }
      }
      onProgress?.(++done, scope.length);
    }
  }));
  return res;
}