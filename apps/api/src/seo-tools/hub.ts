import {
  SEO_TOOL_CATALOG,
  SEO_TOOL_CATEGORY_LABELS,
  buildSeoOrchestratorPlan,
  isToolEnabled,
  type SeoToolCatalogEntry,
} from "@triboon/shared";
import type { AppDeps } from "../context";
import { aiConfig } from "../ai/llm";
import { activeProvider } from "../ai/providers";
import { testAhrefsConnection } from "../integrations/ahrefs-dr-client";
import { fetchCruxRecord } from "../integrations/google-crux-client";
import { fetchPageSpeedInsights } from "../integrations/google-page-speed-client";
import { fetchOpsRank } from "../integrations/open-page-score-client";
import { searchUsageSummary, serperBalance } from "../discovery/search-usage";
import { rawWebSearch } from "../discovery/websearch";
import { testOpenPageRankConnection } from "../discovery/open-pagerank-gated";
import { safeFetch } from "../lib/safe-fetch";
import { renderEnabled, renderHtml } from "../lib/render";
import { readSecret, readSetting } from "../routes/settings";
import { cheerioPageTitle } from "./cheerio-html";
import { loadSeoToolRegistry } from "./load-registry";
import { lastSeoToolRunsByTool } from "./tool-runs";
import { logSeoToolRun } from "./tool-runs";
import { safeBoundedCrawl } from "./safe-bounded-crawl";

const PROBE_URL = "https://example.com/";
const PROBE_DOMAIN = "example.com";

export type SeoToolConnectionState = "ok" | "needs_key" | "error" | "untested";
export type SeoToolReadinessState = "ready" | "not_ready";

async function secretConfigured(deps: AppDeps, key: string | undefined): Promise<boolean> {
  if (!key) return true;
  return !!(await readSecret(deps, key));
}

export function deriveToolConnection(
  entry: SeoToolCatalogEntry,
  keyOk: boolean,
  last: { okAt: string | null; errAt: string | null } | undefined,
): SeoToolConnectionState {
  if (entry.needsSecretKey && !keyOk) return "needs_key";
  if (last?.errAt && (!last.okAt || last.errAt > last.okAt)) return "error";
  if (last?.okAt) return "ok";
  return "untested";
}

export function deriveToolReadiness(
  entry: SeoToolCatalogEntry,
  connection: SeoToolConnectionState,
  lastOkAt: string | null,
): SeoToolReadinessState {
  if (entry.operationalStatus !== "ready") return "not_ready";
  if (connection === "needs_key") return "not_ready";
  if (!lastOkAt) return "not_ready";
  return "ready";
}

export async function buildSeoToolsHubDto(deps: AppDeps) {
  const registry = await loadSeoToolRegistry(deps);
  const plan = buildSeoOrchestratorPlan(registry, registry.orchestratorMode);
  const search = await searchUsageSummary(deps);
  const provider = String(await readSetting(deps.db, "discovery.webSearchProvider"));
  const balance = provider === "serper" ? await serperBalance(deps) : null;
  const runs = await lastSeoToolRunsByTool(deps, SEO_TOOL_CATALOG.map((t) => t.id));
  const aiReady = !!(await aiConfig(deps));
  const activeAi = await activeProvider(deps);

  const tools = await Promise.all(
    SEO_TOOL_CATALOG.map(async (t) => {
      const keyOk = await secretConfigured(deps, t.needsSecretKey);
      const enabled = isToolEnabled(registry, t.id);
      const last = runs.get(t.id);
      const connection = deriveToolConnection(t, keyOk, last);
      const readiness = deriveToolReadiness(t, connection, last?.okAt ?? null);
      const operational = t.operationalStatus === "ready";
      return {
        id: t.id,
        category: t.category,
        categoryLabel: SEO_TOOL_CATEGORY_LABELS[t.category],
        labelFa: t.labelFa,
        purposeFa: t.purposeFa,
        signal: t.signal,
        operationalStatus: t.operationalStatus,
        costKind: t.costKind,
        costNoteFa: t.costNoteFa,
        needsSecretKey: t.needsSecretKey,
        docsUrl: t.docsUrl,
        keyHelpUrl: t.keyHelpUrl,
        operational,
        enabled: operational ? enabled : false,
        priority: registry.tools[t.id]?.priority ?? t.defaultPriority,
        keyConfigured: keyOk,
        connection,
        readiness,
        lastOkAt: last?.okAt ?? null,
        lastErrorAt: last?.errAt ?? null,
        lastErrorMessage: last?.errMessage ?? null,
      };
    }),
  );

  const connectionCounts = { ok: 0, needs_key: 0, error: 0, untested: 0 };
  const readinessCounts = { ready: 0, not_ready: 0 };
  for (const t of tools) {
    connectionCounts[t.connection] += 1;
    readinessCounts[t.readiness] += 1;
  }

  return {
    registry,
    executionModeWiredToDiscovery: true,
    orchestratorPlan: {
      mode: registry.orchestratorMode,
      onPage: plan.onPage.map((x) => x.id),
      offPage: plan.offPage.map((x) => x.id),
      technical: plan.technical.map((x) => x.id),
    },
    summary: {
      enabledCount: tools.filter((t) => t.enabled).length,
      totalCount: tools.length,
      connection: connectionCounts,
      readiness: readinessCounts,
    },
    aiProviderReady: aiReady,
    aiProviderName: activeAi?.name ?? null,
    searchProvider: provider,
    searchUsage: { ...search, balance },
    categories: SEO_TOOL_CATEGORY_LABELS,
    tools,
  };
}

export type TestSeoToolOpts = { confirmPaid?: boolean };

export async function testSeoToolById(deps: AppDeps, toolId: string, signal?: AbortSignal, opts: TestSeoToolOpts = {}) {
  const entry = SEO_TOOL_CATALOG.find((t) => t.id === toolId) as SeoToolCatalogEntry | undefined;
  if (!entry) return { ok: false, message: "ابزار ناشناخته" };
  const t0 = Date.now();
  const finish = async (status: "ok" | "error" | "skipped", ok: boolean, message: string, extra?: { httpStatus?: number; errorCode?: string }) => {
    await logSeoToolRun(deps, {
      toolId,
      domain: PROBE_DOMAIN,
      status,
      message,
      durationMs: Date.now() - t0,
      httpStatus: extra?.httpStatus ?? null,
      errorCode: extra?.errorCode ?? null,
    });
    return { ok, message, ms: Date.now() - t0 };
  };

  switch (toolId) {
    case "open_pagerank": {
      const r = await testOpenPageRankConnection(deps, signal);
      return finish(r.ok ? "ok" : "error", r.ok, r.message);
    }
    case "ahrefs_dr": {
      const key = await readSecret(deps, "seo.ahrefsApiKey");
      if (!key) return finish("skipped", false, "کلید Ahrefs تنظیم نشده است");
      const r = await testAhrefsConnection(key, signal);
      return finish(r.ok ? "ok" : "error", r.ok, r.message);
    }
    case "serper_search": {
      const searchProvider = String(await readSetting(deps.db, "discovery.webSearchProvider"));
      if (searchProvider === "none") return finish("skipped", false, "جست‌وجوی وب در تنظیمات خاموش است");
      if (!(await readSecret(deps, "discovery.webSearchKey"))) return finish("skipped", false, "کلید جست‌وجو تنظیم نشده است");
      if (!opts.confirmPaid) {
        return finish("skipped", false, "برای تست زنده یک اعتبار مصرف می‌شود؛ با تأیید دوباره بزنید");
      }
      try {
        const r = await rawWebSearch(deps, "تریبون فروشگاه", signal, { purpose: "test" });
        return finish(r.hits.length > 0 ? "ok" : "error", r.hits.length > 0, r.hits.length ? `${r.hits.length} نتیجه دریافت شد` : "پاسخ بدون نتیجه");
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return finish("error", false, msg);
      }
    }
    case "triboon_onpage": {
      const res = await safeFetch(PROBE_URL, { signal });
      if (res.status < 200 || res.status >= 400 || !res.text?.length) return finish("error", false, "دریافت HTML ناموفق بود");
      return finish("ok", true, `HTML دریافت شد (${res.text.length} بایت)`);
    }
    case "triboon_technical": {
      const res = await safeFetch(PROBE_URL, { signal });
      if (res.status < 200 || res.status >= 400) return finish("error", false, "دریافت صفحه ناموفق بود");
      return finish("ok", true, `وضعیت HTTP ${res.status}`);
    }
    case "cheerio_parse": {
      const res = await safeFetch(PROBE_URL, { signal });
      if (res.status < 200 || res.status >= 400 || !res.text) return finish("error", false, "دریافت HTML ناموفق بود");
      const title = cheerioPageTitle(res.text);
      return finish("ok", true, title ? `عنوان: ${title.slice(0, 80)}` : "پارس HTML انجام شد");
    }
    case "openpagescore": {
      const r = await fetchOpsRank(PROBE_DOMAIN);
      if (!r.ok) return finish("error", false, "reason" in r ? r.reason : "خطا");
      return finish("ok", true, r.kind === "not_found" ? "API پاسخ داد (دامنه نمونه در گراف نیست)" : "رتبهٔ OpenPageScore دریافت شد");
    }
    case "playwright_render": {
      if (!renderEnabled()) return finish("skipped", false, "رندر مرورگر با RENDER_ENABLED=0 خاموش است");
      const rendered = await renderHtml(PROBE_URL, { timeoutMs: 25_000 });
      if (!rendered?.html) return finish("error", false, "رندر Playwright ناموفق بود");
      return finish("ok", true, `رندر شد (${rendered.html.length} بایت HTML)`);
    }
    case "crawlee_crawl": {
      const r = await safeBoundedCrawl(PROBE_URL, { maxPages: 2, signal });
      if (r.error) return finish("error", false, r.error);
      if (r.fetched < 1) return finish("error", false, "هیچ صفحه‌ای دریافت نشد");
      return finish("ok", true, `${r.fetched} صفحه با safeFetch (هم‌دامنه)`);
    }
    case "google_psi": {
      const key = await readSecret(deps, "seo.pageSpeedApiKey");
      if (!key) return finish("skipped", false, "کلید PageSpeed تنظیم نشده است");
      const r = await fetchPageSpeedInsights(key, PROBE_URL, signal);
      if (!r.ok) return finish("error", false, r.reason, { httpStatus: r.httpStatus ?? undefined });
      const perf = r.scores.performance;
      return finish("ok", true, perf != null ? `عملکرد Lighthouse: ${perf}` : "PSI پاسخ داد");
    }
    case "google_lighthouse": {
      const key = await readSecret(deps, "seo.pageSpeedApiKey");
      if (!key) return finish("skipped", false, "کلید PageSpeed (مشترک با PSI) تنظیم نشده است");
      const r = await fetchPageSpeedInsights(key, PROBE_URL, signal);
      if (!r.ok) return finish("error", false, r.reason, { httpStatus: r.httpStatus ?? undefined });
      const seo = r.scores.seo;
      return finish("ok", true, seo != null ? `نمرهٔ سئو Lighthouse: ${seo}` : "دادهٔ Lighthouse از PSI دریافت شد");
    }
    case "google_crux": {
      const key = await readSecret(deps, "seo.cruxApiKey");
      if (!key) return finish("skipped", false, "کلید CrUX تنظیم نشده است");
      const r = await fetchCruxRecord(key, PROBE_DOMAIN, signal);
      if (!r.ok) return finish("error", false, r.reason, { httpStatus: r.httpStatus ?? undefined });
      return finish("ok", true, r.hasData ? "دادهٔ میدانی CrUX موجود است" : "API معتبر؛ دادهٔ میدانی برای دامنهٔ نمونه نیست");
    }
    default:
      return finish("error", false, "تست این ابزار پیاده‌سازی نشده است");
  }
}