import { supplementRoundCap } from "./adaptive";
import type { DiscoveryAnalysisExecution, DiscoveryAnalysisMode } from "@triboon/shared";

/** تعداد عبارت اولیهٔ آف‌پیج در `planInitialOffpageQueries` — نه حدس. */
export const OFFPAGE_INITIAL_QUERIES = 3;
/** جست‌وجوهای تطبیقی فاز ۵ per domain در worker کشف هوشمند (`checkSeoActivity` phase5). */
export const OFFPAGE_PHASE5_EXTRA_QUERIES = 4;

/** جست‌وجوی Serper برای بک‌لینک/رپورتاژ هر سایت در کشف هوشمند (اولیه + تطبیقی). */
export function smartOffpageQueriesPerDomain(): number {
  return OFFPAGE_INITIAL_QUERIES + OFFPAGE_PHASE5_EXTRA_QUERIES;
}

export interface PlannedSearchCredits {
  /** عبارت‌های کشف وقتی منبع گوگل روشن است */
  discovery: number;
  /** بک‌لینک اولیهٔ کشف هوشمند (۳ جست‌وجو برای هر فینالیست در صورت نبود کش) */
  discoveryBacklink: number;
  offpage: number;
  visibility: number;
  brand: number;
  /** حداکثر جست‌وجوهای تکمیلی یا صفحه‌های بعدی */
  supplement: number;
  retry: number;
  /** فراخوانی OpenPageRank؛ رزرو داخلی، جدا از اعتبار Serper */
  oprCalls: number;
  serper: number;
}

/**
 * اعتبار جست‌وجویی که این اجرا واقعاً می‌تواند بزند.
 * منبع گوگلِ عبارت‌ها جدا از آف‌پیج و دیده شدن است؛ هر دو از Serper می‌روند اگر provider روشن باشد.
 */
export function plannedSearchCredits(input: {
  googleSource: boolean;
  googlePhrases: number;
  maxResults: number;
  exec: DiscoveryAnalysisExecution | null;
  openPageRankConfigured: boolean;
  /** پیش‌فرض خاموش: برآورد کشف شامل بک‌لینک و سئوی خودکار نیست. */
  includeAutomaticSeo?: boolean;
  /** برای برآورد کشف هوشمند */
  analysisMode?: DiscoveryAnalysisMode | null;
}): PlannedSearchCredits {
  const maxResults = Math.max(0, Math.floor(input.maxResults));
  const exec = input.includeAutomaticSeo ? input.exec : null;
  const discovery = input.googleSource ? Math.max(0, Math.floor(input.googlePhrases)) : 0;
  const smart = (input.analysisMode ?? input.exec?.mode) === "smart";
  const discoveryBacklink = smart ? maxResults * smartOffpageQueriesPerDomain() : 0;
  const seoN = exec && exec.seoCheckTop > 0 ? Math.min(maxResults, exec.seoCheckTop) : 0;
  const insightN = exec && exec.insightsTarget > 0 ? Math.min(maxResults, exec.insightsTarget) : 0;
  const offpageBase = exec && exec.offpageInitialQueries > 0 && seoN > 0 ? seoN * OFFPAGE_INITIAL_QUERIES : 0;
  const offpageExtra = exec?.offpagePhase5 && seoN > 0 ? seoN * Math.max(0, exec.offpageAdaptiveExtra) : 0;
  const offpage = offpageBase + offpageExtra;
  const visibility = exec && exec.googleKeywordMax > 0 && insightN > 0 ? insightN * exec.googleKeywordMax : 0;
  const brand = exec?.brandMentionCheck && insightN > 0 ? insightN : 0;
  const planned = discovery + discoveryBacklink + offpage + visibility + brand;
  const supplement = smart && discovery > 0 ? supplementRoundCap(maxResults) : 0;
  const retry = smart ? planned - discovery : planned;
  const oprCalls = input.openPageRankConfigured && seoN > 0 ? seoN : 0;
  return {
    discovery,
    discoveryBacklink,
    offpage,
    visibility,
    brand,
    retry,
    supplement,
    oprCalls,
    serper: planned + retry + supplement,
  };
}
