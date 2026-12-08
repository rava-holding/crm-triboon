import { OPEN_PAGE_RANK_USD_FLOOR } from "@triboon/shared";
import type { AppDeps } from "../context";
import { readSecret } from "../routes/settings";
import {
  awaitBudgetReservationOrThrowUncertain,
  beginPaidOpenPageRank,
  markBudgetReservationProviderDispatched,
  OPR_BUDGET_RESULT_V,
  openPageRankScoresToMap,
  parseStoredOpenPageRankResult,
} from "./paid-budget-hub";

function parseOprResponse(body: {
  response?: { status_code?: number; domain?: string; page_rank_decimal?: number | null }[];
}): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of body.response ?? []) {
    if (r.status_code === 200 && r.domain && typeof r.page_rank_decimal === "number") {
      out.set(r.domain.toLowerCase().replace(/^www\./, ""), Math.round(r.page_rank_decimal * 10) / 10);
    }
  }
  return out;
}

function storedFromMap(map: Map<string, number>) {
  return { v: OPR_BUDGET_RESULT_V, scores: Object.fromEntries(map) };
}

/** Open PageRank با رزرو ledger؛ فقط مالک به API می‌رسد. */
export async function openPageRankGated(
  deps: AppDeps,
  domains: string[],
  signal?: AbortSignal,
  jobId?: number | null,
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const apiKey = await readSecret(deps, "seo.openPageRankKey");
  const uniq = [...new Set(domains.map((d) => d.toLowerCase().replace(/^www\./, "")))].filter(Boolean);
  if (!apiKey || !uniq.length) return out;

  const lease = await beginPaidOpenPageRank(deps, { jobId, domains: uniq });
  if (lease.cachedResult) return openPageRankScoresToMap(lease.cachedResult);

  if (lease.inProgressDuplicate) {
    try {
      const raw = await awaitBudgetReservationOrThrowUncertain(deps, lease.idempotencyKey);
      const parsed = parseStoredOpenPageRankResult(raw);
      if (parsed) return openPageRankScoresToMap(parsed);
    } catch {
      return out;
    }
    return out;
  }

  if (!lease.owner) return out;

  if (!lease.ledger) {
    return fetchOpenPageRank(apiKey, uniq, signal);
  }

  let dispatched = false;
  try {
    dispatched = await markBudgetReservationProviderDispatched(deps, lease.idempotencyKey, lease.leaseToken);
    if (!dispatched) {
      const raw = await awaitBudgetReservationOrThrowUncertain(deps, lease.idempotencyKey, { timeoutMs: 5000 });
      const parsed = parseStoredOpenPageRankResult(raw);
      return parsed ? openPageRankScoresToMap(parsed) : out;
    }
    const scores = await fetchOpenPageRank(apiKey, uniq, signal);
    await lease.finalize(OPEN_PAGE_RANK_USD_FLOOR, storedFromMap(scores));
    return scores;
  } catch {
    if (!dispatched) await lease.release().catch(() => undefined);
    return out;
  }
}

async function fetchOpenPageRank(apiKey: string, domains: string[], signal?: AbortSignal): Promise<Map<string, number>> {
  const url = new URL("https://openpagerank.com/api/v1.0/getPageRank");
  for (const d of domains.slice(0, 100)) url.searchParams.append("domains[]", d);
  const res = await fetch(url, {
    headers: { "API-OPR": apiKey },
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000),
  });
  if (!res.ok) return new Map();
  const d = (await res.json()) as { response?: { status_code?: number; domain?: string; page_rank_decimal?: number | null }[] };
  return parseOprResponse(d);
}