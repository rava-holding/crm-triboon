/* جست‌وجوی تطبیقی Off-page — برنامه‌ریزی و توقف بدون شبکه */

import type { SeoFacts } from "./scoring";

export interface OffpageSearchBudget {
  maxQueries: number;
  queriesUsed: number;
  minYieldPerQuery: number;
}

export interface OffpageAdaptiveState {
  seenResultUrls: Set<string>;
  seenHosts: Set<string>;
  lastQueryYield: number;
  consecutiveLowYield: number;
}

const MAX_QUERY_LEN = 180;

function clipQuery(q: string): string {
  return q.replace(/\s+/g, " ").trim().slice(0, MAX_QUERY_LEN);
}

function excludeSite(domain: string): string {
  return `-site:${domain}`;
}

/** برچسب برند بدون گیومه دور دامنه (Serper از قالب `"example.com"` خطای ۴۰۰ می‌دهد). */
export function planInitialOffpageQueries(domain: string, brand: string): string[] {
  const name = brand.replace(/["']/g, "").trim().slice(0, 60);
  const label = domain.split(".")[0];
  const token = name && name !== domain ? name : label;
  const ex = excludeSite(domain);
  const out = [
    clipQuery(`${domain} ${ex}`),
    clipQuery(`${domain} رپورتاژ ${ex}`),
    clipQuery(`${token} رپورتاژ آگهی ${ex}`),
  ];
  return [...new Set(out)];
}

export function planSupplementalOffpageQueries(domain: string, brand: string, activityHint?: string): string[] {
  const name = brand.replace(/["']/g, "").trim().slice(0, 40);
  const act = (activityHint ?? "").trim().slice(0, 40);
  const ex = excludeSite(domain);
  const out: string[] = [
    clipQuery(`${domain} محتوای حمایت شده ${ex}`),
    clipQuery(`${domain} معرفی ${ex}`),
  ];
  if (name && name !== domain) out.push(clipQuery(`${name} معرفی ${ex}`));
  out.push(clipQuery(`${domain} inurl:pr ${ex}`));
  if (name) out.push(clipQuery(`${name} آگهی ${ex}`));
  if (act) out.push(clipQuery(`${name || domain} ${act} ${ex}`));
  return [...new Set(out)].slice(0, 4);
}

export function createOffpageAdaptiveState(): OffpageAdaptiveState {
  return { seenResultUrls: new Set(), seenHosts: new Set(), lastQueryYield: 0, consecutiveLowYield: 0 };
}

export function recordOffpageHits(
  state: OffpageAdaptiveState,
  hits: { link: string }[],
): number {
  let novel = 0;
  for (const h of hits) {
    const key = h.link.trim().toLowerCase();
    if (!key || state.seenResultUrls.has(key)) continue;
    state.seenResultUrls.add(key);
    novel++;
    try {
      const host = new URL(h.link).hostname.replace(/^www\./, "").toLowerCase();
      if (host) state.seenHosts.add(host);
    } catch { /* skip */ }
  }
  state.lastQueryYield = novel;
  if (novel < 2) state.consecutiveLowYield++;
  else state.consecutiveLowYield = 0;
  return novel;
}

export function shouldStopAdaptiveOffpage(
  budget: OffpageSearchBudget,
  state: OffpageAdaptiveState,
  evidenceHosts: number,
): boolean {
  if (budget.queriesUsed >= budget.maxQueries) return true;
  if (state.consecutiveLowYield >= 2 && evidenceHosts >= 1) return true;
  if (state.consecutiveLowYield >= 3) return true;
  return false;
}

export function nextAdaptiveQuery(
  _domain: string,
  _brand: string,
  supplemental: string[],
  used: Set<string>,
): string | null {
  for (const q of supplemental) {
    if (!used.has(q)) return q;
  }
  return null;
}

export interface OffpageEvidenceBuckets {
  verifiedBacklinks: NonNullable<SeoFacts["samples"]>;
  probableReportage: NonNullable<SeoFacts["samples"]>;
  brandMentionsInferred: string[];
}

/** بک‌لینک تأییدشده ≠ اشارهٔ برند ≠ رپورتاژ احتمالی */
export function bucketOffpageEvidence(
  samples: NonNullable<SeoFacts["samples"]>,
  inferredNotes: string[] = [],
): OffpageEvidenceBuckets {
  const verifiedBacklinks = samples.filter((s) => s.liveBacklinkVerified && s.activity !== "reportage" && s.type === "link");
  const probableReportage = samples.filter((s) => s.activity === "reportage" || s.type === "reportage");
  const mentionNotes = inferredNotes.filter((n) => /برند|عنوان جست‌وجو|نتایج جست‌وجو/.test(n));
  return { verifiedBacklinks, probableReportage, brandMentionsInferred: mentionNotes };
}