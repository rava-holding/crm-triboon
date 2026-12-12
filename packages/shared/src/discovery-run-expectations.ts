import { discoveryEnrichPoolCap } from "./discovery-analysis-mode";
import type { DiscoveryAnalysisExecution } from "./discovery-analysis-mode";
import { faNum } from "./format";
import type { DiscoveryStage, JobProgressRunContext } from "./progress";

/** تعهد کوتاه برای مودال «شروع کشف» و هدر پیشرفت زنده */
export function discoveryRunPledgeBullets(
  exec: DiscoveryAnalysisExecution | null | undefined,
  maxResults: number,
  enrichTop = 10,
): string[] {
  if (!exec) return ["اجرای کشف با تنظیمات پیش‌فرض سیستم."];
  const bullets: string[] = [];
  const finalists = Math.min(maxResults, exec.insightsTarget);
  bullets.push(`حالت ${exec.modeLabel}: تحلیل هوشمند روی تا ${faNum(finalists)} فینالیست برتر`);

  if (exec.fetchSites) bullets.push("خواندن صفحهٔ سایت برای اعتبارسنجی تطابق با نیاز");
  else bullets.push("در این حالت صفحهٔ سایت فقط در صورت نیاز معیارها واکشی سبک می‌شود");

  if (exec.seoCheckTop > 0) {
    bullets.push(`جست‌وجوی بک‌لینک و رپورتاژ برای ${faNum(Math.min(maxResults, exec.seoCheckTop))} کاندید`);
  } else {
    bullets.push("بدون مرحلهٔ جداگانهٔ بک‌لینک/رپورتاژ (حالت سریع)");
  }

  const enrichCap = discoveryEnrichPoolCap(maxResults, maxResults, exec, enrichTop);
  if (enrichCap > 0) {
    const depth =
      exec.enrichDepth === "full" ? "عمیق" : exec.enrichDepth === "normal" ? "معمولی" : "خلاصه";
    bullets.push(`تحقیق شرکت و تماس با AI (${depth}) · حداکثر ${faNum(enrichCap)} شرکت`);
  }

  bullets.push("امتیازدهی و شاخص‌های فرصت فروش خدمات تریبون با مدل AI");

  if (finalists <= 0) {
    bullets.push("تحلیل تکمیلی سئو روی فینالیست‌ها در این حالت انجام نمی‌شود");
    return bullets;
  }

  if (exec.multiPageOnPage && exec.multiPageMax > 1) {
    bullets.push(`تحلیل جامع سئو: On-page چندصفحه (تا ${faNum(exec.multiPageMax)} URL از هر سایت)`);
  } else {
    bullets.push("تحلیل سئو: On-page تک‌صفحه برای فینالیست‌ها");
  }

  if (exec.technicalEnhance) bullets.push("بررسی Technical SEO (HTML و ساختار)");
  if (exec.professionalSalesBrief) bullets.push("گزارش فروش حرفه‌ای آمادهٔ مذاکره");
  if (exec.openPageScore) bullets.push("امتیاز OpenPageScore");
  if (exec.brokenLinks) bullets.push("لینک‌های شکسته (درخواست مستقیم به سایت)");
  if (exec.googleKeywordMax > 0) bullets.push(`رصد دیده‌شدن در گوگل (تا ${faNum(exec.googleKeywordMax)} کلمه)`);
  else if (exec.mode === "professional") {
    bullets.push("رصد پولی گوگل، ذکر برند و Off-page تطبیقی در این اجرا غیرفعال است");
  }
  if (exec.brandMentionCheck) bullets.push("بررسی اشاره به برند در وب");

  return bullets;
}

/** توضیح کاربرپسند هر مرحلهٔ قطار — متناسب با snapshot همین اجرا */
export function discoveryStageUserHint(stage: DiscoveryStage, ctx?: JobProgressRunContext): string {
  const mode = ctx?.analysisModeLabel ?? "کشف";
  const cap = ctx?.insightsTarget ?? 0;
  const mp = ctx?.multiPageOnPage && (ctx.multiPageMax ?? 1) > 1;
  const seoTop = ctx?.seoCheckTop ?? 0;

  switch (stage) {
    case "history":
      return "تأمین‌کننده‌های داخلی و سابقهٔ تهاتر که به این نیاز نزدیک‌اند.";
    case "search":
      return "جست‌وجو در گوگل، بازارگاه‌ها و منابع فعالِ همین نیاز طبق عبارت‌های شما.";
    case "merge":
      return "ادغام نتایج تکراری و حذف دامنه‌هایی که قبلاً دیده شده‌اند.";
    case "sites":
      return ctx?.fetchSites
        ? `خواندن متن صفحهٔ اصلی سایت‌ها برای تطابق با نیاز (حالت ${mode}).`
        : `در حالت ${mode} واکشی گستردهٔ سایت خاموش است؛ معیارها با شواهد موجود ارزیابی می‌شوند.`;
    case "seo":
      return seoTop > 0
        ? `بررسی بک‌لینک و رپورتاژ برای تا ${faNum(seoTop)} کاندید برتر — بخشی از Off-page همین اجرا.`
        : "در این حالت مرحلهٔ بک‌لینک جداگانه انجام نمی‌شود.";
    case "enrich": {
      const depth =
        ctx?.enrichDepth === "full" ? "عمیق" : ctx?.enrichDepth === "normal" ? "معمولی" : "خلاصه";
      return cap > 0
        ? `تحقیق شرکت، تماس و پروفایل با AI (${depth}) · تا ${faNum(cap)} شرکت در حالت ${mode}.`
        : `تحقیق شرکت با AI در حالت ${mode}.`;
    }
    case "score":
      return ctx?.professionalSalesBrief
        ? `امتیازدهی هوشمند، فرصت فروش و آماده‌سازی گزارش مذاکره برای تا ${faNum(cap)} فینالیست (${mode}).`
        : `امتیازدهی هوشمند و شاخص فرصت فروش تریبون برای تا ${faNum(cap)} فینالیست (${mode}).`;
    case "insights":
      if (cap <= 0) return "تحلیل تکمیلی سئو در این اجرا فعال نیست.";
      return mp
        ? `تحلیل جامع سئو با AI: چندصفحه، تکنیکال و شواهد Off-page برای ${faNum(cap)} فینالیست (${mode}).`
        : `تحلیل سئو با AI: On-page و تکمیلی برای ${faNum(cap)} فینالیست (${mode}).`;
    case "save":
      return "ذخیرهٔ تأمین‌کنندگان واجد شرایط در صف تأیید شما.";
    default:
      return "";
  }
}