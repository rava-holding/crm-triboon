import type { DiscoveryRunMeta } from "./discovery-scoring-goals";

export const DISCOVERY_ANALYSIS_MODES = ["fast", "standard", "professional", "smart"] as const;
export type DiscoveryAnalysisMode = (typeof DISCOVERY_ANALYSIS_MODES)[number];

export const DEFAULT_DISCOVERY_ANALYSIS_MODE: DiscoveryAnalysisMode = "smart";

export function isSmartDiscoveryAnalysisMode(mode: DiscoveryAnalysisMode | undefined | null): boolean {
  return mode === "smart";
}

export const DISCOVERY_ANALYSIS_MODE_LABELS: Record<DiscoveryAnalysisMode, string> = {
  fast: "سریع",
  standard: "استاندارد",
  professional: "حرفه‌ای",
  smart: "کشف هوشمند",
};

/** یک جملهٔ کاربردی زیر انتخابگر (بدون جزئیات فنی) */
export const DISCOVERY_ANALYSIS_MODE_BLURB: Record<DiscoveryAnalysisMode, string> = {
  fast: "برای غربال اولیه و لیست کوتاه؛ کمترین زمان تا نتایج کشف.",
  standard: "تعادل سرعت و عمق تحلیل برای بیشتر نیازهای روزمره.",
  professional: "بیشترین عمق تحلیل و گزارش؛ مناسب تصمیم نهایی و مذاکره.",
  smart: "جست‌وجو، تطابق محصول، تحقیق شرکت و بک‌لینک اولیه برای همهٔ نتایج نهایی.",
};

/** راهنمای یک‌خطی برای آیکون کمک (Tooltip) */
export const DISCOVERY_ANALYSIS_MODE_HELP_SHORT: Record<DiscoveryAnalysisMode, string> = {
  fast: "کلیک برای توضیح حالت «سریع» — غربال اولیه با کمترین زمان و هزینه.",
  standard: "کلیک برای توضیح حالت «استاندارد» — تعادل سرعت، هزینه و عمق تحلیل.",
  professional: "کلیک برای توضیح حالت «حرفه‌ای» — بیشترین عمق گزارش و سئو برای تصمیم نهایی.",
  smart: "کشف هوشمند — تطابق محصول، تحقیق و بک‌لینک اولیه بدون سئوی خودکار.",
};

/** بلوک‌های راهنمای شفاف در پاپ‌اور کنار هر حالت کشف */
export type DiscoveryAnalysisModeHelpDetail = {
  what: string;
  research: string;
  costTime: string;
  when: string;
};

export const DISCOVERY_ANALYSIS_MODE_HELP_DETAIL: Record<DiscoveryAnalysisMode, DiscoveryAnalysisModeHelpDetail> = {
  fast: {
    what: "کشف از وب و منابع جست‌وجو اجرا می‌شود و لیست اولیهٔ تأمین‌کننده ساخته می‌شود؛ روی تعداد محدودی از نتایج برتر فقط امتیاز و تحلیل سبک می‌آید.",
    research: "تحقیق تکمیلی کم است: بدون عمق سئوی چندصفحه‌ای، بدون گزارش فروش حرفه‌ای و با حداقل واکشی صفحات سایت.",
    costTime: "هزینهٔ هوش مصنوعی و زمان اجرا کم‌ترین است؛ چون مراحل تحقیق و تحلیل پس از کشف محدودند.",
    when: "وقتی می‌خواهید سریع ببینید «چه کسانی هستند» و هنوز بین چند گزینه غربال اولیه می‌کنید — نه برای تصمیم نهایی مذاکره.",
  },
  standard: {
    what: "همان کشف کامل از گوگل، بازار و منابع فعال شما، به‌همراه امتیازدهی و تحلیل On-page متعادل روی کاندیداهای برتر.",
    research: "تحقیق تکمیلی میانه: واکشی صفحهٔ سایت، چک‌لیست سئو روی چند کاندید برتر، بخشی از Off-page و رصد محدود گوگل — بدون عمیق‌ترین گزارش فروش.",
    costTime: "هزینه و زمان در میانهٔ سه حالت است؛ بیشتر از «سریع» چون تحلیل پس از کشف بیشتر است، کمتر از «حرفه‌ای».",
    when: "برای اکثر نیازهای روزمره و تهاتر وقتی هم سرعت مهم است هم به شواهد کافی برای تماس اول نیاز دارید.",
  },
  professional: {
    what: "کشف کامل به‌همراه عمیق‌ترین تحلیل سئو، چندصفحه از هر سایت، بک‌لینک پایه، لینک‌های شکسته، Open Page و گزارش فروش حرفه‌ای روی کاندیداهای برتر.",
    research: "بیشترین تحقیق پس از کشف: چند URL از سایت هر کاندید، تکنیکال HTML، تحقیق شرکت عمیق‌تر و گزارش آمادهٔ مذاکره.",
    costTime: "هزینهٔ هوش مصنوعی و زمان اجرا بیشتر است؛ دقیقاً چون تحقیق و تحلیل تکمیلی گسترده‌تر از دو حالت دیگر است.",
    when: "قبل از مذاکره جدی، تهاتر با مبلغ بالا، یا وقتی باید با شواهد فنی و فروش به مدیر/طرف مقابل توضیح دهید.",
  },
  smart: {
    what: "کشف یکپارچه از وب با تطابق واقعی محصول، تحقیق شرکت و تماس، و بک‌لینک اولیه برای هر تأمین‌کنندهٔ نهایی.",
    research: "تحقیق کامل روی همهٔ نتایج ذخیره‌شده؛ تحلیل سئوی جامع فقط با دکمهٔ روی کارت.",
    costTime: "متناسب با تعداد نتیجه و بک‌لینک در بودجهٔ تأییدشده.",
    when: "پیش‌فرض کشف جدید تریبون.",
  },
};

/** توضیح تخصصی حالت — فقط قابلیت‌هایی که در snapshot اجرا واقعاً فعال‌اند */
export function discoveryAnalysisModeTooltip(
  mode: DiscoveryAnalysisMode,
  maxResults: number,
  admin: DiscoveryAnalysisAdminLimits = {},
): string {
  if (mode === "smart") {
    return "واکشی سایت · تحقیق شرکت برای همهٔ فینالیست‌ها · بک‌لینک و رپورتاژ اولیه · بدون On-page و تحلیل جامع سئو";
  }
  const resolved = resolveDiscoveryAnalysisExecution(mode, maxResults, admin);
  const ex = mode === "professional"
    ? { ...resolved, googleKeywordMax: 0, brandMentionCheck: false }
    : resolved;
  const parts: string[] = [];
  if (ex.multiPageOnPage && ex.multiPageMax > 1) parts.push(`On-page چندصفحه (حداکثر ${ex.multiPageMax} URL)`);
  else parts.push("On-page تک‌صفحه");
  if (ex.fetchSites) parts.push("دریافت صفحهٔ سایت کاندیدها");
  if (ex.offpagePhase5 && ex.offpageInitialQueries > 0) {
    const extra = ex.offpageAdaptiveExtra > 0 ? ` + حداکثر ${ex.offpageAdaptiveExtra} جست‌وجوی تطبیقی` : "";
    parts.push(`Off-page (${ex.offpageInitialQueries} جست‌وجوی اولیه${extra})`);
  }
  if (ex.seoCheckTop > 0) parts.push(`چک‌لیست SEO روی ${ex.seoCheckTop} کاندید برتر`);
  if (ex.technicalEnhance) parts.push("تقویت تحلیل فنی HTML");
  if (ex.googleKeywordMax > 0) parts.push(`رصد کلمه در گوگل (حداکثر ${ex.googleKeywordMax})`);
  if (ex.brandMentionCheck) parts.push("بررسی ذکر برند");
  if (ex.brokenLinks) parts.push("لینک‌های شکسته");
  if (ex.openPageScore) parts.push("امتیاز Open Page");
  if (ex.professionalSalesBrief) parts.push("گزارش فروش حرفه‌ای");
  if (ex.enrichDepth === "full") parts.push("تحقیق شرکت (کامل)");
  else if (ex.enrichDepth === "normal") parts.push("تحقیق شرکت (معمولی)");
  if (ex.insightsBudgetSec > 0 && mode !== "fast") parts.push(`بودجهٔ تکمیل گزارش حدود ${ex.insightsBudgetSec} ثانیه`);
  if (mode === "professional") parts.push("رصد کلمه در گوگل و ذکر برند در این اجرا غیرفعال است (بک‌لینک و Off-page پایه فعال)");
  return parts.join(" · ");
}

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
    depth: "On-page چندصفحه، تکنیکال، بک‌لینک/Off-page پایه، OPS، لینک شکسته و گزارش فروش؛ رصد کلمهٔ گوگل و ذکر برند در این نسخه خاموش",
    quality: "بیشترین عمق تحلیل و شواهد برای مذاکره",
    costHint: "بالاتر — متناسب با سقف نتیجه و عمق SEO",
    timeHint: "طولانی‌تر؛ موازی‌سازی در موتور",
    recommended: true,
  },
  smart: {
    title: "کشف هوشمند",
    depth: "تطابق محصول، تحقیق شرکت، بک‌لینک اولیه؛ بدون سئوی خودکار",
    quality: "تعادل کیفیت، سرعت و هزینه برای اکثر کشف‌ها",
    costHint: "بر اساس تعداد نتیجه و بک‌لینک در بودجهٔ تأییدشده",
    timeHint: "متناسب با تعداد تأمین‌کننده",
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
    insightsBudgetSec: 180,
    enrichDepth: "full",
    fetchSites: true,
  },
  smart: {
    seoCheckTop: 0,
    multiPageOnPage: false,
    multiPageMax: 1,
    technicalEnhance: false,
    offpagePhase5: false,
    offpageInitialQueries: 3,
    offpageAdaptiveExtra: 0,
    googleKeywordMax: 0,
    brandMentionCheck: false,
    brokenLinks: false,
    openPageScore: false,
    professionalSalesBrief: false,
    insightsBudgetSec: 0,
    enrichDepth: "full",
    fetchSites: true,
  },
};

export function parseDiscoveryAnalysisMode(raw: unknown): DiscoveryAnalysisMode {
  return DISCOVERY_ANALYSIS_MODES.includes(raw as DiscoveryAnalysisMode)
    ? (raw as DiscoveryAnalysisMode)
    : DEFAULT_DISCOVERY_ANALYSIS_MODE;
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
  const modeLabel = mode === "smart" ? "کشف هوشمند" : DISCOVERY_ANALYSIS_MODE_LABELS[mode];
  return {
    mode,
    modeLabel,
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

/** سقف کاندیدهایی که تحلیل تکمیلی / امتیازدهی AI روی آن‌ها انجام می‌شود */
export function discoveryInsightsTargetCap(
  maxResults: number,
  exec: DiscoveryAnalysisExecution | undefined | null,
): number {
  if (!exec) return Math.max(0, maxResults);
  return Math.min(Math.max(0, maxResults), Math.max(0, exec.insightsTarget));
}

/** تعداد شرکت‌هایی که تحقیق پروفایل (تماس و معرفی) در یک اجرا می‌زند — همهٔ نتایج ذخیره‌شده تا maxResults؛ enrichTop فقط خاموش/روشن (۰ = خاموش). */
export function discoveryEnrichPoolCap(
  poolSize: number,
  maxResults: number,
  _exec: DiscoveryAnalysisExecution | undefined | null,
  enrichTop: number,
): number {
  if (enrichTop <= 0 || poolSize <= 0) return 0;
  return Math.min(poolSize, Math.max(0, maxResults));
}

/** snapshot اجرا از قبل فریز شده — worker نباید سقف‌های admin را دوباره اعمال کند */
export function isAnalysisExecutionFrozen(meta: DiscoveryRunMeta | undefined): boolean {
  const ex = meta?.analysisExecution;
  return !!ex?.mode && meta?.analysisMode === ex.mode && typeof ex.insightsTarget === "number";
}