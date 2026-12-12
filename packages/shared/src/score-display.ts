import {
  CRITERION_KIND_HINTS,
  CRITERION_KIND_LABELS,
  type BreakdownItem,
  type CriterionKind,
  type SupplierDataSourceId,
} from "./scoring";

/** آستانهٔ پوشش وزنی برای هشدار «ارزیابی با داده محدود» روی کارت */
export const LOW_WEIGHT_COVERAGE = 0.5;

export type CriterionOutcomeCategory =
  | "computed"
  | "no_history"
  | "not_applicable"
  | "insufficient"
  | "unchecked"
  | "timeout"
  | "service_error"
  | "neutral"
  | "disabled"
  | "negative";

export const OUTCOME_CATEGORY_LABELS: Record<CriterionOutcomeCategory, string> = {
  computed: "محاسبه‌شده",
  no_history: "فاقد سابقه",
  not_applicable: "غیرقابل اعمال",
  insufficient: "اطلاعات ناکافی",
  unchecked: "بررسی‌نشده",
  timeout: "پایان مهلت بررسی",
  service_error: "خطای سرویس",
  neutral: "امتیاز خنثی",
  disabled: "غیرفعال در پروفایل",
  negative: "بررسی‌شده با نتیجه منفی",
};

const stripCalcSuffix = (note: string) =>
  note.replace(/\s*\((در محاسبه نیامد|امتیاز خنثی|شرط بررسی نشد)\)\s*$/u, "").trim();

/** منبع دادهٔ هر نوع معیار (برای نمایش؛ بدون تغییر موتور) */
export const CRITERION_DATA_SOURCE_LABELS: Partial<Record<CriterionKind, string>> = {
  product_match: "محصولات و دستهٔ نیاز، کاتالوگ CRM، نام و شواهد جست‌وجو، متن سایت",
  answer_rate: "گزارش تماس‌ها در CRM",
  cooperation: "نتیجهٔ تماس‌ها و توافق‌های ثبت‌شده",
  deal_history: "توافق‌ها و وضعیت پارتنر",
  multi_source: "منابعی که در همان کشف جست‌وجو شد",
  source_rank: "رتبه در نتایج گوگل",
  source_trust: "منبع یافتن فروشگاه",
  site_signal: "متن صفحهٔ اصلی سایت",
  keyword: "نام، شواهد جست‌وجو یا متن سایت",
  ai: "پرسش از مدل زبانی (امتیازدهی هوشمند)",
  crm_history: "سامانهٔ CRM تریبون",
  seo_activity: "جست‌وجوی وب، خواندن صفحات لینک‌دهنده، Open PageRank",
  recency: "تاریخ آخرین تماس",
  contact_ready: "شمارهٔ تماس ثبت‌شده",
  city: "شهر ثبت‌شده در برابر فهرست شهرهای پروفایل",
  partner: "پرچم پارتنر",
  active_list: "لیست تهاتر فعال",
};

const DATA_SOURCE_BY_KIND: Partial<Record<CriterionKind, SupplierDataSourceId[]>> = {
  product_match: ["web_snippet", "site_fetched", "crm_internal"],
  ai: ["ai_scoring"],
  seo_activity: ["seo_check"],
  site_signal: ["site_fetched"],
  keyword: ["web_snippet", "site_fetched"],
  crm_history: ["crm_internal"],
  answer_rate: ["crm_internal"],
  cooperation: ["crm_internal"],
  deal_history: ["crm_internal"],
};

export function classifyCriterionOutcome(
  b: BreakdownItem,
  extra?: { seoNote?: string | null },
): { category: CriterionOutcomeCategory; statusLabel: string } {
  const noteRaw = typeof b.note === "string" ? b.note : "";
  const note = stripCalcSuffix(noteRaw);
  const raw = `${note} ${extra?.seoNote ?? ""}`;

  if (!b.skipped) {
    if (noteRaw.includes("(امتیاز خنثی)")) return { category: "neutral", statusLabel: OUTCOME_CATEGORY_LABELS.neutral };
    if (b.value === 0 && b.mode === "bonus") return { category: "negative", statusLabel: OUTCOME_CATEGORY_LABELS.negative };
    return { category: "computed", statusLabel: OUTCOME_CATEGORY_LABELS.computed };
  }

  if (/تأمین‌کنندهٔ جدید|هنوز تماسی نگرفته|هنوز پاسخ روشن/i.test(note)) {
    return { category: "no_history", statusLabel: OUTCOME_CATEGORY_LABELS.no_history };
  }
  if (/فقط برای نتایج کشف|فقط یک منبع جست‌وجو|در نتایج گوگل نبود/i.test(note)) {
    return { category: "not_applicable", statusLabel: OUTCOME_CATEGORY_LABELS.not_applicable };
  }
  if (/بودجهٔ زمانی مرحله تمام شد|مهلت.*تمام/i.test(raw)) {
    return { category: "timeout", statusLabel: OUTCOME_CATEGORY_LABELS.timeout };
  }
  if (/جست‌وجوی وب موقتاً|ناموفق|خطا|سرویس|دسترس نیست/i.test(raw)) {
    return { category: "service_error", statusLabel: OUTCOME_CATEGORY_LABELS.service_error };
  }
  if (/متن سایت خوانده نشد|شهر نامعلوم|منبعی نیست|متنی برای بررسی نبود|نشانه تعریف نشده|کلمه‌ای تعریف نشده|شهری تعریف نشده|داده‌ای نیست/i.test(note)) {
    return { category: "insufficient", statusLabel: OUTCOME_CATEGORY_LABELS.insufficient };
  }
  if (/اتصال به CRM تریبون برقرار نیست/i.test(note)) {
    return { category: "service_error", statusLabel: "نیاز به اتصال CRM تریبون" };
  }
  if (/بررسی نشد|پاسخ هوشمند نیامده|در CRM سابقه‌ای نبود/i.test(note)) {
    return { category: "unchecked", statusLabel: OUTCOME_CATEGORY_LABELS.unchecked };
  }
  return { category: "unchecked", statusLabel: OUTCOME_CATEGORY_LABELS.unchecked };
}

export interface ScoreCoverageInfo {
  /** معیارهای bonus فعال در همان محاسبه (از روی breakdown) */
  activeBonusCount: number;
  /** معیارهای bonus که در میانگین وزنی آمده‌اند */
  computedBonusCount: number;
  /** ۰ تا ۱ — سهم وزنی معیارهای دارای داده */
  weightCoverage: number;
  /** برای نمایش روی کارت */
  lowData: boolean;
}

/** آمار پوشش فقط از breakdown ذخیره‌شده؛ وزن پروفایل فعلی استفاده نمی‌شود. */
export function scoreCoverageFromBreakdown(items: BreakdownItem[]): ScoreCoverageInfo {
  const bonus = items.filter((b) => b.mode === "bonus" && b.weight > 0);
  const activeW = bonus.reduce((s, b) => s + b.weight, 0);
  const used = bonus.filter((b) => !b.skipped);
  const usedW = used.reduce((s, b) => s + b.weight, 0);
  const weightCoverage = activeW > 0 ? usedW / activeW : 1;
  return {
    activeBonusCount: bonus.length,
    computedBonusCount: used.length,
    weightCoverage,
    lowData: weightCoverage < LOW_WEIGHT_COVERAGE,
  };
}

export interface ScoreCalculationSummary {
  baseWeightedAverage: number | null;
  /** جمع فیلد points معیارهای bonus (همان‌چه در breakdown ذخیره شده) */
  sumBasePoints: number | null;
  /** ضریب تعدیل فرمول (۰٫۵ تا ۱) — نه «اطمینان هوش مصنوعی» */
  adjustmentFactor: number | null;
  penaltyTotal: number;
  /** round(base×ضریب − جریمه) پیش از محدودیت ۰–۱۰۰ */
  unroundedComposite: number | null;
  roundedFinal: number;
  reconstructionOk: boolean;
  reconstructionNote?: string;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** جمع سهم‌های میانگین اولیه از breakdown ذخیره‌شده */
export function sumBreakdownBasePoints(items: BreakdownItem[]): number | null {
  const bonus = items.filter((b) => b.mode === "bonus" && !b.skipped && b.weight > 0);
  if (!bonus.length) return null;
  if (!bonus.every((b) => Number.isFinite(b.points))) return null;
  return round1(bonus.reduce((s, b) => s + b.points, 0));
}

/** سهم یک معیار در امتیاز نهایی وقتی ضریب تعدیل مشخص است */
export function contributionToFinalScore(basePoint: number, adjustmentFactor: number, penaltyShare = 0): number {
  return round1(basePoint * adjustmentFactor - penaltyShare);
}

/**
 * بازسازی خلاصهٔ محاسبه از breakdown تاریخی و امتیاز ذخیره‌شده.
 * به‌خاطر گرد کردن ممکن است اختلاف ۱ واحدی باشد.
 */
export function summarizeScoreCalculation(items: BreakdownItem[], finalScore: number): ScoreCalculationSummary {
  const bonus = items.filter((b) => b.mode === "bonus" && !b.skipped && b.weight > 0);
  const totalW = bonus.reduce((s, b) => s + b.weight, 0);
  const penaltyTotal = Math.round(
    items.filter((b) => b.mode === "penalty").reduce((s, b) => s + Math.abs(b.points), 0) * 10,
  ) / 10;

  if (!bonus.length || !totalW) {
    return {
      baseWeightedAverage: null,
      sumBasePoints: null,
      adjustmentFactor: null,
      penaltyTotal,
      unroundedComposite: null,
      roundedFinal: finalScore,
      reconstructionOk: false,
      reconstructionNote: "برای این امتیاز ریز معیار کافی نیست؛ خلاصهٔ عددی محاسبه نشد.",
    };
  }

  let weighted = 0;
  for (const b of bonus) {
    if (b.value != null) weighted += b.weight * b.value;
  }
  const baseFromWeights = round1((weighted / totalW) * 100);
  const sumBasePoints = sumBreakdownBasePoints(items);
  const baseWeightedAverage = sumBasePoints ?? baseFromWeights;

  let adjustmentFactor: number | null = null;
  if (baseWeightedAverage > 0) {
    const implied = (finalScore + penaltyTotal) / baseWeightedAverage;
    const adj = Math.round(implied * 100) / 100;
    if (adj >= 0.49 && adj <= 1.01) adjustmentFactor = adj;
  }

  const unroundedComposite =
    adjustmentFactor != null ? round1(baseWeightedAverage * adjustmentFactor - penaltyTotal) : null;

  const reconstructionOk =
    adjustmentFactor != null &&
    unroundedComposite != null &&
    Math.abs(finalScore - Math.round(unroundedComposite)) <= 1 &&
    (sumBasePoints == null || Math.abs(sumBasePoints - baseFromWeights) <= 0.2);

  return {
    baseWeightedAverage,
    sumBasePoints,
    adjustmentFactor: reconstructionOk ? adjustmentFactor : null,
    penaltyTotal,
    unroundedComposite: reconstructionOk ? unroundedComposite : null,
    roundedFinal: finalScore,
    reconstructionOk,
    ...(!reconstructionOk
      ? {
          reconstructionNote:
            "خلاصهٔ عددی کامل از ریز ذخیره‌شده بازسازی نشد؛ فقط معیارها و وضعیت هر کدام نمایش داده می‌شود.",
        }
      : {}),
  };
}

export function criterionDefinition(kind: CriterionKind, label: string): string {
  return CRITERION_KIND_HINTS[kind] ?? `${CRITERION_KIND_LABELS[kind] ?? label}`;
}

export function criterionDataSourceText(kind: CriterionKind): string {
  return CRITERION_DATA_SOURCE_LABELS[kind] ?? "دادهٔ ثبت‌شده در همان ارزیابی";
}

export function relatedDataSourceIds(kind: CriterionKind): SupplierDataSourceId[] {
  return DATA_SOURCE_BY_KIND[kind] ?? [];
}

/** تأثیر وزن در پروفایل (سهم از کل وزن‌های bonus همان breakdown) */
export function profileWeightSharePercent(weight: number, items: BreakdownItem[]): number {
  const act = items.filter((c) => c.mode === "bonus" && c.weight > 0);
  const total = act.reduce((s, c) => s + c.weight, 0);
  return total ? Math.round((weight / total) * 1000) / 10 : 0;
}

/** سهم مؤثر در میانگین (فقط بین معیارهای واردشده) */
export function effectiveWeightSharePercent(weight: number, items: BreakdownItem[]): number {
  const used = items.filter((c) => c.mode === "bonus" && !c.skipped && c.weight > 0);
  const total = used.reduce((s, c) => s + c.weight, 0);
  return total ? Math.round((weight / total) * 1000) / 10 : 0;
}

export function criterionScorePercent(b: BreakdownItem): number | null {
  if (b.skipped || b.mode !== "bonus") return null;
  if (b.value != null) return Math.round(b.value * 100);
  return null;
}

/** متن راهنمای ویرایشگر پروفایل */
export const CRITERION_EDITOR_META: Partial<
  Record<
    CriterionKind,
    { noData: string; cost: string; weightHint: string; overlapNote?: string }
  >
> = {
  product_match: {
    noData: "اگر نه برچسب محصول دارد نه شباهت متنی، از میانگین حذف می‌شود (NA) — امتیاز صفر حساب نمی‌شود.",
    cost: "معمولاً بدون هزینه؛ خواندن سایت فقط اگر در پروفایل روشن باشد.",
    weightHint: "سهم در پروفایل = وزن ÷ جمع وزن‌های فعال؛ در امتیاز نهایی فقط معیارهای دارای داده در مخرج می‌آیند.",
    overlapNote:
      "«تطابق محصول» قواعد متنی و کاتالوگ است؛ «ارتباط هوشمند» همان نیاز را با مدل می‌سنجد. هر دو می‌توانند بالا باشند؛ دروازهٔ حذف به تأیید مدل (≥۰٫۵) واگذار می‌شود.",
  },
  ai: {
    noData: "بدون پاسخ مدل از میانگین حذف می‌شود (NA)، نه صفر.",
    cost: "هر دستهٔ کاندید پرسش از مدل زبانی — مصرف اعتبار OpenRouter.",
    weightHint: "وزن در پروفایل با بقیه جمع می‌شود؛ سهم مؤثر فقط وقتی پاسخ مدل موجود باشد.",
    overlapNote: "معنایی‌تر از تطابق کلیدواژه‌ای؛ برای فروشگاه‌های تازهٔ وب مکمل تطابق محصول است.",
  },
  seo_activity: {
    noData: "اگر بررسی نشود (NA) در میانگین نمی‌آید؛ اگر بررسی شود و لینکی نباشد امتیاز ۰ می‌گیرد.",
    cost: "جست‌وجوی وب و خواندن صفحه — اعتبار Serper/Reach.",
    weightHint: "فقط وقتی facts پر شود در امتیاز اثر دارد.",
  },
  answer_rate: {
    noData: "تأمین‌کنندهٔ بدون تماس از محاسبه حذف می‌شود.",
    cost: "بدون هزینهٔ اضافه.",
    weightHint: "فقط برای تأمین‌کنندگان داخلی معنادار است.",
  },
  crm_history: {
    noData: "اگر مشتری نباشد یا بررسی نشود حذف می‌شود — امتیاز بقیه رقیق نمی‌شود.",
    cost: "بررسی فقط برای ۱۵ کاندید برتر در کشف.",
    weightHint: "وزن پروفایل ثابت؛ ورود به میانگین فقط با سابقهٔ مثبت CRM.",
  },
};

export const UNKNOWN_AS_EDITOR_HINT =
  "فقط وقتی معیار در محاسبه می‌آید ولی مقدار دقیق null است (نه NA). برای هوشمند، CRM و سئو معمولاً به‌جای خنثی‌سازی کامل حذف (NA) می‌شوند.";

export const SEO_CHECK_TOP_HINT =
  "با مقدار بیش از صفر مرحلهٔ بک‌لینک/رپورتاژ روشن می‌شود. در اجرای فعلی تا حدود ۴۰ کاندید برتر همان کشف بررسی می‌شوند (نه لزوماً فقط همین عدد)؛ کل مرحله سقف زمانی ۹۰ ثانیه دارد.";