import type { SeoFacts } from "./scoring";
import { scoreExternalCompositeFromSeoFacts } from "./seo-discovery-scores";

export const OFFPAGE_PROVIDER_IDS = [
  "serper_search",
  "open_pagerank",
  "ahrefs_dr",
  "openpagescore",
] as const;

export type OffpageProviderId = (typeof OFFPAGE_PROVIDER_IDS)[number];

export type OffpageProviderState =
  | "pending"
  | "running"
  | "completed"
  | "partial"
  | "failed"
  | "skipped"
  | "retry_pending";

export interface OffpageProviderRun {
  state: OffpageProviderState;
  /** زمان پایان یا ثبت وضعیت */
  at?: string;
  durationMs?: number;
  httpRequests?: number;
  message?: string;
  cached?: boolean;
  retryCount?: number;
  errorCode?: string | null;
  /** آخرین موفقیت معتبر (برای Retry بدون بازنویسی داده) */
  lastSuccessAt?: string;
}

export type OffpageProviderRuns = Partial<Record<OffpageProviderId, OffpageProviderRun>>;

export interface OffpageAnalysisMeta {
  providers?: OffpageProviderRuns;
  /** زمان تکمیل آخرین تحلیل یکپارچه */
  analyzedAt?: string;
  /** امتیاز خارجی ۰–۱۰۰ از سیگنال‌های موجود؛ بدون فرض صفر برای دادهٔ ناموجود */
  compositeScore?: number | null;
  /** توضیح کوتاه پوشش یا نقص */
  coverageNote?: string;
}

export function emptyOffpageProviderRuns(): OffpageProviderRuns {
  return {};
}

export function mergeOffpageProviderRuns(
  base: OffpageProviderRuns | undefined,
  patch: OffpageProviderRuns | undefined,
): OffpageProviderRuns {
  if (!base && !patch) return {};
  const out: OffpageProviderRuns = { ...(base ?? {}) };
  for (const id of OFFPAGE_PROVIDER_IDS) {
    const next = patch?.[id];
    if (!next) continue;
    const prev = out[id];
    out[id] = {
      ...next,
      retryCount: next.retryCount ?? prev?.retryCount,
      lastSuccessAt: next.lastSuccessAt ?? (next.state === "completed" ? next.at : prev?.lastSuccessAt ?? (prev?.state === "completed" ? prev.at : undefined)),
    };
  }
  return out;
}

/** Valid provider response without an indexed score, including legacy rows. */
export function offpageNoData(run?: OffpageProviderRun): boolean {
  return run?.state === "partial" && (run.errorCode === "no_data" ||
    ["not_found", "بدون نمره در پاسخ", "بدون DR در پاسخ"].includes(run.message ?? ""));
}

export function offpageProviderEligibleForRetry(_id: OffpageProviderId, run?: OffpageProviderRun): boolean {
  if (offpageNoData(run) || run?.state === "skipped" || run?.state === "completed") return false;
  if (run?.state === "failed" || run?.state === "partial" || run?.state === "retry_pending") return true;
  return false;
}

export function offpageAuthorityProvidersNeedingRetry(runs: OffpageProviderRuns | undefined): OffpageProviderId[] {
  return (["open_pagerank", "ahrefs_dr", "openpagescore"] as const).filter((id) =>
    offpageProviderEligibleForRetry(id, runs?.[id]),
  );
}

/** وضعیت scan پس از تکمیل authority (وقتی Serper قبلاً تمام شده). */
export function deriveOffpageScanStatusFromProviders(
  runs: OffpageProviderRuns | undefined,
  coverageMateriallyIncomplete = false,
): "done" | "partial" | "failed" | undefined {
  const active = OFFPAGE_PROVIDER_IDS.map((id) => runs?.[id]).filter((r) => r && r.state !== "skipped");
  if (!active.length) return undefined;
  const states = OFFPAGE_PROVIDER_IDS.map((id) => runs?.[id]?.state).filter((s) => s && s !== "skipped");
  if (states.some(s => s === "running" || s === "pending")) return undefined;
  if (runs?.serper_search?.state === "failed") return states.includes("completed") ? "partial" : "failed";
  if (states.every(s => s === "failed" || s === "retry_pending")) return "failed";
  if (coverageMateriallyIncomplete || states.some(s => s !== "completed")) return "partial";
  return "done";
}

export function offpageProviderSummary(runs: OffpageProviderRuns | undefined): string {
  if (!runs) return "بدون وضعیت ابزار";
  const bits = OFFPAGE_PROVIDER_IDS.map((id) => {
    const r = runs[id];
    if (!r) return null;
    return `${id}:${r.state}`;
  }).filter(Boolean);
  return bits.length ? bits.join(" · ") : "بدون وضعیت ابزار";
}

/** امتیاز نهایی خارجی از facts (لینک + OPR + DR + OPS) با renormalize وزن‌ها */
export function offpageCompositeScore(facts: SeoFacts | null | undefined): number | null {
  if (!facts) return null;
  return scoreExternalCompositeFromSeoFacts(facts);
}

export function stampOffpageAnalysisMeta(
  facts: SeoFacts,
  providers: OffpageProviderRuns,
  coverageNote?: string,
): SeoFacts {
  const merged = mergeOffpageProviderRuns(facts.offpageProviders, providers);
  const compositeScore = offpageCompositeScore({ ...facts, offpageProviders: merged });
  const meta: OffpageAnalysisMeta = {
    providers: merged,
    analyzedAt: new Date().toISOString(),
    compositeScore,
    coverageNote,
  };
  return { ...facts, offpageProviders: meta.providers, offpageAnalyzedAt: meta.analyzedAt, offpageCompositeScore: compositeScore, offpageCoverageNote: coverageNote };
}