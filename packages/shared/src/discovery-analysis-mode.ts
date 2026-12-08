import type { DiscoveryRunMeta } from "./discovery-scoring-goals";

export const DISCOVERY_ANALYSIS_MODES = ["fast", "standard", "professional"] as const;
export type DiscoveryAnalysisMode = (typeof DISCOVERY_ANALYSIS_MODES)[number];

export const DISCOVERY_ANALYSIS_MODE_LABELS: Record<DiscoveryAnalysisMode, string> = {
  fast: "سریع",
  standard: "استاندارد",
  professional: "حرفه‌ای",
};

/** توضیحات UI مودال سفارشی‌سازی — بدون عدد ساختگی برای هزینه */
export const DISCOVERY_ANALYSIS_MODE_UI: Record<
  DiscoveryAnalysisMode,
  { title: string; depth: string; quality: string; costHint: string; timeHint: string; recommended?: boolean }
> = {
  fast: {
    title: "سریع",
    depth: "On-page و Off-page حداقلی؛ بدون تحلیل چندصفحه‌ای و بدون گزارش فروش حرفه‌ای",
    quality: "مناسب غربال اولیه و لیست کوتاه",
    costHint: "کم‌ترین هزینهٔ هوش مصنوعی و جست‌وجو در بین سه حالت",
    timeHint: "کوتاه‌ترین زمان اجرا",
  },
  standard: {
    title: "استاندارد",
    depth: "On-page تک‌صفحه، Off-page پایه و امتیازدهی سئو/فروش متعادل",
    quality: "تعادل هزینه و عمق برای اکثر نیازها",
    costHint: "میانه — بر اساس تعداد نتیجه و مدل‌های فعال",
    timeHint: "میانه",
  },
  professional: {
    title: "حرفه‌ای و جامع",
    depth: "On-page چندصفحه، تکنیکال تقویت‌شده، Off-page تطبیقی، Google Visibility، OPS، لینک‌های شکسته و گزارش فروش",
    quality: "بیشترین عمق تحلیل و شواهد برای مذاکره",
    costHint: "بالاتر — متناسب با سقف نتیجه و عمق SEO",
    timeHint: "طولانی‌تر؛ موازی‌سازی در موتور",
    recommended: true,
  },
};

/** سقف‌های پیش‌فرض؛ با تنظیمات admin قابل override (۰ = پیش‌فرض حالت) */
export interface DiscoveryAnalysisAdminLimits {
  multiPageMax?: number;
  offpageInitial?: number;
  offpageAdaptiveExtra?: number;
  googleKeywords?: number;
  insightsCap?: number;
  seoCheckTop?: number;
  insightsBudgetSec?: number;
}

export interface DiscoveryAnalysisExecution {
  mode: DiscoveryAnalysisMode;
  modeLabel: string;
  /** تعداد کاندید نهایی که باید تحلیل تکمیلی ببینند */
  insightsTarget: number;
  seoCheckTop: number;
  multiPageOnPage: boolean;
  multiPageMax: number;
  technicalEnhance: boolean;
  offpagePhase5: boolean;
  offpageInitialQueries: number;
  offpageAdaptiveExtra: number;
  googleKeywordMax: number;
  brandMentionCheck: boolean;
  brokenLinks: boolean;
  openPageScore: boolean;
  professionalSalesBrief: boolean;
  insightsBudgetSec: number;
  enrichDepth: "minimal" | "normal" | "full";
  fetchSites: boolean;
}

const MODE_BASE: Record<DiscoveryAnalysisMode, Omit<DiscoveryAnalysisExecution, "mode" | "modeLabel" | "insightsTarget">> = {
  fast: {
    seoCheckTop: 0,
    multiPageOnPage: false,
    multiPageMax: 1,
    technicalEnhance: false,
    offpagePhase5: false,
    offpageInitialQueries: 0,
    offpageAdaptiveExtra: 0,
    googleKeywordMax: 0,
    brandMentionCheck: false,
    brokenLinks: false,
    openPageScore: false,
    professionalSalesBrief: false,
    insightsBudgetSec: 45,
    enrichDepth: "minimal",
    fetchSites: false,
  },
  standard: {
    seoCheckTop: 8,
    multiPageOnPage: false,
    multiPageMax: 1,
    technicalEnhance: false,
    offpagePhase5: false,
    offpageInitialQueries: 3,
    offpageAdaptiveExtra: 0,
    googleKeywordMax: 3,
    brandMentionCheck: false,
    brokenLinks: false,
    openPageScore: false,
    professionalSalesBrief: false,
    insightsBudgetSec: 60,
    enrichDepth: "normal",
    fetchSites: true,
  },
  professional: {
    seoCheckTop: 15,
    multiPageOnPage: true,
    multiPageMax: 8,
    technicalEnhance: true,
    offpagePhase5: true,
    offpageInitialQueries: 3,
    offpageAdaptiveExtra: 4,
    googleKeywordMax: 5,
    brandMentionCheck: true,
    brokenLinks: true,
    openPageScore: true,
    professionalSalesBrief: true,
    insightsBudgetSec: 120,
    enrichDepth: "full",
    fetchSites: true,
  },
};

export function parseDiscoveryAnalysisMode(raw: unknown): DiscoveryAnalysisMode {
  return DISCOVERY_ANALYSIS_MODES.includes(raw as DiscoveryAnalysisMode) ? (raw as DiscoveryAnalysisMode) : "standard";
}

export function resolveDiscoveryAnalysisExecution(
  mode: DiscoveryAnalysisMode,
  maxResults: number,
  admin: DiscoveryAnalysisAdminLimits = {},
): DiscoveryAnalysisExecution {
  const base = MODE_BASE[mode];
  const cap = admin.insightsCap && admin.insightsCap > 0
    ? Math.min(maxResults, admin.insightsCap)
    : maxResults;
  const insightsTarget = mode === "fast" ? Math.min(3, cap) : cap;
  return {
    mode,
    modeLabel: DISCOVERY_ANALYSIS_MODE_LABELS[mode],
    insightsTarget: Math.max(0, Math.min(60, insightsTarget)),
    seoCheckTop: admin.seoCheckTop ?? base.seoCheckTop,
    multiPageOnPage: base.multiPageOnPage,
    multiPageMax: admin.multiPageMax ?? base.multiPageMax,
    technicalEnhance: base.technicalEnhance,
    offpagePhase5: base.offpagePhase5,
    offpageInitialQueries: admin.offpageInitial ?? base.offpageInitialQueries,
    offpageAdaptiveExtra: admin.offpageAdaptiveExtra ?? base.offpageAdaptiveExtra,
    googleKeywordMax: admin.googleKeywords ?? base.googleKeywordMax,
    brandMentionCheck: base.brandMentionCheck,
    brokenLinks: base.brokenLinks,
    openPageScore: base.openPageScore,
    professionalSalesBrief: base.professionalSalesBrief,
    insightsBudgetSec: admin.insightsBudgetSec ?? base.insightsBudgetSec,
    enrichDepth: base.enrichDepth,
    fetchSites: base.fetchSites,
  };
}

export function analysisModeFromRunMeta(meta: DiscoveryRunMeta | undefined): DiscoveryAnalysisMode {
  return parseDiscoveryAnalysisMode(meta?.analysisMode ?? "standard");
}

export function stampAnalysisExecutionOnRun(
  meta: DiscoveryRunMeta | undefined,
  maxResults: number,
  admin?: DiscoveryAnalysisAdminLimits,
): DiscoveryRunMeta {
  const mode = analysisModeFromRunMeta(meta);
  const analysisExecution = resolveDiscoveryAnalysisExecution(mode, maxResults, admin);
  return { ...meta, analysisMode: mode, analysisExecution };
}

/** snapshot اجرا از قبل فریز شده — worker نباید سقف‌های admin را دوباره اعمال کند */
export function isAnalysisExecutionFrozen(meta: DiscoveryRunMeta | undefined): boolean {
  const ex = meta?.analysisExecution;
  return !!ex?.mode && meta?.analysisMode === ex.mode && typeof ex.insightsTarget === "number";
}