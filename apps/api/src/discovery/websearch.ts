import { slowOffpage } from "./offpage-capacity";
import { normalizeDomain, faNum } from "@triboon/shared";
import type { AppDeps } from "../context";
import { readSecret, readSetting } from "../routes/settings";
import { normalizeDiscoveryCandidateName } from "@triboon/shared";
import type { FoundShop } from "./sources";
import { recordSearch } from "./search-usage";
import {
  assertPaidWebSearchAllowed,
  finalizeBudgetReservation,
  isBudgetReserveOwner,
  loadPaidBudgetPolicy,
  annotateBudgetReservationReconciliation,
  markBudgetReservationProviderDispatched,
  releaseBudgetReservation,
  reserveAcquireReplay,
  waitForBudgetReservationComplete,
} from "./paid-budget-hub";
import { conservativeSearchReserveUsd } from "@triboon/shared";
import { withSearchExcludes } from "./known";
import { classifySearchFailure, type SearchErrorKind } from "./search-error";
import { jobSearchDedupeKey, type JobSearchDedupe } from "./job-search-dedupe";
import {
  buildProviderIdempotencyKey,
  classifySearchBilling,
  isSearchRetryableAfterDispatch,
} from "./search-billing";

const SOCIAL = /(^|\.)(instagram|facebook|twitter|x|linkedin|youtube|aparat|telegram|t|wikipedia|pinterest|tiktok|google|bing)\.(com|org|ir|me|net)$/i;

import { commercialResult } from "./commercial";
export interface WebHit { link: string; title: string; snippet?: string }

/** نتایج جست‌وجو → فروشگاه‌های کاندید (دامنهٔ یکتا، بدون شبکه‌های اجتماعی؛ بازارچه‌ها در runner حذف می‌شوند). */
export function hitsToShops(hits: WebHit[], source: string, query?: string): FoundShop[] {
  const out = new Map<string, FoundShop>();
  for (const h of hits) {
    const domain = normalizeDomain(h.link);
    if (!domain || SOCIAL.test(domain)) continue;
    const previous = out.get(domain);
    const snippet = typeof h.snippet === "string" ? h.snippet.slice(0, 350) : "";
    if (previous && (commercialResult(previous.evidence, previous.pageUrl, previous.snippet)
        || !commercialResult(h.title, h.link, snippet))) continue;
    const rawTitle = h.title.replace(/\s+[-|–].*$/, "").trim() || domain;
    out.set(domain, { ...(snippet ? { snippet } : {}), pageUrl: /^https?:\/\//i.test(h.link) ? h.link : undefined, name: normalizeDiscoveryCandidateName(rawTitle, domain), city: null, domain, source, evidence: h.title.slice(0, 200), ...(query ? { queries: [query] } : {}) });
  }
  return [...out.values()];
}

/** جست‌وجوی خام (بدون پیشوند «خرید») با API رسمی؛ خروجی لینک و عنوان. */
export interface SearchMeta {
  purpose?: "seo" | "seo_insights" | "discovery" | "discovery_backlink" | "enrichment_offpage" | "test";
  requestId?: number | null;
  jobId?: number | null;
  excludeDomains?: string[];
  page?: number;
  /** dedupe در محدودهٔ همان job */
  searchDedupe?: JobSearchDedupe;
  reviewKey?: string;
}

export function webSearchSeoCacheScope(provider: string): string {
  if (provider === "google_cse") return "gl=ir|lr=lang_fa|num=10";
  if (provider === "serper") return "hl=fa|gl=ir|num=10";
  if (provider === "serpapi") return "hl=fa|gl=ir|num=20";
  return "default";
}

export function webSearchSeoCacheProvider(provider: string): string {
  return `${provider}|${webSearchSeoCacheScope(provider)}`;
}

async function recordSearchResult(
  db: AppDeps["db"],
  provider: string,
  meta: SearchMeta,
  q: string,
  ok: boolean,
  extra: { errorKind?: SearchErrorKind | null; httpStatus?: number | null; cacheHit?: boolean; credits?: number } = {},
) {
  await recordSearch(db, {
    provider,
    purpose: meta.purpose ?? "discovery",
    query: q,
    ok,
    requestId: meta.requestId,
    jobId: meta.jobId,
    errorKind: extra.errorKind ?? null,
    httpStatus: extra.httpStatus ?? null,
    cacheHit: extra.cacheHit === true,
    credits: extra.credits,
  });
}

/** جست‌وجوی خام با ثبت مصرف، dedupe و تشخیص خطا. */
export async function rawWebSearch(deps: AppDeps, q: string, signal?: AbortSignal, meta: SearchMeta = {}): Promise<{ provider: string; hits: WebHit[] }> {
  const provider = String(await readSetting(deps.db, "discovery.webSearchProvider"));
  if (provider === "none") return { provider, hits: [] };
  const page = meta.page ?? 1;
  const purpose = meta.purpose ?? "discovery";
  const scope = meta.reviewKey && (purpose === "discovery_backlink" || purpose === "enrichment_offpage")
    ? purpose + "|review=" + meta.reviewKey : purpose;
  // A completed billing reservation can replay its response indefinitely.
  // Limit that replay to retries of this job. SEO caches keep their own TTL.
  const jobScope = meta.jobId != null && (purpose === "discovery" || purpose === "discovery_backlink")
    ? `${scope}|job=${meta.jobId}` : scope;
  const dedupeKey = jobSearchDedupeKey(provider, jobScope, q, page);

  if (meta.searchDedupe?.has(dedupeKey)) {
    try {
      const r = await meta.searchDedupe.get(dedupeKey)!;
      await recordSearchResult(deps.db, provider, meta, q, true, { cacheHit: true, credits: 0 });
      return r;
    } catch (e) {
      throw e;
    }
  }

  const once = async (attempt: 0 | 1): Promise<{ provider: string; hits: WebHit[] }> => {
    if (signal?.aborted) {
      const c = classifySearchFailure(signal.reason, null);
      await recordSearchResult(deps.db, provider, meta, q, false, { errorKind: c.kind, httpStatus: c.httpStatus, credits: 0 });
      throw signal.reason ?? new Error("لغو شد");
    }
    const reserveKey = buildProviderIdempotencyKey(dedupeKey, attempt);
    let gate;
    try {
      gate = await assertPaidWebSearchAllowed(deps, {
        jobId: meta.jobId,
        requestId: meta.requestId,
        credits: 1,
        idempotencyKey: reserveKey,
      });
    } catch (e) {
      const c = classifySearchFailure(e, null);
      await recordSearchResult(deps.db, provider, meta, q, false, { errorKind: c.kind, httpStatus: c.httpStatus, credits: 0 });
      throw e;
    }
    const policy = await loadPaidBudgetPolicy(deps);
    const reserveUsd = gate?.reserveUsd ?? conservativeSearchReserveUsd(1, policy) ?? 0;
    const ledgerReserve = !!gate?.ledger;
    const leaseToken = gate && isBudgetReserveOwner(gate.acquire) ? gate.acquire.leaseToken : "";
    if (gate && reserveAcquireReplay(gate.acquire)) {
      const prior = gate.acquire.kind === "duplicate" ? gate.acquire.resultJson : null;
      if (prior && typeof prior === "object" &&
          (("reconciliation" in prior && prior.reconciliation === true) || ("failed" in prior && prior.failed === true))) {
        throw new HeldSearchError("نتیجهٔ جست‌وجوی قبلی قطعی نیست و درخواست تکرار نشد", false);
      }
      const cached = await waitForBudgetReservationComplete(deps, gate.key, { timeoutMs: 15_000 });
      if (cached && typeof cached === "object" && cached != null && "provider" in cached && "hits" in cached) {
        await recordSearchResult(deps.db, provider, meta, q, true, { cacheHit: true, credits: 0 });
        return cached as { provider: string; hits: WebHit[] };
      }
      throw new HeldSearchError("درخواست جست‌وجوی هم‌نام در حال اجراست یا نتیجهٔ آن نامشخص است", false);
    }
    let dispatched = false;
    try {
      await assertProviderConfigured(deps, provider);
      if (ledgerReserve && leaseToken) {
        dispatched = await markBudgetReservationProviderDispatched(deps, gate!.key, leaseToken);
        if (!dispatched) throw new HeldSearchError("رزرو هم‌نام به Provider رسیده؛ فراخوانی مجدد متوقف شد", false);
      }
      const r = await providerSearch(deps, provider, q, signal, page);
      await recordSearchResult(deps.db, provider, meta, q, true, { cacheHit: false });
      if (ledgerReserve && leaseToken) await finalizeBudgetReservation(deps, gate!.key, reserveUsd, leaseToken, r);
      return r;
    } catch (e) {
      if (e instanceof HeldSearchError) throw e;
      const http = e instanceof ProviderHttpError ? e.httpStatus : null;
      if (http === 429) slowOffpage(deps);
      const c = classifySearchFailure(e, http);
      const retryable = isSearchRetryableAfterDispatch({ dispatched, purpose, httpStatus: http, error: e });
      const billing = classifySearchBilling({
        dispatched,
        succeeded: false,
        httpStatus: c.httpStatus,
        errorKind: c.kind,
      });
      const billableCharge = billing.kind === "finalize_billable";
      await recordSearchResult(deps.db, provider, meta, q, false, {
        errorKind: c.kind,
        httpStatus: c.httpStatus,
        credits: billableCharge ? 1 : 0,
      });
      if (ledgerReserve && leaseToken) {
        if (billing.kind === "release_before_dispatch") {
          await releaseBudgetReservation(deps, gate!.key, leaseToken);
        } else if (billing.kind === "finalize_not_billable") {
          await finalizeBudgetReservation(deps, gate!.key, 0, leaseToken, {
            failed: true, http, billable: false, billingReason: billing.reason,
          });
        } else if (billing.kind === "finalize_billable") {
          await finalizeBudgetReservation(deps, gate!.key, reserveUsd, leaseToken, {
            failed: true, http, billable: true,
          });
        } else {
          await annotateBudgetReservationReconciliation(deps, gate!.key, leaseToken, {
            reconciliation: true,
            billingReason: billing.reason,
            http,
            errorKind: c.kind,
          });
        }
      }
      const message = e instanceof Error ? e.message : c.message;
      if (dispatched) throw new HeldSearchError(message, retryable);
      throw e instanceof Error ? e : new Error(message);
    }
  };

  const exec = async (): Promise<{ provider: string; hits: WebHit[] }> => {
    try {
      return await once(0);
    } catch (e) {
      if (e instanceof HeldSearchError && e.retryable) return once(1);
      throw e;
    }
  };

  const pending = exec().catch((e) => {
    meta.searchDedupe?.delete(dedupeKey);
    throw e;
  });
  meta.searchDedupe?.set(dedupeKey, pending);
  return pending;
}

class ProviderHttpError extends Error {
  httpStatus: number;
  constructor(provider: string, status: number, detail?: string) {
    super(`${provider} ${status}${detail ? `: ${detail}` : ""}`);
    this.httpStatus = status;
  }
}

/** خطای پس از خروج درخواست؛ رزرو آزاد نمی‌شود. retryable فقط برای پاسخ قطعی ۵xx است. */
class HeldSearchError extends Error {
  readonly searchReservationHeld = true;
  constructor(message: string, readonly retryable: boolean) {
    super(message);
  }
}

async function assertProviderConfigured(deps: AppDeps, provider: string): Promise<void> {
  const key = await readSecret(deps, "discovery.webSearchKey");
  if (!key) throw new ProviderHttpError("جست‌وجو", 401, "کلید در تنظیمات وارد نشده است");
  if (provider === "google_cse") {
    const cx = String(await readSetting(deps.db, "discovery.googleCx")).trim();
    if (!cx) throw new ProviderHttpError("گوگل", 400, "شناسه cx وارد نشده است");
  }
}

async function providerSearch(
  deps: AppDeps,
  provider: string,
  q: string,
  signal?: AbortSignal,
  page = 1,
): Promise<{ provider: string; hits: WebHit[] }> {
  const key = await readSecret(deps, "discovery.webSearchKey");
  if (!key) throw new ProviderHttpError("جست‌وجو", 401, "کلید در تنظیمات وارد نشده است");
  const safePage = Math.min(10, Math.max(1, Math.floor(page)));
  let hits: WebHit[] = [];
  const relay = String(await readSetting(deps.db, "discovery.searchRelayUrl") ?? "").trim().replace(/\/+$/, "");
  const viaRelay = (service: "serper" | "serpapi", direct: string) => (relay ? `${relay}/${service}${direct.slice(direct.indexOf("/", 8))}` : direct);
  const fetchSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(provider === "google_cse" ? 15_000 : 20_000)]) : AbortSignal.timeout(provider === "google_cse" ? 15_000 : 20_000);

  if (provider === "google_cse") {
    const cx = String(await readSetting(deps.db, "discovery.googleCx")).trim();
    if (!cx) throw new ProviderHttpError("گوگل", 400, "شناسه cx وارد نشده است");
    const url = new URL("https://www.googleapis.com/customsearch/v1");
    const start = safePage > 1 ? String((safePage - 1) * 10 + 1) : undefined;
    const params: Record<string, string> = { key, cx, q, num: "10", gl: "ir", lr: "lang_fa" };
    if (start) params.start = start;
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
    const res = await fetch(url, { signal: fetchSignal });
    const raw = await res.text();
    type GoogleCseJson = { items?: { link: string; title: string }[]; error?: { message?: string } };
    let data: GoogleCseJson | null = null;
    try { data = raw ? JSON.parse(raw) as GoogleCseJson : null; } catch { throw new ProviderHttpError("گوگل", res.status, "پاسخ JSON نامعتبر"); }
    if (!res.ok) throw new ProviderHttpError("گوگل", res.status, data?.error?.message);
    if (data == null && res.ok) throw new ProviderHttpError("گوگل", res.status, "پاسخ JSON نامعتبر");
    hits = data?.items ?? [];
  } else if (provider === "serper") {
    const body: Record<string, unknown> = { q, gl: "ir", hl: "fa", num: 10 };
    if (safePage > 1) body.page = safePage;
    const res = await fetch(viaRelay("serper", "https://google.serper.dev/search"), {
      method: "POST", headers: { "X-API-KEY": key, "content-type": "application/json" }, body: JSON.stringify(body),
      signal: fetchSignal,
    });
    const raw = await res.text();
    type SerperJson = { organic?: { link: string; title: string }[]; message?: string };
    let data: SerperJson | null = null;
    try { data = raw ? JSON.parse(raw) as SerperJson : null; } catch { throw new ProviderHttpError("Serper", res.status, "پاسخ JSON نامعتبر"); }
    if (!res.ok) throw new ProviderHttpError("Serper", res.status, data?.message);
    if (data == null) throw new ProviderHttpError("Serper", res.status, "پاسخ JSON نامعتبر");
    hits = data.organic ?? [];
  } else {
    const url = new URL(viaRelay("serpapi", "https://serpapi.com/search.json"));
    const entries: Record<string, string> = { engine: "google", q, api_key: key, hl: "fa", gl: "ir", num: "20" };
    if (safePage > 1) entries.start = String((safePage - 1) * 10);
    Object.entries(entries).forEach(([k, v]) => url.searchParams.set(k, v));
    const res = await fetch(url, { signal: fetchSignal });
    const raw = await res.text();
    type SerpApiJson = { organic_results?: { link: string; title: string }[]; error?: string };
    let data: SerpApiJson | null = null;
    try { data = raw ? JSON.parse(raw) as SerpApiJson : null; } catch { throw new ProviderHttpError("SerpAPI", res.status, "پاسخ JSON نامعتبر"); }
    if (!res.ok) throw new ProviderHttpError("SerpAPI", res.status, data?.error);
    if (data == null) throw new ProviderHttpError("SerpAPI", res.status, "پاسخ JSON نامعتبر");
    hits = data.organic_results ?? [];
  }
  return { provider, hits };
}

export async function searchWeb(deps: AppDeps, query: string, log: (m: string) => void, signal?: AbortSignal, meta?: SearchMeta & { searchText?: string }): Promise<FoundShop[]> {
  const q = withSearchExcludes(meta?.searchText ?? `خرید ${query}`, meta?.excludeDomains ?? []);
  const { provider, hits } = await rawWebSearch(deps, q, signal, { purpose: "discovery", ...meta });
  if (provider === "none") return [];
  const shops = hitsToShops(hits, provider === "google_cse" ? "google" : provider === "serper" ? "google" : "serpapi", query);
  const pageNote = meta?.page && meta.page > 1 ? ` (صفحه ${faNum(meta.page)}` : "";
  log(`گوگل${pageNote}: ${faNum(shops.length)} دامنه از ${faNum(hits.length)} نتیجه`);
  return shops;
}

export async function discoveryWebSearchSupportsPagination(deps: AppDeps): Promise<boolean> {
  const provider = String(await readSetting(deps.db, "discovery.webSearchProvider"));
  return provider === "serper" || provider === "google_cse" || provider === "serpapi";
}

export function isSearchCreditExhaustedError(e: unknown): boolean {
  return e instanceof Error && /سقف اعتبار جست‌وجوی وب/.test(e.message);
}