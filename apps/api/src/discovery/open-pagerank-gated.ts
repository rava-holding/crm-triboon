import { slowOffpage } from "./offpage-capacity";
import { randomBytes } from "node:crypto";
import { OPEN_PAGE_RANK_USD_FLOOR } from "@triboon/shared";
import type { AppDeps } from "../context";
import { readSecret } from "../routes/settings";
import {
  waitForBudgetReservationComplete,
  beginPaidOpenPageRank,
  markBudgetReservationProviderDispatched,
  OPR_BUDGET_RESULT_V,
  openPageRankScoresToMap,
  parseStoredOpenPageRankResult,
} from "./paid-budget-hub";

const OPR_PROBE_DOMAIN = "example.com";

type OprBulkBody = {
  results?: { domain?: string; found?: boolean; open_page_rank?: number | null }[];
  response?: { status_code?: number; domain?: string; page_rank_decimal?: number | null }[];
};

function parseOprResponse(body: OprBulkBody): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of body.results ?? []) {
    if (r.domain && r.found && typeof r.open_page_rank === "number") {
      out.set(r.domain.toLowerCase().replace(/^www\./, ""), Math.round(r.open_page_rank * 10) / 10);
    }
  }
  if (out.size) return out;
  for (const r of body.response ?? []) {
    if (r.status_code === 200 && r.domain && typeof r.page_rank_decimal === "number") {
      out.set(r.domain.toLowerCase().replace(/^www\./, ""), Math.round(r.page_rank_decimal * 10) / 10);
    }
  }
  return out;
}

function storedFromMap(map: Map<string, number>, httpStatus: number) {
  return { v: OPR_BUDGET_RESULT_V, ...(httpStatus >= 400 ? { httpStatus } : {}), scores: Object.fromEntries(map) };
}

type OprRun = {
  scores: Map<string, number>;
  httpStatus: number | null;
  via: "none" | "cache" | "live" | "skipped" | "error";
};

/** Open PageRank با رزرو ledger؛ فقط مالک به API می‌رسد. */
export async function openPageRankGated(
  deps: AppDeps,
  domains: string[],
  signal?: AbortSignal,
  jobId?: number | null,
): Promise<Map<string, number>> {
  const result = await runOpenPageRank(deps, domains, signal, jobId);
  if (result.via === "error" || result.via === "skipped" ||
      (result.httpStatus != null && result.httpStatus >= 400)) {
    // A held reservation cannot safely be dispatched again.
    throw new Error("پاسخ معتبر اعتبار دامنه دریافت نشد" + (result.httpStatus ? " (" + result.httpStatus + ")" : ""));
  }
  return result.scores;
}

/**
 * تست اتصال فقط با کلیک مدیر. کلید از تنظیمات خوانده می‌شود و همان مسیر رزرو/اجاره استفاده می‌شود.
 * پاسخ هرگز خود کلید را برنمی‌گرداند.
 */
export async function testOpenPageRankConnection(deps: AppDeps, signal?: AbortSignal): Promise<{ ok: boolean; configured: boolean; message: string }> {
  const apiKey = await readSecret(deps, "seo.openPageRankKey");
  if (!apiKey) return { ok: false, configured: false, message: "کلید OpenPageRank تنظیم نشده است" };
  try {
    const ran = await runOpenPageRank(deps, [OPR_PROBE_DOMAIN], signal, null, `opr-conn|${randomBytes(8).toString("hex")}`);
    if (ran.httpStatus === 401 || ran.httpStatus === 403) return { ok: false, configured: true, message: "کلید پذیرفته نشد" };
    if (ran.via === "live" && ran.httpStatus != null && ran.httpStatus >= 200 && ran.httpStatus < 300) {
      return { ok: true, configured: true, message: "اتصال OpenPageRank برقرار است" };
    }
    if (ran.via === "cache" && ran.scores.size > 0) return { ok: true, configured: true, message: "اتصال OpenPageRank برقرار است" };
    if (ran.via === "skipped") return { ok: false, configured: true, message: "درخواست آزمایشی به‌خاطر کنترل بودجه انجام نشد" };
    return { ok: false, configured: true, message: "اتصال به OpenPageRank برقرار نشد" };
  } catch {
    return { ok: false, configured: true, message: "اتصال به OpenPageRank برقرار نشد" };
  }
}

async function runOpenPageRank(
  deps: AppDeps,
  domains: string[],
  signal?: AbortSignal,
  jobId?: number | null,
  idempotencyKey?: string,
): Promise<OprRun> {
  const empty = (via: OprRun["via"]): OprRun => ({ scores: new Map(), httpStatus: null, via });
  const apiKey = await readSecret(deps, "seo.openPageRankKey");
  const uniq = [...new Set(domains.map((d) => d.toLowerCase().replace(/^www\./, "")))].filter(Boolean);
  if (!apiKey || !uniq.length) return empty("none");

  const lease = await beginPaidOpenPageRank(deps, { jobId, domains: uniq, idempotencyKey });
  if (lease.cachedResult) return { scores: openPageRankScoresToMap(lease.cachedResult), httpStatus: lease.cachedResult.httpStatus ?? null, via: "cache" };

  if (lease.inProgressDuplicate) {
    try {
      // Another worker already dispatched this batch. Wait for its result without
      // claiming a new lease or interpreting an in-flight call as missing data.
      const raw = await waitForBudgetReservationComplete(deps, lease.idempotencyKey, { timeoutMs: 5000, pollMs: 100 });
      const parsed = parseStoredOpenPageRankResult(raw);
      if (parsed) return { scores: openPageRankScoresToMap(parsed), httpStatus: parsed.httpStatus ?? null, via: "cache" };
    } catch {
      return empty("error");
    }
    return empty("skipped");
  }

  if (!lease.owner) return empty("skipped");

  if (!lease.ledger) {
    const live = await requestOpenPageRank(apiKey, uniq, signal);
    if (live.status === 429) slowOffpage(deps);
    return { scores: live.ok ? live.scores : new Map(), httpStatus: live.status, via: "live" };
  }

  let dispatched = false;
  try {
    dispatched = await markBudgetReservationProviderDispatched(deps, lease.idempotencyKey, lease.leaseToken);
    if (!dispatched) {
      const raw = await waitForBudgetReservationComplete(deps, lease.idempotencyKey, { timeoutMs: 5000, pollMs: 100 });
      const parsed = parseStoredOpenPageRankResult(raw);
      return parsed
        ? { scores: openPageRankScoresToMap(parsed), httpStatus: parsed.httpStatus ?? null, via: "cache" }
        : empty("skipped");
    }
    const live = await requestOpenPageRank(apiKey, uniq, signal);
    if (live.status === 429) slowOffpage(deps);
    const scores = live.ok ? live.scores : new Map();
    await lease.finalize(OPEN_PAGE_RANK_USD_FLOOR, storedFromMap(scores, live.status));
    return { scores, httpStatus: live.status, via: "live" };
  } catch {
    if (!dispatched) await lease.release().catch(() => undefined);
    return empty("error");
  }
}

async function requestOpenPageRank(apiKey: string, domains: string[], signal?: AbortSignal): Promise<{ ok: boolean; status: number; scores: Map<string, number> }> {
  const uniq = [...new Set(domains.map((d) => d.toLowerCase().replace(/^www\./, "")))].filter(Boolean).slice(0, 100);
  const res = await fetch("https://openpagerank.keywordseverywhere.com/v1/domains/bulk", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ domains: uniq, include_history: false }),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
  });
  if (res.status === 401 || res.status === 403) return { ok: false, status: res.status, scores: new Map() };
  if (!res.ok) return { ok: false, status: res.status, scores: new Map() };
  const d = (await res.json()) as OprBulkBody;
  return { ok: true, status: res.status, scores: parseOprResponse(d) };
}
