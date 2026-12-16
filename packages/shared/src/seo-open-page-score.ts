/* OpenPageScore / Common Crawl — دادهٔ off-page در سطح دامنه (بدون URL/anchor) */

import type { SeoDataKind, SeoField } from "./seo-analysis";
import { registrableDomain } from "./seo";

export const OPS_PROVIDER = "openpagescore" as const;
export const OPS_SOURCE_LABEL = "OpenPageScore / Common Crawl";

export const OPS_CACHE_MS = 30 * 86_400_000;
export const OPS_NOT_FOUND_CACHE_MS = 7 * 86_400_000;
export const OPS_MAX_REFERRING_DOMAINS = 50;
export const OPS_MAX_HISTORY_POINTS = 40;
export const OPS_PROVIDER_MAX_PER_MINUTE = 10;
export const OPS_MANUAL_MIN_INTERVAL_MS = 60_000;
export const OPS_MAX_RESPONSE_BYTES = 768_000;
export const OPS_FETCH_TIMEOUT_MS = 35_000;

export type OpsDomainMatch = "exact" | "parent_domain" | string;

export interface OpsReferringDomainSample {
  domain: string;
  openpageScore: number | null;
  lastSeen: string | null;
}

export interface OpsHistoryPoint {
  period: string;
  domainsIn: number | null;
  present: boolean;
}

export interface OpsReleaseScores {
  release: string | null;
  openpageScore: number | null;
  pagerankScore: number | null;
  crawlPriority: number | null;
  domainsIn: number | null;
  domainsOut: number | null;
  inLatest: boolean | null;
}

export interface OpsAggregatedScores {
  releases: number;
  of: number;
  periods: string[];
  openpageScore: number | null;
  pagerankScore: number | null;
  crawlPriority: number | null;
}

export type OpsRecordStatus = "ok" | "not_found";

export interface SeoOpenPageScorePayload {
  status: OpsRecordStatus;
  source: typeof OPS_PROVIDER;
  confidence: "inferred";
  queryDomain: string;
  matchedDomain: string;
  domainMatch: OpsDomainMatch;
  datasetVersion: string | null;
  fetchedAt: string;
  latest: OpsReleaseScores;
  aggregated: OpsAggregatedScores;
  referringDomains: {
    total: number | null;
    samples: OpsReferringDomainSample[];
    irInSamples: number;
  };
  history: OpsHistoryPoint[];
  /** بدون link_profile و سایر فیلدهای experimental */
}

export type SeoOpenPageScoreField = SeoField<SeoOpenPageScorePayload | null>;

export function opsCacheFresh(fetchedAt: string | undefined, status: OpsRecordStatus, now = Date.now()): boolean {
  if (!fetchedAt) return false;
  const t = Date.parse(fetchedAt);
  if (!Number.isFinite(t)) return false;
  const ttl = status === "not_found" ? OPS_NOT_FOUND_CACHE_MS : OPS_CACHE_MS;
  return now - t < ttl;
}

export function shouldRunStandaloneOpsRefresh(fetchedAt: string | undefined, status: OpsRecordStatus, now = Date.now()): boolean {
  return !opsCacheFresh(fetchedAt, status, now);
}

export function normalizeOpsQueryDomain(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase().replace(/^www\./, "");
  if (!trimmed || trimmed.length > 253) return null;
  let host = trimmed;
  try {
    if (/^https?:\/\//i.test(trimmed)) host = new URL(trimmed).hostname.toLowerCase();
  } catch { return null; }
  host = host.replace(/^www\./, "").split("/")[0] ?? "";
  if (!host || !/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(host)) return null;
  return registrableDomain(host);
}

const scoreNum = (v: unknown): number | null => {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  if (v < 0 || v > 100) return null;
  return Math.round(v * 10) / 10;
};

const intOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);

export function parseOpsRankBody(body: unknown):
  | { ok: true; status: "ok"; data: Record<string, unknown> }
  | { ok: true; status: "not_found" }
  | { ok: false; reason: string } {
  if (!body || typeof body !== "object") return { ok: false, reason: "پاسخ نامعتبر" };
  const o = body as Record<string, unknown>;
  if (o.error === "not_found") return { ok: true, status: "not_found" };
  if (typeof o.domain !== "string" || !o.domain) return { ok: false, reason: "پاسخ rank ناقص است" };
  return { ok: true, status: "ok", data: o };
}

export function buildOpsPayloadFromApi(opts: {
  queryDomain: string;
  fetchedAt: string;
  rank: Record<string, unknown>;
  links: Record<string, unknown> | null;
  history: Record<string, unknown> | null;
}): SeoOpenPageScorePayload {
  const rank = opts.rank;
  const avg = (rank.average && typeof rank.average === "object" ? rank.average : {}) as Record<string, unknown>;
  const latestRaw = (rank.latest && typeof rank.latest === "object" ? rank.latest : {}) as Record<string, unknown>;
  const periods = Array.isArray(avg.periods) ? avg.periods.filter((p): p is string => typeof p === "string").slice(0, 8) : [];

  const samples: OpsReferringDomainSample[] = [];
  let total: number | null = null;
  if (opts.links && Array.isArray(opts.links.domains)) {
    total = intOrNull(opts.links.total);
    for (const row of opts.links.domains.slice(0, OPS_MAX_REFERRING_DOMAINS)) {
      if (!row || typeof row !== "object") continue;
      const d = row as Record<string, unknown>;
      if (typeof d.domain !== "string" || !d.domain) continue;
      samples.push({
        domain: d.domain,
        openpageScore: scoreNum(d.openpage_score ?? d.openpageScore),
        lastSeen: typeof d.last_seen === "string" ? d.last_seen : typeof d.lastSeen === "string" ? d.lastSeen : null,
      });
    }
  }

  const history: OpsHistoryPoint[] = [];
  if (opts.history && Array.isArray(opts.history.points)) {
    for (const pt of opts.history.points.slice(-OPS_MAX_HISTORY_POINTS)) {
      if (!pt || typeof pt !== "object") continue;
      const p = pt as Record<string, unknown>;
      const period = typeof p.period === "string" ? p.period : "";
      if (!period) continue;
      history.push({
        period,
        present: p.present !== false,
        domainsIn: intOrNull(p.domains_in ?? p.domainsIn),
      });
    }
  }

  const irInSamples = samples.filter((s) => s.domain.endsWith(".ir")).length;

  return {
    status: "ok",
    source: OPS_PROVIDER,
    confidence: "inferred",
    queryDomain: opts.queryDomain,
    matchedDomain: String(rank.domain),
    domainMatch: typeof rank.match === "string" ? rank.match : "exact",
    datasetVersion: typeof rank.release === "string" ? rank.release : null,
    fetchedAt: opts.fetchedAt,
    latest: {
      release: typeof rank.release === "string" ? rank.release : null,
      openpageScore: scoreNum(latestRaw.openpage_score ?? rank.openpage_score),
      pagerankScore: scoreNum(latestRaw.pagerank_score ?? rank.pagerank_score),
      crawlPriority: scoreNum(latestRaw.crawl_priority ?? rank.crawl_priority),
      domainsIn: intOrNull(rank.domains_in),
      domainsOut: intOrNull(rank.domains_out),
      inLatest: rank.in_latest === true || rank.in_latest === false ? rank.in_latest : null,
    },
    aggregated: {
      releases: intOrNull(avg.releases) ?? 0,
      of: intOrNull(avg.of) ?? 0,
      periods,
      openpageScore: scoreNum(rank.openpage_score),
      pagerankScore: scoreNum(rank.pagerank_score),
      crawlPriority: scoreNum(rank.crawl_priority),
    },
    referringDomains: { total, samples, irInSamples },
    history,
  };
}

export function buildOpsNotFoundPayload(queryDomain: string, fetchedAt: string): SeoOpenPageScorePayload {
  return {
    status: "not_found",
    source: OPS_PROVIDER,
    confidence: "inferred",
    queryDomain,
    matchedDomain: queryDomain,
    domainMatch: "exact",
    datasetVersion: null,
    fetchedAt,
    latest: {
      release: null,
      openpageScore: null,
      pagerankScore: null,
      crawlPriority: null,
      domainsIn: null,
      domainsOut: null,
      inLatest: null,
    },
    aggregated: { releases: 0, of: 0, periods: [], openpageScore: null, pagerankScore: null, crawlPriority: null },
    referringDomains: { total: null, samples: [], irInSamples: 0 },
    history: [],
  };
}

export function payloadToOpenPageScoreField(payload: SeoOpenPageScorePayload | null, opts?: { fromCache?: boolean; note?: string }): SeoOpenPageScoreField {
  if (!payload) {
    return { value: null, kind: "unavailable", note: opts?.note ?? "دادهٔ OpenPageScore در دسترس نیست" };
  }
  const kind: SeoDataKind = payload.status === "not_found" ? "unavailable" : "inferred";
  let note = opts?.note;
  if (!note && payload.status === "not_found") note = "این دامنه در چهار انتشار اخیر Common Crawl دیده نشده است";
  if (!note && opts?.fromCache) note = "از کش محلی (بدون درخواست تازه)";
  if (!note && payload.status === "ok") note = "گراف دامنه‌ای Common Crawl؛ نه لینک زنده یا رپورتاژ تأییدشده";
  return { value: payload, kind, note };
}

/** نگاشت یک ردیف bulk به payload ذخیرهٔ مشترک (هم‌راستا با opsProfileScore) */
export function buildOpsPayloadFromBulkRow(
  domain: string,
  fetchedAt: string,
  row: { openpage_score?: number; domains_in?: number },
  release?: string | null,
): SeoOpenPageScorePayload {
  const score = scoreNum(row.openpage_score);
  return {
    status: "ok",
    source: OPS_PROVIDER,
    confidence: "inferred",
    queryDomain: domain,
    matchedDomain: domain,
    domainMatch: "exact",
    datasetVersion: release ?? null,
    fetchedAt,
    latest: {
      release: release ?? null,
      openpageScore: score,
      pagerankScore: null,
      crawlPriority: null,
      domainsIn: intOrNull(row.domains_in),
      domainsOut: null,
      inLatest: null,
    },
    aggregated: {
      releases: 0,
      of: 0,
      periods: [],
      openpageScore: score,
      pagerankScore: null,
      crawlPriority: null,
    },
    referringDomains: { total: intOrNull(row.domains_in), samples: [], irInSamples: 0 },
    history: [],
  };
}

export function parseOpsBulkBody(body: unknown):
  | { ok: true; results: { query: string; status: string; domain?: string; openpage_score?: number; domains_in?: number }[]; release?: string }
  | { ok: false; reason: string } {
  if (!body || typeof body !== "object") return { ok: false, reason: "پاسخ bulk نامعتبر" };
  const o = body as Record<string, unknown>;
  if (!Array.isArray(o.results)) return { ok: false, reason: "پاسخ bulk ناقص است" };
  const results = o.results.map((r) => {
    const row = r as Record<string, unknown>;
    return {
      query: String(row.query ?? ""),
      status: String(row.status ?? "invalid"),
      domain: typeof row.domain === "string" ? row.domain : undefined,
      openpage_score: typeof row.openpage_score === "number" ? row.openpage_score : undefined,
      domains_in: typeof row.domains_in === "number" ? row.domains_in : undefined,
    };
  });
  return { ok: true, results, release: typeof o.release === "string" ? o.release : undefined };
}