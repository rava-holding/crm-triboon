import {
  OPS_FETCH_TIMEOUT_MS,
  OPS_MAX_REFERRING_DOMAINS,
  OPS_MAX_RESPONSE_BYTES,
  parseOpsBulkBody,
  parseOpsRankBody,
} from "@triboon/shared";

export const OPEN_PAGE_SCORE_API_BASE = "https://openpagescore.com/api/v1";

export type OpsHttpResult =
  | { ok: true; status: number; json: unknown; bytes: number }
  | { ok: false; status: number | null; transient: boolean; reason: string; retryAfterSec?: number };

export type OpsFetchLike = (url: string, init?: RequestInit) => Promise<Response>;

function parseRetryAfter(h: string | null): number | undefined {
  if (!h) return undefined;
  const n = Number(h);
  if (Number.isFinite(n) && n >= 0) return Math.ceil(n);
  const t = Date.parse(h);
  if (Number.isFinite(t)) return Math.max(1, Math.ceil((t - Date.now()) / 1000));
  return undefined;
}

export async function opsHttpGet(url: string, fetchImpl: OpsFetchLike = fetch): Promise<OpsHttpResult> {
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(OPS_FETCH_TIMEOUT_MS), headers: { Accept: "application/json" } });
    const buf = await res.arrayBuffer();
    const bytes = buf.byteLength;
    if (bytes > OPS_MAX_RESPONSE_BYTES) {
      return { ok: false, status: res.status, transient: false, reason: "حجم پاسخ بیش از حد مجاز" };
    }
    if (res.status === 429) {
      return {
        ok: false,
        status: 429,
        transient: true,
        reason: "محدودیت نرخ OpenPageScore",
        retryAfterSec: parseRetryAfter(res.headers.get("retry-after")) ?? 60,
      };
    }
    if (res.status >= 500) return { ok: false, status: res.status, transient: true, reason: `خطای سرور (${res.status})` };
    const text = new TextDecoder().decode(buf);
    let json: unknown = null;
    try { json = text ? JSON.parse(text) : null; } catch { return { ok: false, status: res.status, transient: false, reason: "JSON نامعتبر" }; }
    return { ok: true, status: res.status, json, bytes };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const transient = /timeout|abort|fetch failed|network|econnreset/i.test(msg);
    return { ok: false, status: null, transient, reason: transient ? "خطای موقت شبکه" : msg };
  }
}

export async function fetchOpsRank(domain: string, fetchImpl?: OpsFetchLike) {
  const url = `${OPEN_PAGE_SCORE_API_BASE}/rank?domain=${encodeURIComponent(domain)}`;
  const res = await opsHttpGet(url, fetchImpl);
  if (!res.ok) return res;
  if (res.status === 404) {
    const parsed = parseOpsRankBody(res.json);
    if (parsed.ok && parsed.status === "not_found") return { ok: true as const, kind: "not_found" as const };
  }
  if (res.status !== 200) return { ok: false as const, status: res.status, transient: res.status >= 500, reason: `rank HTTP ${res.status}` };
  const parsed = parseOpsRankBody(res.json);
  if (!parsed.ok) return { ok: false as const, status: res.status, transient: false, reason: parsed.reason };
  if (parsed.status === "not_found") return { ok: true as const, kind: "not_found" as const };
  return { ok: true as const, kind: "ok" as const, data: parsed.data };
}

export async function fetchOpsLinks(domain: string, fetchImpl?: OpsFetchLike) {
  const url = `${OPEN_PAGE_SCORE_API_BASE}/links?domain=${encodeURIComponent(domain)}&direction=in&limit=${OPS_MAX_REFERRING_DOMAINS}`;
  const res = await opsHttpGet(url, fetchImpl);
  if (!res.ok) return res;
  if (res.status !== 200) return { ok: false as const, status: res.status, transient: res.status >= 500, reason: `links HTTP ${res.status}` };
  if (!res.json || typeof res.json !== "object") return { ok: false as const, status: res.status, transient: false, reason: "links نامعتبر" };
  return { ok: true as const, data: res.json as Record<string, unknown> };
}

export async function fetchOpsHistory(domain: string, fetchImpl?: OpsFetchLike) {
  const url = `${OPEN_PAGE_SCORE_API_BASE}/history?domain=${encodeURIComponent(domain)}`;
  const res = await opsHttpGet(url, fetchImpl);
  if (!res.ok) return res;
  if (res.status !== 200) return { ok: false as const, status: res.status, transient: res.status >= 500, reason: `history HTTP ${res.status}` };
  if (!res.json || typeof res.json !== "object") return { ok: false as const, status: res.status, transient: false, reason: "history نامعتبر" };
  return { ok: true as const, data: res.json as Record<string, unknown> };
}

/** برای استفادهٔ گروهی آینده — در مسیر دستی فعلی فراخوانی نمی‌شود */
export async function fetchOpsBulk(domains: string[], fetchImpl?: OpsFetchLike) {
  const list = domains.slice(0, 200).join(",");
  const url = `${OPEN_PAGE_SCORE_API_BASE}/bulk?domains=${encodeURIComponent(list)}`;
  const res = await opsHttpGet(url, fetchImpl);
  if (!res.ok) return res;
  if (res.status !== 200) return { ok: false as const, status: res.status, transient: res.status >= 500, reason: `bulk HTTP ${res.status}` };
  const parsed = parseOpsBulkBody(res.json);
  if (!parsed.ok) return { ok: false as const, status: res.status, transient: false, reason: parsed.reason };
  return { ok: true as const, data: parsed };
}