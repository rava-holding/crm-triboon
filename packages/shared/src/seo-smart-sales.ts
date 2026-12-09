import type { BarterEligibilityStatus } from "./seo-discovery-scores";
import type { SeoAnalysisReport } from "./seo-analysis";
import type { SeoDiscoveryScores, TribunePurchaseSnapshot } from "./seo-discovery-scores";
import type { SeoFacts } from "./scoring";

/** خدمات/محصولاتی که در پنل تهاتر و لیست‌های رسانه‌ای تریبون پشتیبانی می‌شوند — نه خدمات عمومی بازار. */
export const TRIBUNE_CONFIRMED_SEO_OFFERS = {
  technicalAudit: "ممیزی و رفع ایرادهای سئوی تکنیکال (با تکیه بر تحلیل کشف)",
  onPageSeo: "بهبود سئوی داخلی صفحات (عنوان، متا، ساختار)",
  contentInternal: "تولید محتوا و لینک‌سازی داخلی",
  reportageBarter: "رپورتاژ و لینک‌سازی خارجی (تهاتر رسانه‌ای تریبون)",
  seoProgram: "برنامهٔ توسعهٔ فعالیت‌های سئو و رسانه",
  expertReview: "بررسی تخصصی سئو و اولویت‌بندی اقدام‌ها",
} as const;

export type SeoNeedId =
  | "technical_seo"
  | "onpage_seo"
  | "content_internal_links"
  | "reportage_external_ready"
  | "expert_review"
  | "seo_expansion_ready"
  | "insufficient_data";

export const SEO_NEED_LABELS: Record<SeoNeedId, string> = {
  technical_seo: "نیاز به اصلاح سئوی تکنیکال",
  onpage_seo: "نیاز به بهبود سئوی داخلی",
  content_internal_links: "نیاز به محتوا و لینک‌سازی داخلی",
  reportage_external_ready: "آمادگی احتمالی برای رپورتاژ و لینک‌سازی خارجی",
  expert_review: "نیاز به بررسی تخصصی سئو",
  seo_expansion_ready: "آمادگی برای توسعهٔ فعالیت‌های سئو",
  insufficient_data: "اطلاعات ناکافی برای تصمیم‌گیری",
};

export interface SmartSalesPitch {
  opening: string;
  valueProposition: string;
  focus: string;
  shortText: string;
  discoveryQuestion: string;
}

export interface SmartSalesRecommendation {
  ruleVersion: 1;
  primaryNeed: string;
  detectedNeeds: SeoNeedId[];
  primaryService: string;
  complementaryServices: string[];
  rationale: string;
  deprioritized: string[];
  nextAction: string;
  confidence: "low" | "medium" | "high";
  limitations: string[];
  pitch: SmartSalesPitch;
}

export interface SmartSalesInput {
  supplierName: string;
  domain?: string | null;
  report?: SeoAnalysisReport | null;
  seoFacts?: SeoFacts | null;
  discoveryScores?: SeoDiscoveryScores | null;
  barterEligibility?: BarterEligibilityStatus;
  purchases?: TribunePurchaseSnapshot;
}

const TECH_WEAK = 55;
const ONPAGE_WEAK = 50;
const EXTERNAL_STRONG = 62;
const EXTERNAL_WEAK = 48;
const OVERALL_STRONG = 68;

function pillar(scores: SeoDiscoveryScores | null | undefined, key: "internal" | "technical" | "external" | "google"): number | null {
  if (!scores) return null;
  return scores.breakdown.seoHealth[key];
}

export function detectSeoNeeds(input: SmartSalesInput): SeoNeedId[] {
  const scores = input.discoveryScores;
  const cov = scores?.analysisCoverage ?? 0;
  if (!scores || cov < 0.25) return ["insufficient_data"];
  if (input.report != null && input.report.status !== "ok") return ["insufficient_data"];

  const needs: SeoNeedId[] = [];
  const tech = pillar(scores, "technical");
  const internal = pillar(scores, "internal");
  const external = pillar(scores, "external");
  const google = pillar(scores, "google");
  const health = scores.seoHealthScore;

  if (tech != null && tech < TECH_WEAK) needs.push("technical_seo");
  if (internal != null && internal < ONPAGE_WEAK) needs.push("onpage_seo");
  if ((internal != null && internal < 65) || (google != null && google < 45)) needs.push("content_internal_links");

  const gap = scores.breakdown.salesOpportunity.tribuneServiceGap;
  const commercial = scores.breakdown.salesOpportunity.commercial;
  if (
    external != null &&
    external < EXTERNAL_WEAK &&
    (commercial ?? 0) >= 50 &&
    gap != null &&
    gap >= 40 &&
    input.barterEligibility !== "disallowed"
  ) {
    needs.push("reportage_external_ready");
  }

  if (
    health != null &&
    health >= OVERALL_STRONG &&
    (external ?? 0) >= EXTERNAL_STRONG &&
    (google ?? 0) >= 50
  ) {
    needs.push("seo_expansion_ready");
  }

  if (!needs.length) {
    if (cov < 0.5) return ["insufficient_data"];
    needs.push("expert_review");
  }
  return needs;
}

export function buildSmartSalesRecommendation(input: SmartSalesInput): SmartSalesRecommendation {
  const needs = detectSeoNeeds(input);
  const name = input.supplierName?.trim() || input.domain || "این تأمین‌کننده";
  const limitations: string[] = [];
  const barter = input.barterEligibility ?? input.discoveryScores?.barterEligibility ?? "unknown";
  const purchases = input.purchases ?? input.discoveryScores?.tribunePurchases;
  const sales = input.discoveryScores?.salesOpportunityScore ?? null;

  if (purchases?.status === "unknown") limitations.push("سوابق خرید از تریبون نامشخص است؛ پیشنهاد بر اساس سئو و سیگنال تجاری است.");
  if ((input.discoveryScores?.analysisCoverage ?? 0) < 0.5) limitations.push("پوشش تحلیل سئو ناقص است؛ قبل از تعهد، تحلیل تکمیلی توصیه می‌شود.");
  if (barter === "unknown") limitations.push("صلاحیت تهاتر نامشخص است؛ وضعیت نامشخص به‌معنی مجاز بودن تهاتر نیست.");
  if (barter === "disallowed") limitations.push("صلاحیت تهاتر فعلاً غیرمجاز است؛ pitch بدون وعدهٔ تهاتر تنظیم شده است.");

  let primaryNeed = SEO_NEED_LABELS[needs[0]];
  let primaryService: string = TRIBUNE_CONFIRMED_SEO_OFFERS.expertReview;
  let complementary: string[] = [];
  let deprioritized: string[] = [];
  let rationale = "";
  let nextAction = "نمایش خلاصه به کارشناس و تأیید قبل از تماس.";
  let confidence: SmartSalesRecommendation["confidence"] = "medium";

  if (needs[0] === "insufficient_data") {
    primaryService = TRIBUNE_CONFIRMED_SEO_OFFERS.expertReview;
    rationale = "دادهٔ سئوی کافی برای اولویت‌بندی خودکار نیست؛ قدم اول جمع‌آوری تحلیل تکمیلی یا بک‌لینک است.";
    nextAction = "اجرای تحلیل تکمیلی سئو (فاز ۱) یا امتیازدهی دوباره پس از خواندن سایت.";
    confidence = "low";
    complementary = [TRIBUNE_CONFIRMED_SEO_OFFERS.technicalAudit];
  } else if (needs.includes("reportage_external_ready") && barter !== "disallowed") {
    primaryService = TRIBUNE_CONFIRMED_SEO_OFFERS.reportageBarter;
    rationale = "سیگنال تجاری مناسب و فاصلهٔ خدمات رسانه‌ای دیده شد؛ رپورتاژ و لینک‌سازی تریبون گام اصلی است.";
    complementary = [TRIBUNE_CONFIRMED_SEO_OFFERS.onPageSeo, TRIBUNE_CONFIRMED_SEO_OFFERS.technicalAudit];
    if (barter === "manager_review") limitations.push("تهاتر نیازمند تأیید مدیر است؛ در pitch صریحاً بگویید.");
    if (barter === "unknown") limitations.push("وضعیت تهاتر نامشخص است و به‌معنی مجاز بودن تهاتر نیست.");
  } else if (needs.includes("technical_seo") && (pillar(input.discoveryScores, "technical") ?? 100) < TECH_WEAK) {
    primaryService = TRIBUNE_CONFIRMED_SEO_OFFERS.technicalAudit;
    rationale = "نمرهٔ تکنیکال پایین‌تر از آستانه است؛ رفع خطاهای پایه قبل از سرمایه‌گذاری روی محتوا و لینک منطقی‌تر است.";
    complementary = [TRIBUNE_CONFIRMED_SEO_OFFERS.onPageSeo];
    deprioritized = barter === "disallowed" ? [TRIBUNE_CONFIRMED_SEO_OFFERS.reportageBarter] : [];
  } else if (needs.includes("onpage_seo") || needs.includes("content_internal_links")) {
    primaryService = needs.includes("content_internal_links")
      ? TRIBUNE_CONFIRMED_SEO_OFFERS.contentInternal
      : TRIBUNE_CONFIRMED_SEO_OFFERS.onPageSeo;
    rationale = "سیگنال داخلی/محتوا ضعیف‌تر از خارجی یا رتبهٔ نمونهٔ گوگل است؛ تمرکز روی صفحات و محتوا بازدهی سریع‌تری دارد.";
    complementary = [TRIBUNE_CONFIRMED_SEO_OFFERS.technicalAudit];
    if ((pillar(input.discoveryScores, "external") ?? 0) >= EXTERNAL_STRONG) {
      deprioritized.push(TRIBUNE_CONFIRMED_SEO_OFFERS.reportageBarter);
      rationale += " فعالیت خارجی نسبتاً قوی است؛ رپورتاژ فعلاً اولویت پایین‌تر دارد.";
    }
  } else if (needs.includes("reportage_external_ready")) {
    primaryService = TRIBUNE_CONFIRMED_SEO_OFFERS.reportageBarter;
    rationale = "سیگنال تجاری مناسب و فاصلهٔ خدمات رسانه‌ای دیده شد؛ رپورتاژ تهاتری تریبون می‌تواند گام بعدی باشد.";
    complementary = [TRIBUNE_CONFIRMED_SEO_OFFERS.onPageSeo];
    if (barter === "manager_review") limitations.push("تهاتر نیازمند تأیید مدیر است؛ در pitch صریحاً بگویید.");
    if (barter === "disallowed") {
      primaryService = TRIBUNE_CONFIRMED_SEO_OFFERS.onPageSeo;
      rationale = "با وجود فرصت رسانه‌ای، تهاتر مجاز نیست؛ پیشنهاد روی بهبود داخلی متمرکز شد.";
      deprioritized = [TRIBUNE_CONFIRMED_SEO_OFFERS.reportageBarter];
    }
  } else if (needs.includes("seo_expansion_ready")) {
    primaryService = TRIBUNE_CONFIRMED_SEO_OFFERS.seoProgram;
    rationale = "سلامت سئوی کلی و سیگنال خارجی/گوگل نسبتاً خوب است؛ می‌توان برنامهٔ توسعه و مقیاس پیشنهاد داد.";
    complementary = [TRIBUNE_CONFIRMED_SEO_OFFERS.reportageBarter];
    if (sales != null && sales < 45) {
      limitations.push("فرصت فروش پایین است؛ حتی با سئوی خوب ممکن است تطابق نیاز ضعیف باشد.");
      confidence = "low";
    }
  } else {
    primaryService = TRIBUNE_CONFIRMED_SEO_OFFERS.expertReview;
    rationale = "چند سیگنال متناقض یا مرزی است؛ جلسهٔ کوتاه ارزیابی قبل از بستهٔ قطعی پیشنهاد می‌شود.";
    complementary = [TRIBUNE_CONFIRMED_SEO_OFFERS.technicalAudit, TRIBUNE_CONFIRMED_SEO_OFFERS.contentInternal];
  }

  if (confidence !== "low" && limitations.length <= 1 && (input.discoveryScores?.analysisConfidence ?? 0) >= 0.35) confidence = "high";

  const pitch: SmartSalesPitch = {
    opening: `سلام؛ دربارهٔ وضعیت آنلاین ${name} تحلیل اولیه داریم و می‌خواهیم هم‌راستا با نیاز شما یک قدم مشخص پیشنهاد دهیم.`,
    valueProposition: primaryService,
    focus: primaryNeed,
    shortText: `${name} عزیز، بر اساس بررسی اولیهٔ سایت، ${primaryNeed.toLowerCase()} برجسته است. پیشنهاد ما «${primaryService}» است — ${rationale.split(".")[0]}.`,
    discoveryQuestion:
      purchases?.status === "known" && (purchases.purchaseCount ?? 0) > 0
        ? "الان بیشتر دنبال تقویت برند در گوگل هستید یا افزایش فروش مستقیم از سایت؟"
        : "اولویت شما برای سه ماه آینده چیست: دیده‌شدن در گوگل، فروش بیشتر از سایت، یا هر دو؟",
  };

  if (barter === "disallowed" && pitch.shortText.includes("تهاتر")) {
    pitch.shortText = pitch.shortText.replace(/تهاتر/g, "همکاری");
  }
  if (barter === "disallowed" && !deprioritized.includes(TRIBUNE_CONFIRMED_SEO_OFFERS.reportageBarter)) {
    deprioritized.push(TRIBUNE_CONFIRMED_SEO_OFFERS.reportageBarter);
  }

  return {
    ruleVersion: 1,
    primaryNeed,
    detectedNeeds: needs,
    primaryService,
    complementaryServices: complementary.filter((s) => s !== primaryService),
    rationale,
    deprioritized,
    nextAction,
    confidence,
    limitations,
    pitch,
  };
}