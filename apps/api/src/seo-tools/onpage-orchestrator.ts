import {
  analyzeInternalLinks,
  buildMultiPageAudit,
  computeOnPageScoreDetail,
  emptyMultiPageField,
  internalPathsFromLinkStats,
  isToolEnabled,
  mergeOnPageProviderRuns,
  parseIndexabilityFromHtml,
  pickBrokenLinkCandidates,
  pickImportantPages,
  type OnPageEnhancePayload,
  type OnPageLinkSample,
  type OnPageProviderRuns,
  type OnPageToolId,
  type OnPageToolRun,
  type OnPageToolState,
  type SeoAnalysisInternal,
  type SeoField,
  type SeoMultiPageAudit,
  type SeoToolRegistryState,
  classifyBrokenLinkHttp,
} from "@triboon/shared";
import { renderEnabled, renderHtml } from "../lib/render";
import { safeFetch } from "../lib/safe-fetch";
import { fetchSeoSessionPage, getSeoSessionHome, seedSeoSessionPage } from "../scoring/seo-page-session";
import { cheerioPageTitle } from "./cheerio-html";
import {
  domSignalsFromCheerio,
  mergeOnPageInternal,
  parseInternalSeoWithCheerio,
} from "./onpage-cheerio-internal";
import { safeBoundedCrawl } from "./safe-bounded-crawl";

export type OnPageHomeContext = {
  url: string;
  html: string;
  status: number;
  fetchMs: number;
  fromCache: boolean;
};

export type RunOnPageOrchestratorOpts = {
  domain: string;
  home: OnPageHomeContext;
  robotsSitemapUrls: string[];
  needTerms: string[];
  maxPages: number;
  multiPageEnabled: boolean;
  signal?: AbortSignal;
  /** تحلیل صریح On-page از کاربر — کل پشتهٔ ابزار (بدون تغییر پیش‌فرض رجیستری) */
  userRequestedOnPage: boolean;
  registry: SeoToolRegistryState;
  previousProviders?: OnPageProviderRuns;
};

export type OnPageOrchestratorResult = {
  internal: SeoAnalysisInternal;
  multiPage: SeoField<SeoMultiPageAudit | null>;
  onPageProviders: OnPageProviderRuns;
  onPageEnhance: OnPageEnhancePayload;
  onPageScoreDetail: ReturnType<typeof computeOnPageScoreDetail>;
  mergedHtml: string;
};

const nowIso = () => new Date().toISOString();

function mark(
  runs: OnPageProviderRuns,
  id: OnPageToolId,
  patch: OnPageToolRun & { state: OnPageToolState },
): void {
  runs[id] = { ...runs[id], ...patch, at: patch.at ?? nowIso() };
}

function toolActive(registry: SeoToolRegistryState, id: OnPageToolId, userRequested: boolean): boolean {
  if (userRequested) return true;
  if (id === "safe_fetch" || id === "triboon_onpage") return true;
  if (id === "cheerio_parse") return isToolEnabled(registry, "cheerio_parse");
  if (id === "crawlee_crawl") return isToolEnabled(registry, "crawlee_crawl");
  if (id === "playwright_render") return isToolEnabled(registry, "playwright_render");
  return false;
}

function shouldTryPlaywright(
  html: string,
  internal: SeoAnalysisInternal,
  fromCache: boolean,
  userRequested: boolean,
): boolean {
  if (fromCache || !renderEnabled()) return false;
  const wc = internal.wordCount.value ?? 0;
  const thin = html.length < (userRequested ? 4_500 : 2_800);
  const missingStructure = !internal.title.value || internal.headings.value?.missingH1;
  const lowText = wc > 0 && wc < 60;
  return thin || missingStructure || lowText;
}

async function probeInternalLinksLight(
  html: string,
  pageUrl: string,
  domain: string,
  signal: undefined | AbortSignal,
  max = 5,
): Promise<OnPageLinkSample[]> {
  const urls = pickBrokenLinkCandidates(html, pageUrl, domain, max);
  const out: OnPageLinkSample[] = [];
  for (const url of urls) {
    if (signal?.aborted) break;
    try {
      const res = await safeFetch(url, { timeoutMs: 4_000, maxBytes: 32_000, accept: "text/html", maxRedirects: 2, signal });
      const outcome = classifyBrokenLinkHttp({
        status: res.status,
        followedRedirect: res.url !== url,
        redirectStopped: false,
        unsafeUrl: false,
        robotsBlocked: false,
        timedOut: false,
        networkError: false,
      });
      out.push({
        url: res.url.slice(0, 500),
        outcome: outcome === "broken" ? "broken" : outcome === "temporary_failure" ? "temporary" : outcome === "healthy" ? "healthy" : "skipped",
        httpStatus: res.status,
      });
    } catch {
      out.push({ url: url.slice(0, 500), outcome: "temporary", httpStatus: null });
    }
  }
  return out;
}

async function fetchMultiPages(
  domain: string,
  homeUrl: string,
  homeHtml: string,
  picks: ReturnType<typeof pickImportantPages>,
  signal: undefined | AbortSignal,
): Promise<Parameters<typeof buildMultiPageAudit>[1]> {
  const pageSlots: (Parameters<typeof buildMultiPageAudit>[1][number] | null)[] = picks.map(() => null);
  let cursor = 0;
  const workers = Math.min(4, picks.length);
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (cursor < picks.length) {
        const idx = cursor++;
        const pick = picks[idx];
        if (!pick || signal?.aborted) return;
        const page =
          pick.path === "/" || pick.url === homeUrl
            ? getSeoSessionHome(domain) ?? {
              url: homeUrl,
              html: homeHtml,
              httpStatus: 200,
              fetchMs: null,
              source: "cache_home" as const,
            }
            : await fetchSeoSessionPage(domain, pick.url, { allowNetwork: true });
        pageSlots[idx] = page
          ? { pick, html: page.html, url: page.url, httpStatus: page.httpStatus, fetchMs: page.fetchMs }
          : { pick, html: "", url: pick.url, httpStatus: null, fetchMs: null, inaccessible: true };
      }
    }),
  );
  return pageSlots.filter((s): s is NonNullable<typeof s> => !!s);
}

export async function runOnPageOrchestrator(opts: RunOnPageOrchestratorOpts): Promise<OnPageOrchestratorResult> {
  const {
    domain,
    home: homeIn,
    robotsSitemapUrls,
    needTerms,
    maxPages,
    multiPageEnabled,
    signal,
    userRequestedOnPage,
    registry,
    previousProviders,
  } = opts;

  let runs = mergeOnPageProviderRuns(previousProviders, {});
  const staticBytes = homeIn.html.length;
  let html = homeIn.html;
  let home = { ...homeIn };

  const cap = Math.max(1, Math.min(20, maxPages));

  if (toolActive(registry, "safe_fetch", userRequestedOnPage)) {
    mark(runs, "safe_fetch", {
      state: home.status >= 200 && home.status < 400 && html.length ? "completed" : "failed",
      durationMs: home.fetchMs,
      cached: home.fromCache,
      message: home.fromCache ? "از کش صفحهٔ اصلی" : `HTTP ${home.status}`,
    });
  } else {
    mark(runs, "safe_fetch", { state: "skipped", message: "خارج از محدوده" });
  }

  // Cheerio
  let cheerioSlice: ReturnType<typeof parseInternalSeoWithCheerio> | null = null;
  if (toolActive(registry, "cheerio_parse", userRequestedOnPage)) {
    const t0 = Date.now();
    try {
      cheerioSlice = parseInternalSeoWithCheerio(html, home.url);
      mark(runs, "cheerio_parse", {
        state: "completed",
        durationMs: Date.now() - t0,
        message: cheerioSlice.title ? "پارس DOM انجام شد" : "پارس DOM بدون عنوان",
      });
    } catch (e) {
      mark(runs, "cheerio_parse", {
        state: "failed",
        durationMs: Date.now() - t0,
        message: e instanceof Error ? e.message.slice(0, 120) : "خطای Cheerio",
        errorCode: "cheerio_error",
      });
    }
  } else {
    mark(runs, "cheerio_parse", { state: "skipped" });
  }

  let internal = mergeOnPageInternal(html, home.url, cheerioSlice);

  // Playwright
  const playwrightOn = toolActive(registry, "playwright_render", userRequestedOnPage);
  if (playwrightOn && shouldTryPlaywright(html, internal, home.fromCache, userRequestedOnPage)) {
    const t0 = Date.now();
    mark(runs, "playwright_render", { state: "running" });
    try {
      const rendered = await renderHtml(home.url, { timeoutMs: 25_000 });
      if (rendered?.html && rendered.html.length > html.length) {
        html = rendered.html.slice(0, 1_500_000);
        home = { ...home, html, url: rendered.url };
        cheerioSlice = parseInternalSeoWithCheerio(html, home.url);
        internal = mergeOnPageInternal(html, home.url, cheerioSlice);
        mark(runs, "playwright_render", {
          state: "completed",
          durationMs: Date.now() - t0,
          message: `HTML رندرشده ${html.length} بایت`,
        });
      } else {
        mark(runs, "playwright_render", {
          state: "partial",
          durationMs: Date.now() - t0,
          message: "رندر بهبود محسوسی نداد",
        });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const timeout = /timeout/i.test(msg);
      mark(runs, "playwright_render", {
        state: "failed",
        durationMs: Date.now() - t0,
        message: timeout ? "مهلت Playwright" : msg.slice(0, 120),
        errorCode: timeout ? "timeout" : "playwright_error",
      });
    }
  } else if (playwrightOn) {
    mark(runs, "playwright_render", { state: "skipped", message: "نیاز به رندر دیده نشد" });
  } else {
    mark(runs, "playwright_render", { state: "skipped", message: "ابزار غیرفعال در این اجرا" });
  }

  // Triboon core
  const tCore = Date.now();
  try {
    internal = mergeOnPageInternal(html, home.url, cheerioSlice);
    mark(runs, "triboon_onpage", {
      state: "completed",
      durationMs: Date.now() - tCore,
      message: "تجمیع موتور اصلی",
    });
  } catch (e) {
    mark(runs, "triboon_onpage", {
      state: "failed",
      durationMs: Date.now() - tCore,
      message: e instanceof Error ? e.message.slice(0, 120) : "خطا",
    });
  }

  // Crawl: درخواست صریح On-page حتی با multiPageOnPage خاموش؛ مسیر کشف بدون تنظیم فقط وقتی چندصفحه روشن است
  let multiPage: SeoField<SeoMultiPageAudit | null> = emptyMultiPageField();
  const crawlOn =
    toolActive(registry, "crawlee_crawl", userRequestedOnPage)
    && (userRequestedOnPage || multiPageEnabled);
  let extraPaths: string[] = [];
  if (crawlOn) {
    const t0 = Date.now();
    try {
      const knownPages = new Map<string, { html: string; status: number; fetchMs: number }>();
      try {
        const homeNorm = new URL(home.url).href.split("#")[0]!;
        knownPages.set(homeNorm, { html, status: home.status, fetchMs: home.fetchMs });
      } catch {
        /* ignore */
      }
      const crawl = await safeBoundedCrawl(home.url, {
        maxPages: Math.min(cap, 6),
        signal,
        knownPages,
      });
      if (crawl.error) {
        mark(runs, "crawlee_crawl", { state: "partial", durationMs: Date.now() - t0, message: crawl.error });
      } else {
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
        mark(runs, "crawlee_crawl", {
          state: crawl.fetched > 0 ? "completed" : "partial",
          durationMs: Date.now() - t0,
          message: `${crawl.fetched} URL هم‌دامنه`,
        });
      }
    } catch (e) {
      mark(runs, "crawlee_crawl", {
        state: "failed",
        durationMs: Date.now() - t0,
        message: e instanceof Error ? e.message.slice(0, 120) : "خطای خزش",
      });
    }
  } else {
    mark(runs, "crawlee_crawl", {
      state: "skipped",
      message: !toolActive(registry, "crawlee_crawl", userRequestedOnPage)
        ? "خزش در این اجرا خاموش بود"
        : "حالت تک‌صفحه (بدون درخواست On-page و بدون multiPage)",
    });
  }

  const runPageAudit = (multiPageEnabled || userRequestedOnPage) && html;
  /** درخواست دستی بدون تنظیم multiPage: همان سقف خزش (حداکثر ۶) */
  const auditCap = multiPageEnabled ? cap : Math.min(cap, 6);
  if (runPageAudit) {
    try {
      const links = analyzeInternalLinks(html, home.url);
      const picks = pickImportantPages(
        home.url,
        [...internalPathsFromLinkStats(links), ...extraPaths],
        { sitemapUrls: robotsSitemapUrls, needTerms, maxPages: auditCap },
      );
      const loaded = await fetchMultiPages(domain, home.url, html, picks, signal);
      let audit = buildMultiPageAudit(picks, loaded, auditCap);
      if (runs.cheerio_parse?.state === "completed") {
        const titles = loaded.map((p) => cheerioPageTitle(p.html)).filter(Boolean) as string[];
        const dup = [...new Set(titles.filter((t, i) => titles.indexOf(t) !== i))];
        if (dup.length) {
          audit = { ...audit, duplicateTitles: [...new Set([...(audit.duplicateTitles ?? []), ...dup])] };
        }
      }
      const note = multiPageEnabled
        ? `${audit.limits.sampled} صفحه نمونه (سقف ${auditCap})`
        : `${audit.limits.sampled} صفحه از درخواست On-page و خزش محدود (سقف ${auditCap}؛ بدون تنظیم multiPageOnPage)`;
      multiPage = { value: audit, kind: "documented", note };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "خطا";
      multiPage = {
        value: null,
        kind: "unavailable",
        note: msg.slice(0, 120),
      };
    }
  }

  const dom = domSignalsFromCheerio(html, runs.playwright_render?.state === "completed", staticBytes);
  let linkSamples: OnPageLinkSample[] | undefined;
  if (userRequestedOnPage) {
    try {
      linkSamples = await probeInternalLinksLight(html, home.url, domain, signal, 5);
    } catch {
      linkSamples = undefined;
    }
  }

  const onPageEnhance: OnPageEnhancePayload = {
    observedAt: nowIso(),
    indexability: parseIndexabilityFromHtml(html),
    dom: {
      ...dom,
      renderedHtmlUsed: runs.playwright_render?.state === "completed",
      staticHtmlBytes: staticBytes,
      analyzedHtmlBytes: html.length,
    },
    internalLinkSamples: linkSamples,
  };

  const onPageScoreDetail = computeOnPageScoreDetail({ internal, multiPage }, runs);

  runs = mergeOnPageProviderRuns(previousProviders, runs);

  return {
    internal,
    multiPage,
    onPageProviders: runs,
    onPageEnhance,
    onPageScoreDetail,
    mergedHtml: html,
  };
}

export const clearOnPageOrchestratorState = () => {
  /* session caches cleared elsewhere in tests */
};