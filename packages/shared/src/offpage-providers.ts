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
  | "skipped";

export interface OffpageProviderRun {
  state: OffpageProviderState;
  /** زمان پایان یا ثبت وضعیت */
  at?: string;
  durationMs?: number;
  httpRequests?: number;
  message?: string;
  cached?: boolean;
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
  return { ...base, ...patch };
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
  const compositeScore = offpageCompositeScore(facts);
  const meta: OffpageAnalysisMeta = {
    providers: mergeOffpageProviderRuns(facts.offpageProviders as OffpageProviderRuns | undefined, providers),
    analyzedAt: new Date().toISOString(),
    compositeScore,
    coverageNote,
  };
  return { ...facts, offpageProviders: meta.providers, offpageAnalyzedAt: meta.analyzedAt, offpageCompositeScore: compositeScore, offpageCoverageNote: coverageNote };
}