import type { SeoDiscoveryScores } from "./seo-discovery-scores";

export interface SeoDiscoveryScoreWeights {
  seoHealth: { internal: number; technical: number; external: number; google: number };
  salesOpportunity: { advertising?: number; needFit: number; commercial: number; tribuneServiceGap: number; purchaseContext: number };
}

export const DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS: SeoDiscoveryScoreWeights = {
  seoHealth: { internal: 0.25, technical: 0.25, external: 0.25, google: 0.25 },
  salesOpportunity: { advertising: 0.25, needFit: 0.15, commercial: 0.20, tribuneServiceGap: 0.20, purchaseContext: 0.2 },
};

const clampW = (n: unknown, fallback: number) => {
  const x = typeof n === "number" && Number.isFinite(n) ? n : fallback;
  return x > 0 ? x : fallback;
};

export function parseSeoDiscoveryScoreWeights(raw: unknown): SeoDiscoveryScoreWeights {
  const d = DEFAULT_SEO_DISCOVERY_SCORE_WEIGHTS;
  if (typeof raw !== "string" || !raw.trim()) return d;
  try {
    const j = JSON.parse(raw) as Record<string, unknown>;
    const h = (j.seoHealth ?? {}) as Record<string, unknown>;
    const s = (j.salesOpportunity ?? {}) as Record<string, unknown>;
    return {
      seoHealth: {
        internal: clampW(h.internal, d.seoHealth.internal),
        technical: clampW(h.technical, d.seoHealth.technical),
        external: clampW(h.external, d.seoHealth.external),
        google: clampW(h.google, d.seoHealth.google),
      },
      salesOpportunity: {
        advertising: clampW(s.advertising, 0.25),
        needFit: clampW(s.needFit, d.salesOpportunity.needFit),
        commercial: clampW(s.commercial, d.salesOpportunity.commercial),
        tribuneServiceGap: clampW(s.tribuneServiceGap, d.salesOpportunity.tribuneServiceGap),
        purchaseContext: clampW(s.purchaseContext, d.salesOpportunity.purchaseContext),
      },
    };
  } catch {
    return d;
  }
}

export const SEO_DISCOVERY_WEIGHT_SETTING_KEY = "discovery.seoDiscoveryScoreWeights";

export interface SeoDiscoveryCriterionMeta {
  key: string;
  group: "seoHealth" | "salesOpportunity";
  label: string;
  what: string;
  why: string;
  source: string;
  impact: string;
  missingData: string;
}

export const SEO_DISCOVERY_CRITERION_META: SeoDiscoveryCriterionMeta[] = [
  {
    key: "internal",
    group: "seoHealth",
    label: "سئوی داخلی (On-page)",
    what: "کیفیت عنوان، توضیح متا و ساختار هدینگ در صفحهٔ اصلی.",
    why: "پایهٔ دیده‌شدن در گوگل و فهم موضوع سایت برای کاربر و موتور جست‌وجو.",
    source: "HTML خوانده‌شده از صفحهٔ اصلی در تحلیل تکمیلی سئو (فاز ۱).",
    impact: "هر چه نمرهٔ این بُعد بالاتر باشد، سهم بیشتری در میانگین وزنی «سلامت سئو» دارد (با وزن تنظیم‌شده).",
    missingData: "اگر HTML در دسترس نباشد، این بُعد در میانگین نمی‌آید؛ نه صفر — یعنی ضعیف بودن واقعی اشتباه گزارش نمی‌شود.",
  },
  {
    key: "technical",
    group: "seoHealth",
    label: "سئوی تکنیکال",
    what: "وضعیت HTTP، موبایل، canonical، robots، sitemap و اسکیما.",
    why: "خرابی تکنیکال می‌تواند کل تلاش محتوایی را بی‌اثر کند.",
    source: "همان تحلیل تکمیلی: پاسخ سرور و تگ‌های صفحهٔ اصلی.",
    impact: "وزن قابل تغییر در تنظیمات؛ فقط ابعاد دارای داده در میانگین سلامت سئو شمارش می‌شوند.",
    missingData: "فیلد ناموجود = خارج از محاسبه؛ امتیاز کل موقت یا نامشخص می‌ماند نه «صفر سئو».",
  },
  {
    key: "external",
    group: "seoHealth",
    label: "سیگنال خارجی (بک‌لینک و رپورتاژ)",
    what: "تنوع دامنهٔ لینک‌دهنده و نشانهٔ رپورتاژ در بررسی محدود انجام‌شده.",
    why: "فعالیت خارجی نشان‌دهندهٔ سرمایه‌گذاری روی برند است؛ تعداد زیاد لزوماً کیفیت بالا نیست.",
    source: "جست‌وجوی وب بک‌لینک/رپورتاژ + تحلیل تکمیلی؛ صفر مستند ≠ نبود بک‌لینک در کل وب.",
    impact: "با لینک‌دهندگان و رپورتاژ به‌صورت وزن داخلی ترکیب می‌شود سپس در سلامت سئو سهم می‌گیرد.",
    missingData: "بدون بررسی، در میانگین نمی‌آید؛ با صفر مستند یادداشت «فقط در نمونهٔ بررسی‌شده» ثبت می‌شود.",
  },
  {
    key: "google",
    group: "seoHealth",
    label: "نمایش در گوگل (نمونهٔ کلیدواژه)",
    what: "رتبهٔ مشاهده‌شده برای چند کلیدواژهٔ ثبت‌شده در همان تحلیل.",
    why: "سیگنال تقاضای واقعی؛ دیدن چند کلمه در SERP کل عملکرد گوگل نیست.",
    source: "نتایج مشاهده‌شده در تحلیل تکمیلی (نه رتبه‌سازی ساختگی).",
    impact: "هر کلمهٔ مستند به نمرهٔ این بُعد می‌رسد؛ میانگین در سلامت سئو با وزن تنظیم‌شده.",
    missingData: "بدون کلیدواژهٔ مستند این بُعد حذف می‌شود از میانگین.",
  },
  {
    key: "advertising",
    group: "salesOpportunity",
    label: "سابقهٔ تبلیغات و رپورتاژ (V3)",
    what: "دامنه‌های رپورتاژ و لینک‌های دارای نشان تبلیغاتی.",
    why: "سابقهٔ انتشار، نشانهٔ آشنایی با خدمات رسانه‌ای است.",
    source: "شواهد کشف یا تحلیل خارجی",
    impact: "تنوع رسانه‌ها امتیاز را افزایش می‌دهد.",
    missingData: "نبود نمونه به معنی نبود سابقه نیست.",
  },
  {
    key: "needFit",
    group: "salesOpportunity",
    label: "تناسب تأمین برای تهاتر",
    what: "شباهت متنی تأمین‌کننده با عنوان و محصول نیاز جاری.",
    why: "فرصت فروش بدون ارتباط با نیاز، اولویت تماس پایین‌تری دارد.",
    source: "امتیاز تطابق متنی همان کشف (پروفایل امتیازدهی نیاز).",
    impact: "مستقیم در میانگین وزنی «فرصت فروش»؛ وزن از تنظیمات فاز ۲.",
    missingData: "اگر تطابق محاسبه نشود، در میانگین فرصت فروش نمی‌آید.",
  },
  {
    key: "commercial",
    group: "salesOpportunity",
    label: "سیگنال تجاری",
    what: "فروشگاه آنلاین، CMS فروش، سابقهٔ توافق یا همکاری.",
    why: "نشان می‌دهد طرف ظرفیت خرید خدمات یا تهاتر دارد.",
    source: "تکنولوژی سایت از تحلیل سئو، توافق‌های CRM، فلگ شریک.",
    impact: "وزن قابل تغییر؛ null یعنی سیگنال کافی نیست نه «ضعیف تجاری».",
    missingData: "null در میانگین نمی‌آید؛ فقط ابعاد دارای مقدار وزن می‌گیرند.",
  },
  {
    key: "tribuneServiceGap",
    group: "salesOpportunity",
    label: "نیاز احتمالی به خدمات",
    what: "فرصت توسعهٔ محتوا و دیده‌شدن سایت تجاری در V3.",
    why: "سابقهٔ تبلیغات به تنهایی نشانهٔ اشباع نیست.",
    source: "متن سایت، دامنه‌های ارجاع‌دهنده و گزارش اختیاری",
    impact: "شواهد نیاز به بهبود، اولویت را افزایش می‌دهد.",
    missingData: "دادهٔ نامشخص از میانگین حذف می‌شود.",
  },
  {
    key: "purchaseContext",
    group: "salesOpportunity",
    label: "سابقهٔ خرید از تریبون",
    what: "خرید تأییدشدهٔ محصول/خدمت تریبون (نه توافق تهاتر داخلی).",
    why: "مشتری تازه vs تکراری نیاز فروش متفاوت دارد.",
    source: "API خرید CRM تریبون؛ وضعیت unknown یعنی هنوز وصل/تأیید نشده.",
    impact: "none تأییدشده معمولاً فرصت بالاتر از مشتری پرتکرار؛ unknown در میانگین نمی‌آید.",
    missingData: "unknown ≠ خرید صفر؛ none یعنی بدون خرید ثبت‌شده تأییدشده.",
  },
];

export const metaForSeoDiscoveryKey = (key: string) => SEO_DISCOVERY_CRITERION_META.find((m) => m.key === key);

export interface SeoDiscoveryExplainRow {
  key: string;
  label: string;
  group: "seoHealth" | "salesOpportunity" | "adjustment";
  criterionScore: number | null;
  sharePercent: number;
  contribution: number;
  inFormula: boolean;
  statusLabel: string;
  note: string;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

function rowsForGroup(
  scores: SeoDiscoveryScores,
  group: "seoHealth" | "salesOpportunity",
  parts: Record<string, number | null>,
  weightsUsed: Record<string, number>,
): SeoDiscoveryExplainRow[] {
  const keys = Object.keys(parts);
  return keys.map((key) => {
    const meta = metaForSeoDiscoveryKey(key);
    const value = parts[key];
    const share = weightsUsed[key] ?? 0;
    const inFormula = value != null && share > 0;
    const contribution = inFormula ? (value! * share) : 0;
    let statusLabel = "در محاسبه نیامد";
    let note = meta?.missingData ?? "";
    if (value != null) {
      statusLabel = "محاسبه‌شده";
      note = meta?.impact ?? "";
    } else if (group === "salesOpportunity" && key === "purchaseContext" && scores.tribunePurchases.status === "unknown") {
      note = "سوابق خرید نامشخص است؛ با خرید صفر اشتباه گرفته نمی‌شود.";
    }
    return {
      key,
      label: meta?.label ?? key,
      group,
      criterionScore: value,
      sharePercent: round1(share * 100),
      contribution: round1(contribution),
      inFormula,
      statusLabel,
      note,
    };
  });
}

/** توضیح قابل‌نمایش فقط از snapshot ذخیره‌شده — بدون AI و بدون وزن زندهٔ تنظیمات. */
export function buildSeoDiscoveryScoreExplanation(scores: SeoDiscoveryScores): {
  seoHealthRows: SeoDiscoveryExplainRow[];
  salesRows: SeoDiscoveryExplainRow[];
  adjustments: SeoDiscoveryExplainRow[];
  seoHealthScore: number | null;
  salesScore: number | null;
} {
  const b = scores.breakdown;
  const w = scores.weightsSnapshot;
  const healthWeights = b.seoHealth.weightsUsed ?? {};
  const salesWeights = b.salesOpportunity.weightsUsed ?? {};
  const seoHealthRows = rowsForGroup(
    scores,
    "seoHealth",
    { internal: b.seoHealth.internal, technical: b.seoHealth.technical, external: b.seoHealth.external, google: b.seoHealth.google },
    healthWeights,
  );
  const salesRows = rowsForGroup(
    scores,
    "salesOpportunity",
    {
      needFit: b.salesOpportunity.needFit,
      commercial: b.salesOpportunity.commercial,
      tribuneServiceGap: b.salesOpportunity.tribuneServiceGap,
      purchaseContext: b.salesOpportunity.purchaseContext,
    },
    salesWeights,
  );
  const adjustments: SeoDiscoveryExplainRow[] = [];
  if (!scores.scoreFamilies && b.salesOpportunity.fallbackUsed) {
    adjustments.push({
      key: "sales_fallback",
      label: "تعدیل پوشش داده (فرصت فروش)",
      group: "adjustment",
      criterionScore: b.salesOpportunity.needFit,
      sharePercent: 0,
      contribution: 0,
      inFormula: true,
      statusLabel: "موقت",
      note: b.salesOpportunity.fallbackNote ?? "فقط تطابق نیاز موجود بود؛ امتیاز فرصت فروش با ضریب ۰٫۶ از تطابق محاسبه شد.",
    });
  }
  if (scores.analysisCoverage < 0.5) {
    adjustments.push({
      key: "coverage_gate",
      label: "آستانهٔ پوشش تحلیل سئو",
      group: "adjustment",
      criterionScore: Math.round(scores.analysisCoverage * 100),
      sharePercent: 0,
      contribution: 0,
      inFormula: true,
      statusLabel: "تعدیل",
      note: "پوشش کمتر از ۵۰٪ ابعاد سئو → سلامت سئو موقت یا نامشخص (نه نمرهٔ پایین ساختگی).",
    });
  }
  for (const n of b.coverageNotes) {
    adjustments.push({
      key: `note_${adjustments.length}`,
      label: "یادداشت پوشش",
      group: "adjustment",
      criterionScore: null,
      sharePercent: 0,
      contribution: 0,
      inFormula: false,
      statusLabel: "اطلاع",
      note: n,
    });
  }
  void w;
  const family = scores.scoreFamilies?.salesOpportunity;
  if (family) {
    const total = family.criteriaBreakdown.reduce((sum, r) =>
      sum + (r.state === "measured" && r.value != null ? r.weight : 0), 0);
    salesRows.length = 0;
    for (const row of family.criteriaBreakdown) {
      const inFormula = total > 0 && row.state === "measured" && row.value != null;
      const share = inFormula ? row.weight / total : 0;
      salesRows.push({
        key: row.key, label: row.label, group: "salesOpportunity", criterionScore: inFormula ? row.value : null,
        sharePercent: round1(100 * share), contribution: round1((row.value ?? 0) * share),
        inFormula, statusLabel: inFormula ? "اندازه‌گیری شده" : "خارج از محاسبه", note: row.note ?? "",
      });
    }
  }
  return {
    seoHealthRows,
    salesRows,
    adjustments,
    seoHealthScore: scores.seoHealthScore,
    salesScore: scores.salesOpportunityScore,
  };
}

export function seoDiscoveryWeightShares(weights: SeoDiscoveryScoreWeights): {
  seoHealth: Record<string, number>;
  salesOpportunity: Record<string, number>;
} {
  const norm = (o: Record<string, number>) => {
    const sum = Object.values(o).reduce((a, b) => a + b, 0);
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, sum ? v / sum : 0]));
  };
  return {
    seoHealth: norm(weights.seoHealth),
    salesOpportunity: norm(weights.salesOpportunity),
  };
}