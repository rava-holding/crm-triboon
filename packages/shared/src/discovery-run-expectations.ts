import { discoveryEnrichPoolCap } from "./discovery-analysis-mode";
import type { DiscoveryAnalysisExecution } from "./discovery-analysis-mode";
import { faNum } from "./format";
import type { DiscoveryStage, JobProgressRunContext } from "./progress";

/** تعهد کوتاه برای مودال «شروع کشف» و هدر پیشرفت زنده */
export function discoveryRunPledgeBullets(
  exec: DiscoveryAnalysisExecution | null | undefined,
  maxResults: number,
  enrichTop = 1,
): string[] {
  if (!exec) return ["اجرای کشف با تنظیمات پیش‌فرض سیستم."];
  if (exec.mode === "smart") {
    const n = Math.max(1, maxResults);
    return [
      "فهم نیاز و نوع کالا از عنوان نیاز، بدون حدس تماس.",
      `جست‌وجوی وب و پالایش؛ فقط تأمین‌کنندگانی که شواهد عرضهٔ محصول دارند وارد فینالیست می‌شوند.`,
      `تحقیق شرکت و تماس برای همهٔ ${faNum(n)} نتیجهٔ نهایی.`,
      `بک‌لینک و رپورتاژ اولیه برای همان ${faNum(n)} نتیجه، داخل بودجهٔ تأییدشده.`,
      "امتیاز تطابق نیاز و رتبه‌بندی پس از تحقیق؛ تحلیل سئوی جامع فقط با دکمهٔ روی کارت.",
    ];
  }
  const bullets: string[] = [];
  const finalists = Math.min(maxResults, exec.insightsTarget);
  const finalistPhrase = `${faNum(finalists)} فینالیست برتر`;

  bullets.push(
    `بعد از جست‌وجوی وب، روی ${finalistPhrase} امتیازدهی هوشمند و تحلیل تکمیلی انجام می‌شود (نه روی همهٔ نتایج خام).`,
  );

  if (exec.fetchSites) {
    bullets.push("صفحهٔ اصلی سایت کاندیدها خوانده می‌شود تا ببینیم با نیاز شما جور است یا نه.");
  } else {
    bullets.push("واکشی گستردهٔ صفحهٔ سایت انجام نمی‌شود؛ فقط در صورت لزوم، متن سبک از سایت گرفته می‌شود.");
  }

  if (exec.seoCheckTop > 0) {
    const seoN = Math.min(maxResults, exec.seoCheckTop);
    bullets.push(`برای ${faNum(seoN)} کاندید اول، بک‌لینک و رپورتاژ در وب جست‌وجو می‌شود.`);
  } else {
    bullets.push("مرحلهٔ جداگانهٔ جست‌وجوی بک‌لینک و رپورتاژ در این حالت اجرا نمی‌شود.");
  }

  const enrichCap = discoveryEnrichPoolCap(maxResults, maxResults, exec, enrichTop);
  if (enrichCap > 0) {
    const depth =
      exec.enrichDepth === "full" ? "عمیق" : exec.enrichDepth === "normal" ? "معمولی" : "خلاصه";
    bullets.push(`تحقیق شرکت و راه‌های تماس با مدل AI (${depth}) برای ${faNum(enrichCap)} شرکت.`);
  }

  bullets.push("شاخص فرصت فروش خدمات تریبون و امتیاز نهایی با مدل AI محاسبه می‌شود.");

  if (finalists <= 0) {
    bullets.push("تحلیل تکمیلی سئو روی فینالیست‌ها در این حالت فعال نیست.");
    return bullets;
  }

  if (exec.multiPageOnPage && exec.multiPageMax > 1) {
    bullets.push(
      `تحلیل سئو On-page برای هر فینالیست: حداکثر ${faNum(exec.multiPageMax)} صفحه از سایتش.`,
    );
  } else {
    bullets.push(`تحلیل سئو On-page تک‌صفحه برای همان ${finalistPhrase}.`);
  }

  if (exec.technicalEnhance) bullets.push("بررسی سئوی فنی (HTML، ساختار و موارد تکنیکال).");
  if (exec.professionalSalesBrief) bullets.push("گزارش فروش حرفه‌ای برای آماده‌سازی تماس و مذاکره.");
  if (exec.openPageScore) bullets.push("امتیاز OpenPageScore برای فینالیست‌ها.");
  if (exec.brokenLinks) bullets.push("بررسی لینک‌های شکسته با درخواست مستقیم به سایت تأمین‌کننده.");
  if (exec.googleKeywordMax > 0) {
    bullets.push(`رصد دیده‌شدن در گوگل با حداکثر ${faNum(exec.googleKeywordMax)} کلمهٔ کلیدی برای هر فینالیست.`);
  } else if (exec.mode === "professional") {
    bullets.push("رصد پولی گوگل، ذکر برند و Off-page تطبیقی در این نسخهٔ اجرا خاموش است.");
  }
  if (exec.brandMentionCheck) bullets.push("جست‌وجوی اشاره به نام برند در وب.");

  return bullets;
}

/** توضیح کاربرپسند هر مرحلهٔ قطار — متناسب با snapshot همین اجرا */
export function discoveryStageUserHint(stage: DiscoveryStage, ctx?: JobProgressRunContext): string {
  const smart = ctx?.analysisMode === "smart" || ctx?.analysisModeLabel === "کشف هوشمند";
  if (smart) {
    switch (stage) {
      case "history":
        return "تأمین‌کنندگان داخلی و نزدیک‌ترین سوابق تهاتر برای همین نیاز.";
      case "search":
        return "جست‌وجوی گوگل و منابع فعال با عبارت‌های شما.";
      case "merge":
        return "ادغام نتایج تکراری و حذف دامنه‌های قبلاً دیده‌شده.";
      case "sites":
        return "خواندن صفحه و اعتبارسنجی تطابق محصول با نیاز.";
      case "enrich":
        return "تحقیق شرکت، شهر و راه‌های تماس واقعی (بدون حدس).";
      case "seo":
        return "بک‌لینک و رپورتاژ اولیه برای همهٔ فینالیست‌ها در بودجهٔ همین کشف.";
      case "score":
        return "امتیاز تطابق نیاز و مرتب‌سازی نهایی کارت‌ها.";
      case "save":
        return "تکمیل کسری در صورت نیاز و ذخیره در صف تأیید.";
      case "insights":
        return "تحلیل سئو فقط با درخواست روی کارت.";
      default:
        break;
    }
  }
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
        ? `بررسی بک‌لینک و رپورتاژ برای ${faNum(seoTop)} کاندید برتر — بخشی از Off-page همین اجرا.`
        : "در این حالت مرحلهٔ بک‌لینک جداگانه انجام نمی‌شود.";
    case "enrich": {
      const depth =
        ctx?.enrichDepth === "full" ? "عمیق" : ctx?.enrichDepth === "normal" ? "معمولی" : "خلاصه";
      return cap > 0
        ? `تحقیق شرکت، تماس و پروفایل با AI (${depth}) · ${faNum(cap)} شرکت در حالت ${mode}.`
        : `تحقیق شرکت با AI در حالت ${mode}.`;
    }
    case "score":
      return ctx?.professionalSalesBrief
        ? `امتیازدهی هوشمند، فرصت فروش و آماده‌سازی گزارش مذاکره برای ${faNum(cap)} فینالیست (${mode}).`
        : `امتیازدهی هوشمند و شاخص فرصت فروش تریبون برای ${faNum(cap)} فینالیست (${mode}).`;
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