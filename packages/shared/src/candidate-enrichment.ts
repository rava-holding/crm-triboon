import type { SeoAnalysisReport } from "./seo-analysis";
import type { SeoDiscoveryScores } from "./seo-discovery-scores";
import type { SeoBrokenLinkCheckField } from "./seo-broken-links";
import type { SeoOpenPageScoreField } from "./seo-open-page-score";
import type { SeoFacts } from "./scoring";
import type { CompanyProfileDto } from "./types";
import { brokenLinkCacheFresh } from "./seo-broken-links";
import { opsCacheFresh, type SeoOpenPageScorePayload } from "./seo-open-page-score";

/** بخش‌های قابل تکمیل مستقل از کشف */
export const ENRICHMENT_SECTION_IDS = [
  "company_info",
  "contact_info",
  "on_page_seo",
  "technical_seo",
  "backlink_evidence",
  "google_visibility",
  "open_page_score",
  "broken_links",
] as const;

export type EnrichmentSectionId = (typeof ENRICHMENT_SECTION_IDS)[number];

export type EnrichmentSectionCompleteness = "complete" | "incomplete" | "stale" | "not_checked" | "failed" | "unavailable";

export type EnrichmentCostClass = "from_facts" | "cache_free" | "free_allowed" | "paid_api" | "unavailable" | "unknown_cost";

export interface EnrichmentSectionAssessment {
  id: EnrichmentSectionId;
  label: string;
  completeness: EnrichmentSectionCompleteness;
  /** منبع فعلی شواهد */
  source: "facts" | "cache" | "none";
  costClass: EnrichmentCostClass;
  /** قابل بازیابی از کش بدون شبکه؟ */
  recoverableFromCache: boolean;
  /** اگر اجرا شود و کش نباشد، نیازمند تأیید پولی است */
  requiresPaidApproval: boolean;
  estimatedRequests: number;
  /** دلار؛ null = هزینه نامشخص — هرگز رایگان حساب نمی‌شود */
  estimatedUsd: number | null;
  note?: string;
  checkedAt?: string | null;
}

export interface EnrichmentPlanTotals {
  sectionsComplete: number;
  sectionsActionable: number;
  freeOperations: number;
  paidOperations: number;
  unknownCostOperations: number;
  estimatedUsd: number | null;
  maxRequests: number;
}

export interface EnrichmentCompletionPlan {
  sections: EnrichmentSectionAssessment[];
  totals: EnrichmentPlanTotals;
}

export interface EnrichmentSectionRunState {
  status: "idle" | "queued" | "running" | "done" | "failed" | "skipped" | "cancelled";
  completeness?: EnrichmentSectionCompleteness;
  error?: string | null;
  finishedAt?: string | null;
  fromCache?: boolean;
}

export interface CandidateEnrichmentState {
  discoveryScoreSnapshot?: SeoDiscoveryScores;
  discoveryFactsCapturedAt?: string;
  scoringEngineVersion?: string | null;
  sections: Partial<Record<EnrichmentSectionId, EnrichmentSectionRunState>>;
  lastRunId?: number | null;
  enrichmentScores?: SeoDiscoveryScores;
  rescoredAt?: string | null;
}

const LABELS: Record<EnrichmentSectionId, string> = {
  company_info: "اطلاعات شرکت",
  contact_info: "اطلاعات تماس",
  on_page_seo: "On-page SEO",
  technical_seo: "Technical SEO",
  backlink_evidence: "Backlink / رپورتاژ",
  google_visibility: "دید گوگل",
  open_page_score: "OpenPageScore",
  broken_links: "لینک‌های خراب",
};

const PROFILE_FRESH_MS = 30 * 86_400_000;
const SEO_ANALYSIS_STALE_MS = 30 * 86_400_000;
const SEO_FACTS_TTL_MS = 30 * 86_400_000;

export interface EnrichmentContextInput {
  domain: string;
  facts: Record<string, unknown>;
  profile?: CompanyProfileDto | null;
  seoFacts?: SeoFacts | null;
  seoAnalysis?: SeoAnalysisReport | null;
  seoAnalysisNote?: string | null;
  siteText?: string | null;
  openPageScore?: SeoOpenPageScoreField | null;
  brokenLinkCheck?: SeoBrokenLinkCheckField | null;
  seoCheckCachedAt?: string | null;
  now?: number;
  flags?: {
    crmUnavailable?: boolean;
    openPageScoreEnabled?: boolean;
    brokenLinkCheckEnabled?: boolean;
    reachEnabled?: boolean;
    webSearchConfigured?: boolean;
    aiProfileEnabled?: boolean;
    /** از تنظیمات مدیریتی؛ null = تعرفه نامشخص */
    usdPerSearchCredit?: number | null;
  };
}

function reportFresh(report: SeoAnalysisReport | null | undefined, now: number): boolean {
  if (!report?.analyzedAt) return false;
  const t = Date.parse(report.analyzedAt);
  return Number.isFinite(t) && now - t < SEO_ANALYSIS_STALE_MS;
}

function profileComplete(p: CompanyProfileDto | null | undefined, now: number): boolean {
  if (!p || p.status !== "done") return false;
  const t = Date.parse(p.updatedAt);
  return !!p.summary?.trim() && Number.isFinite(t) && now - t < PROFILE_FRESH_MS;
}

function contactComplete(ctx: EnrichmentContextInput): boolean {
  const p = ctx.profile;
  if (p?.phones?.length || p?.emails?.length || p?.socials?.length) return true;
  const f = ctx.facts as { hasPhone?: boolean };
  return f.hasPhone === true;
}

function seoCacheFresh(checkedAt: string | null | undefined, now: number): boolean {
  if (!checkedAt) return false;
  const t = Date.parse(checkedAt);
  return Number.isFinite(t) && now - t < SEO_FACTS_TTL_MS;
}

function assessSection(id: EnrichmentSectionId, ctx: EnrichmentContextInput): EnrichmentSectionAssessment {
  const now = ctx.now ?? Date.now();
  const flags = ctx.flags ?? {};
  const base = {
    id,
    label: LABELS[id],
    source: "none" as const,
    recoverableFromCache: false,
    requiresPaidApproval: false,
    estimatedRequests: 0,
    estimatedUsd: 0 as number | null,
  };

  switch (id) {
    case "company_info": {
      const done = profileComplete(ctx.profile, now);
      const pending = ctx.profile?.status === "pending";
      const failed = ctx.profile?.status === "failed";
      return {
        ...base,
        completeness: done ? "complete" : failed ? "failed" : pending ? "incomplete" : ctx.profile ? "stale" : "not_checked",
        source: done ? "facts" : ctx.profile ? "cache" : "none",
        costClass: flags.aiProfileEnabled ? "paid_api" : "free_allowed",
        recoverableFromCache: done,
        requiresPaidApproval: !done && !!flags.aiProfileEnabled,
        estimatedRequests: done ? 0 : 1,
        estimatedUsd: !done && flags.aiProfileEnabled ? null : 0,
        note: flags.crmUnavailable ? "اتصال CRM در این فاز غیرفعال است" : undefined,
        checkedAt: ctx.profile?.updatedAt ?? null,
      };
    }
    case "contact_info": {
      const done = contactComplete(ctx);
      return {
        ...base,
        completeness: done ? "complete" : ctx.siteText ? "incomplete" : "not_checked",
        source: done ? "facts" : ctx.profile ? "cache" : "none",
        costClass: "free_allowed",
        recoverableFromCache: done,
        estimatedRequests: done ? 0 : 1,
        estimatedUsd: 0,
        checkedAt: ctx.profile?.updatedAt ?? null,
      };
    }
    case "on_page_seo": {
      const rep = ctx.seoAnalysis;
      const ok = rep?.status === "ok" && rep.internal && reportFresh(rep, now);
      const stale = rep?.status === "ok" && rep.internal && !reportFresh(rep, now);
      return {
        ...base,
        completeness: ok ? "complete" : stale ? "stale" : rep ? "failed" : "not_checked",
        source: ok || stale ? "facts" : "none",
        costClass: "free_allowed",
        recoverableFromCache: ok,
        estimatedRequests: ok ? 0 : 1,
        estimatedUsd: 0,
        checkedAt: rep?.analyzedAt ?? null,
      };
    }
    case "technical_seo": {
      const rep = ctx.seoAnalysis;
      const ok = rep?.status === "ok" && rep.technical && reportFresh(rep, now);
      const stale = rep?.status === "ok" && rep.technical && !reportFresh(rep, now);
      return {
        ...base,
        completeness: ok ? "complete" : stale ? "stale" : rep ? "incomplete" : "not_checked",
        source: ok || stale ? "facts" : "none",
        costClass: "free_allowed",
        estimatedRequests: ok ? 0 : 1,
        estimatedUsd: 0,
        checkedAt: rep?.analyzedAt ?? null,
      };
    }
    case "google_visibility": {
      const rep = ctx.seoAnalysis;
      const hasGoogle = !!(rep?.status === "ok" && rep.google?.keywords?.length);
      const ok = hasGoogle && reportFresh(rep, now);
      const stale = hasGoogle && !reportFresh(rep, now);
      return {
        ...base,
        completeness: ok ? "complete" : stale ? "stale" : "not_checked",
        source: ok || stale ? "facts" : "none",
        costClass: flags.webSearchConfigured ? "paid_api" : "unavailable",
        recoverableFromCache: ok,
        requiresPaidApproval: !ok && !!flags.webSearchConfigured,
        estimatedRequests: ok ? 0 : flags.webSearchConfigured ? 2 : 0,
        estimatedUsd:
          !ok && flags.webSearchConfigured
            ? flags.usdPerSearchCredit != null
              ? Math.round(flags.usdPerSearchCredit * 2 * 1e6) / 1e6
              : null
            : 0,
        checkedAt: rep?.analyzedAt ?? null,
        note: !flags.webSearchConfigured ? "جست‌وجوی وب پیکربندی نشده" : undefined,
      };
    }
    case "backlink_evidence": {
      const seo = ctx.seoFacts ?? (ctx.facts.seo as SeoFacts | undefined);
      const cached = seoCacheFresh(ctx.seoCheckCachedAt, now);
      const has = !!(seo && (seo.referringHosts != null || seo.reportageHosts != null || seo.samples?.length));
      const complete = has && cached;
      const stale = has && !cached;
      const canSearch = flags.webSearchConfigured || flags.reachEnabled;
      return {
        ...base,
        completeness: complete ? "complete" : stale ? "stale" : seo ? "incomplete" : "not_checked",
        source: has ? "facts" : cached ? "cache" : "none",
        costClass: canSearch ? "paid_api" : "unavailable",
        recoverableFromCache: complete,
        requiresPaidApproval: !complete && !!canSearch,
        estimatedRequests: complete ? 0 : canSearch ? 3 : 0,
        estimatedUsd:
          !complete && canSearch
            ? flags.usdPerSearchCredit != null
              ? Math.round(flags.usdPerSearchCredit * 3 * 1e6) / 1e6
              : null
            : 0,
        checkedAt: ctx.seoCheckCachedAt ?? null,
        note: !canSearch ? "بدون جست‌وجوی وب/backlink اجرا نمی‌شود" : undefined,
      };
    }
    case "open_page_score": {
      if (!flags.openPageScoreEnabled) {
        return { ...base, completeness: "unavailable", costClass: "unavailable", note: "قابلیت در تنظیمات خاموش است" };
      }
      const payload = ctx.openPageScore?.value as SeoOpenPageScorePayload | null | undefined;
      const fresh = payload && opsCacheFresh(payload.fetchedAt, payload.status);
      return {
        ...base,
        completeness: fresh && payload?.status === "ok" ? "complete" : payload ? "stale" : "not_checked",
        source: payload ? "cache" : "none",
        costClass: "free_allowed",
        recoverableFromCache: !!fresh,
        estimatedRequests: fresh ? 0 : 1,
        estimatedUsd: 0,
        checkedAt: payload?.fetchedAt ?? null,
      };
    }
    case "broken_links": {
      if (!flags.brokenLinkCheckEnabled) {
        return { ...base, completeness: "unavailable", costClass: "unavailable", note: "قابلیت در تنظیمات خاموش است" };
      }
      const payload = ctx.brokenLinkCheck?.value;
      const fresh = payload && brokenLinkCacheFresh(payload.sampledAt, now);
      return {
        ...base,
        completeness: fresh ? "complete" : payload ? "stale" : "not_checked",
        source: payload ? "cache" : "none",
        costClass: "free_allowed",
        recoverableFromCache: !!fresh,
        estimatedRequests: fresh ? 0 : 1,
        estimatedUsd: 0,
        checkedAt: payload?.sampledAt ?? null,
      };
    }
    default:
      return { ...base, completeness: "unavailable", costClass: "unavailable" };
  }
}

export function buildEnrichmentCompletionPlan(ctx: EnrichmentContextInput, onlySections?: EnrichmentSectionId[]): EnrichmentCompletionPlan {
  const ids = onlySections?.length ? onlySections : [...ENRICHMENT_SECTION_IDS];
  const sections = ids.map((id) => assessSection(id, ctx));
  let freeOperations = 0;
  let paidOperations = 0;
  let unknownCostOperations = 0;
  let maxRequests = 0;
  let estimatedUsdSum = 0;
  let hasUnknownUsd = false;
  for (const s of sections) {
    if (s.completeness === "complete") continue;
    if (s.completeness === "unavailable") continue;
    maxRequests += s.estimatedRequests;
    if (s.requiresPaidApproval) paidOperations += 1;
    else if (s.costClass === "free_allowed" || s.costClass === "cache_free" || s.costClass === "from_facts") freeOperations += 1;
    if (s.estimatedUsd === null && s.estimatedRequests > 0) {
      unknownCostOperations += 1;
      hasUnknownUsd = true;
    } else if (s.estimatedUsd != null) estimatedUsdSum += s.estimatedUsd;
  }
  return {
    sections,
    totals: {
      sectionsComplete: sections.filter((s) => s.completeness === "complete").length,
      sectionsActionable: sections.filter((s) => s.completeness !== "complete" && s.completeness !== "unavailable").length,
      freeOperations,
      paidOperations,
      unknownCostOperations,
      estimatedUsd: hasUnknownUsd ? null : estimatedUsdSum,
      maxRequests,
    },
  };
}

export function enrichmentDedupeKey(candidateId: number, sections: EnrichmentSectionId[]): string {
  return `${candidateId}:${[...sections].sort().join(",")}`;
}

export function parseEnrichmentSectionIds(raw: unknown): EnrichmentSectionId[] | null {
  if (!Array.isArray(raw) || !raw.length) return null;
  const set = new Set(ENRICHMENT_SECTION_IDS);
  const out: EnrichmentSectionId[] = [];
  for (const x of raw) {
    if (typeof x !== "string" || !set.has(x as EnrichmentSectionId)) return null;
    out.push(x as EnrichmentSectionId);
  }
  return [...new Set(out)];
}