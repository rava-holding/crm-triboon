import type { WebHit } from "./websearch";
import { webSearchSeoCacheProvider } from "./websearch";

export type DedupedSearchResult = { provider: string; hits: WebHit[] };

/** کلید یکتا برای dedupe در محدودهٔ یک job (provider + scope + صفحه + purpose + پرسش). */
export function jobSearchDedupeKey(provider: string, purpose: string, query: string, page: number): string {
  return `${webSearchSeoCacheProvider(provider)}|${purpose}|p${page}|${query}`;
}

export type JobSearchDedupe = Map<string, Promise<DedupedSearchResult>>;

export function createJobSearchDedupe(): JobSearchDedupe {
  return new Map();
}