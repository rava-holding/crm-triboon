import {
  REACH_SEARCH_CREDIT_EQUIVALENT,
  conservativeSearchReserveUsd,
  paidSearchBlockedWithoutTariff,
  searchTariffReady,
} from "@triboon/shared";
import type { AppDeps } from "../context";
import { reachSearch, type ReachItem } from "../integrations/reach";
import { readSetting } from "../routes/settings";
import { recordSearch } from "./search-usage";
import {
  assertBudgetLedgerReady,
  assertPaidReachSearchAllowed,
  finalizeBudgetReservation,
  isBudgetReserveOwner,
  loadPaidBudgetPolicy,
  markBudgetReservationProviderDispatched,
  releaseBudgetReservation,
  reserveAcquireReplay,
  reserveBudgetReservation,
  waitForBudgetReservationComplete,
} from "./paid-budget-hub";
import { assertSearchBudget } from "./search-usage";
import type { SearchMeta } from "./websearch";

function reachDedupeKey(jobId: number | null | undefined, query: string): string {
  return `reach|${jobId ?? "none"}|${query.trim().toLowerCase().slice(0, 180)}`;
}

/**
 * Reach/Exa فقط وقتی reach.enabled=true است؛ از دروازهٔ بودجه و رزرو idempotent عبور می‌کند.
 */
export async function reachSearchGated(
  deps: AppDeps,
  query: string,
  limit = 5,
  meta: Pick<SearchMeta, "jobId" | "requestId" | "purpose"> = {},
): Promise<ReachItem[]> {
  const enabled = (await readSetting(deps.db, "reach.enabled")) === true;
  if (!enabled) return [];

  const credits = REACH_SEARCH_CREDIT_EQUIVALENT;
  const idempotencyKey = reachDedupeKey(meta.jobId, query);
  const policy = await loadPaidBudgetPolicy(deps);
  if (paidSearchBlockedWithoutTariff(policy, credits)) {
    throw new Error("تعرفهٔ جست‌وجوی وب نامشخص است؛ Reach/Exa مجاز نیست");
  }

  const ledgerPath = searchTariffReady(policy) || policy.paidOperationsEnabled;
  if (!ledgerPath) {
    await assertPaidReachSearchAllowed(deps, { jobId: meta.jobId, requestId: meta.requestId, credits });
    try {
      const items = await reachSearch(query, limit);
      await recordSearch(deps.db, {
        provider: "reach",
        purpose: meta.purpose ?? "discovery",
        query,
        ok: true,
        jobId: meta.jobId,
        requestId: meta.requestId,
        credits,
      });
      return items;
    } catch (e) {
      await recordSearch(deps.db, {
        provider: "reach",
        purpose: meta.purpose ?? "discovery",
        query,
        ok: false,
        jobId: meta.jobId,
        requestId: meta.requestId,
        credits: 0,
      });
      throw e;
    }
  }

  await assertSearchBudget(deps);
  await assertBudgetLedgerReady(deps, policy, credits);
  const reservedUsd = conservativeSearchReserveUsd(credits, policy);
  if (reservedUsd == null && credits > 0) {
    throw new Error("رزرو بودجهٔ جست‌وجو ناممکن است (تعرفه نامشخص)");
  }
  const acquired = await reserveBudgetReservation(deps, {
    idempotencyKey,
    scope: "reach_search",
    reservedUsd: reservedUsd ?? 0,
    credits,
    jobId: meta.jobId ?? null,
  });
  const owner = isBudgetReserveOwner(acquired);
  const leaseToken = owner ? acquired.leaseToken : "";
  if (reserveAcquireReplay(acquired)) {
    const cached = reachReplayCache.get(idempotencyKey)
      ?? (await waitForBudgetReservationComplete(deps, idempotencyKey)) as ReachItem[] | null;
    if (Array.isArray(cached)) {
      reachReplayCache.set(idempotencyKey, cached);
      return cached;
    }
    throw new Error("درخواست Reach هم‌نام در حال اجراست یا نتیجهٔ آن نامشخص است");
  }

  let dispatched = false;
  try {
    if (leaseToken) {
      dispatched = await markBudgetReservationProviderDispatched(deps, idempotencyKey, leaseToken);
      if (!dispatched) throw new Error("رزرو هم‌نام به Provider رسیده؛ فراخوانی مجدد متوقف شد");
    }
    const items = await reachSearch(query, limit);
    await recordSearch(deps.db, {
      provider: "reach",
      purpose: meta.purpose ?? "discovery",
      query,
      ok: true,
      jobId: meta.jobId,
      requestId: meta.requestId,
      credits,
    });
    if (leaseToken) await finalizeBudgetReservation(deps, idempotencyKey, reservedUsd ?? 0, leaseToken, items);
    reachReplayCache.set(idempotencyKey, items);
    if (reachReplayCache.size > 300) reachReplayCache.delete(reachReplayCache.keys().next().value!);
    return items;
  } catch (e) {
    if (leaseToken && !dispatched) await releaseBudgetReservation(deps, idempotencyKey, leaseToken);
    await recordSearch(deps.db, {
      provider: "reach",
      purpose: meta.purpose ?? "discovery",
      query,
      ok: false,
      jobId: meta.jobId,
      requestId: meta.requestId,
      credits: 0,
    });
    throw e;
  }
}

const reachReplayCache = new Map<string, ReachItem[]>();
export const clearReachGatedCache = () => { reachReplayCache.clear(); };