import type { SearchErrorKind } from "./search-error";

/** نتیجهٔ مالی قطعی — مستقل از Retryability. */
export type SearchBillingSettlement =
  | { kind: "release_before_dispatch" }
  | { kind: "finalize_billable"; spentUsd: "reserved" }
  | { kind: "finalize_not_billable"; reason: string }
  | { kind: "hold_reconciliation"; reason: string };

export function reservationQueryFromIdempotencyKey(idempotencyKey: string): string | null {
  if (!idempotencyKey.startsWith("provider|")) return null;
  const dedupe = idempotencyKey.slice("provider|".length);
  const m = dedupe.match(/\|p\d+\|(.*)$/s);
  return m?.[1] ?? null;
}

export function buildProviderIdempotencyKey(dedupeKey: string, attempt: 0 | 1): string {
  const base = `provider|${dedupeKey}`;
  return attempt === 0 ? base : `${base}|retry`;
}

/** تفکیک قطعاً بدون هزینه / قطعاً با هزینه / نامشخص (reconciliation). */
export function classifySearchBilling(input: {
  dispatched: boolean;
  succeeded: boolean;
  httpStatus: number | null;
  errorKind: SearchErrorKind;
  cacheHit?: boolean;
}): SearchBillingSettlement {
  if (input.cacheHit || input.succeeded) {
    return input.succeeded
      ? { kind: "finalize_billable", spentUsd: "reserved" }
      : { kind: "release_before_dispatch" };
  }
  if (!input.dispatched) return { kind: "release_before_dispatch" };

  const st = input.httpStatus;
  if (st === 400) return { kind: "finalize_not_billable", reason: "http_400_client_error" };
  if (st === 401 || st === 403 || input.errorKind === "authentication") {
    return { kind: "finalize_not_billable", reason: "authentication_failure" };
  }
  if (input.errorKind === "quota" || input.errorKind === "budget_skipped") {
    return { kind: "finalize_not_billable", reason: input.errorKind };
  }
  if (st != null && st >= 500 && st <= 599) {
    return { kind: "finalize_billable", spentUsd: "reserved" };
  }
  if (st === 429 || input.errorKind === "rate_limit") {
    return { kind: "hold_reconciliation", reason: "rate_limit_after_dispatch" };
  }
  if (input.errorKind === "timeout" || input.errorKind === "network_error") {
    return { kind: "hold_reconciliation", reason: input.errorKind };
  }
  if (input.errorKind === "cancelled") {
    return { kind: "hold_reconciliation", reason: "cancelled_after_dispatch" };
  }
  if (input.errorKind === "parsing_error") {
    return { kind: "hold_reconciliation", reason: "parsing_after_dispatch" };
  }
  if (st != null && st >= 400 && st < 500) {
    return { kind: "hold_reconciliation", reason: `http_${st}` };
  }
  return { kind: "hold_reconciliation", reason: "unknown_after_dispatch" };
}

export function isSearchRetryableAfterDispatch(input: {
  dispatched: boolean;
  purpose: string;
  httpStatus: number | null;
  error: unknown;
}): boolean {
  if (!input.dispatched) return false;
  if (!(input.purpose === "seo" || input.purpose === "discovery_backlink" || input.purpose === "enrichment_offpage")) {
    return false;
  }
  const st = input.httpStatus;
  if (st != null && st >= 500 && st <= 599) return true;
  return false;
}