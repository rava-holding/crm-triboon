import type { SeoAnalysisReport } from "./seo-analysis";
import type { SeoFacts } from "./scoring";
import type { SeoDiscoveryScores } from "./seo-discovery-scores";
import { SEO_NEED_LABELS, buildSmartSalesRecommendation, type SmartSalesRecommendation } from "./seo-smart-sales";
import type { SeoMultiPageAudit } from "./seo-multipage-audit";
import { bucketOffpageEvidence } from "./seo-offpage-adaptive";

export interface ProfessionalSalesIssue {
  url?: string;
  issue: string;
  evidence: string;
}

export interface ProfessionalSalesServiceRow {
  service: string;
  rationale: string;
  evidence: string;
  priority: "high" | "medium" | "low";
}

/** گزارش ساختاریافته برای فروش — پایهٔ قاعده‌محور؛ در API با مدل پنل غنی می‌شود */
export interface ProfessionalSalesBrief {
  ruleVersion: 1;
  businessSummary: string;
  seoStrengths: string[];
  topIssues: ProfessionalSalesIssue[];
  opportunities: string[];
  tribuneServices: ProfessionalSalesServiceRow[];
  needsConfirmation: string[];
  limitations: string[];
  smartSales: SmartSalesRecommendation;
  aiMock: { used: boolean; note: string };
}

export interface ProfessionalSalesBriefInput {
  supplierName: string;
  domain?: string | null;
  report?: SeoAnalysisReport | null;
  seoFacts?: SeoFacts | null;
  discoveryScores?: SeoDiscoveryScores | null;
  multiPage?: SeoMultiPageAudit | null;
}

function collectStrengths(report: SeoAnalysisReport | null | undefined, scores: SeoDiscoveryScores | null | undefined): string[] {
  const s: string[] = [];
  const b = scores?.breakdown.seoHealth;
  if ((b?.technical ?? 0) >= 65) s.push("شاخص تکنیکال در نمونهٔ بررسی‌شده قابل قبول است");
  if ((b?.external ?? 0) >= 60) s.push("سیگنال خارجی در محدودهٔ بررسی دیده شد (نه معیار کل وب)");
  if (report?.technical.schemaTypes.value?.length) s.push(`دادهٔ ساختاریافته: ${report.technical.schemaTypes.value.slice(0, 3).join("، ")}`);
  if (!s.length) s.push("نقطهٔ قوت برجسته‌ای در دادهٔ موجود خودکار تشخیص داده نشد");
  return s;
}

function collectIssues(input: ProfessionalSalesBriefInput): ProfessionalSalesIssue[] {
  const issues: ProfessionalSalesIssue[] = [];
  const mp = input.multiPage ?? input.report?.multiPage?.value ?? null;
  if (mp) {
    for (const p of mp.pages.filter((row) => row.contentSignals.missingH1 || row.contentSignals.missingMetaDescription)) {
      if (p.contentSignals.missingH1) issues.push({ url: p.url, issue: "فقدان H1", evidence: "HTML نمونهٔ بررسی‌شده" });
      if (p.contentSignals.missingMetaDescription) issues.push({ url: p.url, issue: "فقدان meta description", evidence: "HTML نمونهٔ بررسی‌شده" });
    }
    if (mp.duplicateTitles.length) {
      issues.push({
        issue: "عنوان‌های تکراری بین صفحات نمونه",
        evidence: mp.duplicateTitles.slice(0, 3).join(" | "),
      });
    }
  } else if (input.report?.internal.headings.value?.missingH1) {
    issues.push({ url: input.domain ? `https://${input.domain}/` : undefined, issue: "فقدان H1 در صفحهٔ اصلی", evidence: "تحلیل On-page" });
  }
  const buckets = bucketOffpageEvidence(input.seoFacts?.samples ?? [], input.seoFacts?.seoEvidence?.inferredNotes ?? []);
  if (!buckets.verifiedBacklinks.length && input.seoFacts?.referringHosts === 0) {
    issues.push({
      issue: "شواهد بک‌لینک تأییدشده در جست‌وجوی محدود دیده نشد",
      evidence: "صفر در بررسی انجام‌شده؛ معادل نبود بک‌لینک در کل وب نیست",
    });
  }
  return issues.slice(0, 8);
}

export function buildProfessionalSalesBrief(input: ProfessionalSalesBriefInput): ProfessionalSalesBrief {
  const name = input.supplierName?.trim() || input.domain || "کسب‌وکار";
  const smart = buildSmartSalesRecommendation({
    supplierName: name,
    domain: input.domain,
    report: input.report,
    seoFacts: input.seoFacts,
    discoveryScores: input.discoveryScores,
  });

  const cov = input.discoveryScores?.analysisCoverage ?? 0;
  const businessSummary = cov >= 0.5
    ? `${name}: تحلیل اولیه سئو و تطابق نیاز انجام شده؛ امتیاز سلامت سئو ${input.discoveryScores?.seoHealthScore ?? "—"} و فرصت فروش ${input.discoveryScores?.salesOpportunityScore ?? "—"}.`
    : `${name}: دادهٔ تحلیل محدود است؛ قبل از pitch قطعی نیاز به تکمیل میدانی/تحلیل دارید.`;

  const opportunities: string[] = [];
  if (smart.detectedNeeds.includes("technical_seo")) opportunities.push("رفع موانع تکنیکال قبل از سرمایه‌گذاری محتوا");
  if (smart.detectedNeeds.includes("onpage_seo")) opportunities.push("بهبود عنوان، متا و ساختار صفحات کلیدی");
  if (smart.detectedNeeds.includes("reportage_external_ready")) opportunities.push("بررسی رپورتاژ/لینک خارجی با تهاتر رسانه‌ای (در صورت تأیید صلاحیت)");
  if (!opportunities.length) opportunities.push("جلسهٔ کوتاه ارزیابی برای اولویت‌بندی اقدام‌ها");

  const tribuneServices: ProfessionalSalesServiceRow[] = [
    {
      service: smart.primaryService,
      rationale: smart.rationale,
      evidence: smart.detectedNeeds[0] ? SEO_NEED_LABELS[smart.detectedNeeds[0]] : "تحلیل خودکار",
      priority: smart.confidence === "high" ? "high" : smart.confidence === "medium" ? "medium" : "low",
    },
  ];
  for (const c of smart.complementaryServices.slice(0, 2)) {
    tribuneServices.push({
      service: c,
      rationale: "خدمت مکمل بر اساس نیازهای فرعی تشخیص‌داده‌شده",
      evidence: smart.rationale.slice(0, 120),
      priority: "medium",
    });
  }

  const needsConfirmation = [
    "اولویت واقعی کسب‌وکار (فروش مستقیم vs برند) قبل از مذاکره",
    "بودجه و زمان‌بندی احتمالی",
  ];
  if ((input.discoveryScores?.barterEligibility ?? "unknown") === "unknown") {
    needsConfirmation.push("وضعیت صلاحیت تهاتر با مدیر");
  }

  return {
    ruleVersion: 1,
    businessSummary,
    seoStrengths: collectStrengths(input.report, input.discoveryScores),
    topIssues: collectIssues(input),
    opportunities,
    tribuneServices,
    needsConfirmation,
    limitations: [...smart.limitations, "هیچ قصد خرید یا بودجهٔ ساختگی ایجاد نشده است"],
    smartSales: smart,
    aiMock: { used: false, note: "جمع‌بندی rule-based؛ مرحلهٔ بعد می‌تواند تحت بودجه مشترک به AI متصل شود" },
  };
}

/** بدون شواهد کافی پیشنهاد پررنگ نساز */
export function professionalSalesBriefAllowed(input: ProfessionalSalesBriefInput): boolean {
  const needs = buildSmartSalesRecommendation({
    supplierName: input.supplierName,
    domain: input.domain,
    report: input.report,
    seoFacts: input.seoFacts,
    discoveryScores: input.discoveryScores,
  }).detectedNeeds;
  return !needs.includes("insufficient_data") || (input.discoveryScores?.analysisCoverage ?? 0) >= 0.35;
}