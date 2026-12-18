import { externalScoreCoverage, scoreExternalCompositeFromSeoFacts } from "./seo-discovery-scores";
import { normalizeFa, normalizeDomain, type CallOutcome } from "./normalize";
import type { SeoAdvertorialKind, SeoPublicationDateSource } from "./seo-link-evidence";
import { parseDiscoveryRunMeta } from "./discovery-scoring-goals";
import { passesProductRelevanceGate } from "./product-relevance-gate";

/* ---------- موتور امتیازدهی کاندیدها (پروفایل‌های قابل‌تنظیم) ----------
 * یک پروفایل = فهرست معیارها + فیلترها + منابع. همین موتور هم برای تأمین‌کننده‌های داخلی،
 * هم برای کاندیدهای کشف از وب و هم برای کاندیدهای ایجنت استفاده می‌شود؛ پس نتیجه همیشه قابل‌توضیح است:
 * هر امتیاز با «ریز محاسبه» (breakdown) می‌آید. */

export const CRITERION_KINDS = [
  "product_match", "answer_rate", "cooperation", "deal_history", "active_list", "partner", "recency", "contact_ready", "city",
  "multi_source", "source_rank", "source_trust", "site_signal", "keyword", "ai", "crm_history", "seo_activity",
] as const;
export type CriterionKind = (typeof CRITERION_KINDS)[number];
/** معیارهای کنارگذاشته: در پروفایل‌های قدیمی هنگام خواندن حذف می‌شوند و در ویرایشگر پیشنهاد نمی‌شوند. */
export const RETIRED_KINDS: readonly CriterionKind[] = ["active_list"];

/** bonus = بر اساس میزان تحقق امتیاز می‌دهد؛ required = اگر محقق نشود کاندید حذف می‌شود؛ penalty = اگر محقق شود امتیاز کم می‌کند. */
export const CRITERION_MODES = ["bonus", "required", "penalty"] as const;
export type CriterionMode = (typeof CRITERION_MODES)[number];

export const SITE_SIGNALS = ["enamad", "phone_on_site", "instagram", "about_page", "wholesale", "warranty", "shipping_nationwide", "online_pay"] as const;
export type SiteSignal = (typeof SITE_SIGNALS)[number];

export const KEYWORD_SCOPES = ["name", "domain", "evidence", "site"] as const;
export type KeywordScope = (typeof KEYWORD_SCOPES)[number];

export interface CriterionParams {
  /** keyword */
  keywords?: string[];
  scopes?: KeywordScope[];
  match?: "any" | "all" | "count";
  /** keyword(count) / multi_source: تعداد هدف برای امتیاز کامل */
  target?: number;
  /** site_signal */
  signal?: SiteSignal;
  /** city */
  cities?: string[];
  /** recency: اگر در این چند روز تماس گرفته شده باشد، ارزش صفر است */
  days?: number;
  /** source_rank: تا چه رتبه‌ای ارزش دارد */
  span?: number;
  /** answer_rate/cooperation: بعد از چند روز اثر یک تماس نصف می‌شود */
  halfLifeDays?: number;
  /** source_trust: وزن هر منبع (۰ تا ۱) */
  trust?: Record<string, number>;
  /** ai: پرسشی که مدل یا ایجنت باید پاسخ دهد (۰ تا ۱) */
  prompt?: string;
}

export interface Criterion {
  id: string;
  kind: CriterionKind;
  label: string;
  enabled: boolean;
  mode: CriterionMode;
  /** ۰ تا ۱۰۰؛ وزن نسبی (جمع وزن‌ها لازم نیست ۱۰۰ باشد) */
  weight: number;
  /** وقتی دادهٔ معیار موجود نیست چه کسری از وزن حساب شود (۰ تا ۱) */
  unknownAs: number;
  params: CriterionParams;
}

export interface SourceConfig {
  torob: boolean; emalls: boolean; google: boolean; web: boolean; custom: boolean;
  /** جست‌وجوی هوش مصنوعی: هر مدل در `aiModels` جدا و با وب‌سرچ جست‌وجو می‌کند */
  ai: boolean; aiModels: string[];
  /** تعداد محصول ترب/ایمالز و فروشگاه از هر محصول؛ خالی = تنظیم عمومی */
  products?: number; shopsPerProduct?: number;
  /** تعداد نتایج وب‌سرچ که به مدل داده می‌شود (به‌ازای هر عبارت)؛ خالی = ۸ */
  webResults?: number;
}

export const WEB_RESULTS_DEFAULT = 8;
export const WEB_RESULTS_MIN = 5;
export const WEB_RESULTS_MAX = 30;

export interface ScoringConfig {
  criteria: Criterion[];
  /** کاندیدهای زیر این امتیاز در صف نمایش داده نمی‌شوند */
  minScore: number;
  maxResults: number;
  excludeDomains: string[];
  /** اگر نام یا دامنه شامل هر یک باشد حذف می‌شود */
  excludeKeywords: string[];
  sources: SourceConfig;
  /** عبارت‌های جست‌وجوی اضافه؛ {product} با نام محصول/نیاز جایگزین می‌شود */
  extraQueries: string[];
  /** برای معیارهای «متن سایت» صفحهٔ اصلی هر کاندید خوانده شود */
  fetchSites: boolean;
  /**
   * تطابق محصول شرط لازم است: تأمین‌کنندهٔ ثبت‌شده‌ای که محصولاتش هیچ تطابقی با محصول، دسته یا متن نیاز ندارد
   * هر قدر هم پاسخ‌دهی و سابقه داشته باشد کنار گذاشته می‌شود، مگر مدل هوشمند به ارتباطش با نیاز نمرهٔ ۰٫۵ یا بیشتر داده باشد.
   * فروشگاه تازه‌ای که فقط از وب آمده (برچسب محصول ندارد) را این دروازه رد نمی‌کند؛ ربطش را منبع و مدل هوشمند می‌سنجند.
   * پیش‌فرض روشن (حتی برای پروفایل‌های قدیمی که این کلید را ندارند).
   */
  requireProductMatch?: boolean;
  /** متای هدف کشف و وزن‌های فاز ۲ همان اجرا — در snapshot ذخیرهٔ job */
  discoveryRun?: import("./discovery-scoring-goals").DiscoveryRunMeta;
}

export interface ScoringProfile {
  id: number; name: string; description: string; isDefault: boolean; archived: boolean; version: number;
  config: ScoringConfig; updatedAt: string; updatedBy: string | null;
}

/** منبع واقعی دادهٔ نمایش‌داده‌شده برای کاندید (مستند در برابر استنباط). */
export type SupplierDataSourceId = "web_snippet" | "site_fetched" | "company_profile" | "crm_internal" | "ai_scoring" | "seo_check";

export interface SupplierDataSource {
  id: SupplierDataSourceId;
  /** برچسب فارسی کوتاه برای UI */
  label: string;
  present: boolean;
}

/** نتیجهٔ اعتبارسنجی نرم تأمین‌کننده نسبت به نیاز (بدون تغییر وزن امتیاز). */
export interface SupplierEvidenceReview {
  status: "strong" | "partial" | "needs_review";
  /** فقط بر اساس دادهٔ مستقیم (شاهد، متن سایت، CRM) */
  documentedNotes: string[];
  /** استنباط نرم از دادهٔ ناقص؛ صریحاً از مستند جدا شده */
  inferredNotes: string[];
  /** فقط بازارچه — نه به‌خاطر در دسترس نبودن موقت سایت */
  hardReject?: boolean;
}

/** اطلاعاتی که برای امتیاز یک کاندید در دست است؛ هر چه نباشد «نامعلوم» حساب می‌شود. */
export interface CandidateFacts {
  name: string; domain: string | null; city?: string | null;
  sources?: string[];
  /** چند منبع در همان کشف جست‌وجو شد (برای «یافت‌شدن در چند منبع») */
  searchedSources?: number | null;
  /** رتبهٔ نتیجه در منبع (از صفر) */
  rank?: number | null;
  evidence?: string[];
  /** با کدام منبع و عبارتِ جست‌وجو پیدا شد؛ فقط برای نمایش در کشو، در امتیاز اثری ندارد */
  foundBy?: { source: string; query: string }[];
  /** کلیدواژهٔ محصولات و توضیح فعالیت شرکت (پروفایل)؛ فقط در شباهت متنی به‌کار می‌رود */
  contextText?: string | null;
  /** متن صفحهٔ اصلی سایت (خلاصه) */
  siteText?: string | null;
  /** تطابق متن عنوان نیاز با نام/شاهد (۰ تا ۱) برای کاندیدهای وب */
  textMatch?: number | null;
  /** همهٔ واژه‌های تخصصی حداقل یک عبارت نیاز در نام محصول ثبت‌شدهٔ تأمین‌کننده */
  productNameMatch?: boolean;
  /** شباهت متنی فقط روی نام محصولات ثبت‌شده (۰ تا ۱) */
  evidenceTextMatch?: number | null;
  /* داده‌های داخلی؛ فقط برای تأمین‌کننده‌های موجود در سیستم */
  exactProduct?: boolean | null; sameCategory?: boolean | null;
  /** دستهٔ سطح‌اولِ مشترک (زیردسته‌های خواهر) */
  sameGroup?: boolean | null;
  calls?: number | null; answered?: number | null; deals?: number | null;
  /** تماس‌های اخیر: سن به روز (null = تاریخ نامعلوم) و نتیجه؛ برای وزن‌دهی بر اساس تازگی */
  callHistory?: { d: number | null; o: CallOutcome }[] | null;
  /** سن توافق‌های ثبت‌شده با این تأمین‌کننده به روز (null = تاریخ نامعلوم)؛ هر توافق یک نشانهٔ همکاری مثبت قوی است */
  dealAges?: (number | null)[] | null;
  partner?: boolean | null; inActiveList?: boolean | null;
  daysSinceLastCall?: number | null; hasPhone?: boolean | null;
  /** در CRM تریبون مشتری/سابقه‌دار است؟ undefined = بررسی نشد یا CRM در دسترس نیست */
  crmCustomer?: boolean | null;
  /** آیا اتصال CRM در زمان امتیازدهی فعال بود؟ */
  crmIntegrationActive?: boolean | null;
  /** مقدار معیارهای هوشمند (مدل زبانی یا ایجنت کاربر) */
  external?: Record<string, { value: number; note?: string }>;
  /** فعالیت سئو: لینک‌ها و رپورتاژهای پیداشده از وب. undefined = بررسی نشد */
  seo?: SeoFacts | null;
  /** چرا بررسی رپورتاژ انجام نشد (برای یادداشت امتیاز) */
  seoNote?: string | null;
  seoActivityStatus?: import("./seo-check-status").SeoActivityStatus | null;
  /** تحلیل تکمیلی سئو (فاز ۱؛ فقط نمایش، بدون تأثیر در امتیاز) */
  seoAnalysis?: import("./seo-analysis").SeoAnalysisReport | null;
  seoAnalysisNote?: string | null;
  seoInsightsStatus?: import("./seo-check-status").SeoInsightsStatus | null;
  /** امتیازهای مستقل فاز ۲ (سلامت سئو، فرصت فروش، تهاتر) — بدون تأثیر در امتیاز تطابق نیاز */
  discoveryScores?: import("./seo-discovery-scores").SeoDiscoveryScores | null;
  smartSalesRecommendation?: import("./seo-smart-sales").SmartSalesRecommendation | null;
  professionalSalesBrief?: import("./professional-sales-brief").ProfessionalSalesBrief | null;
  professionalSalesBriefSource?: string | null;
  seoPanelAiReview?: import("./seo-panel-ai-review").SeoPanelAiReview | null;
  /** برچسب منبع داده (فاز ۳؛ وقتی پرچم مربوط روشن بوده) */
  dataSources?: SupplierDataSource[];
  /** اعتبارسنجی نرم ارتباط با نیاز (فاز ۳) */
  evidenceReview?: SupplierEvidenceReview;
  /** پوشش داده هنگام امتیازدهی (۰٫۵ تا ۱)؛ در facts ذخیره برای دیباگ/rescore */
  scoreConfidence?: number;
  /** امتیاز لحظهٔ ذخیرهٔ اولیه؛ تحلیل بعدی این را عوض نمی‌کند */
  evaluationInitial?: { score: number; breakdown: BreakdownItem[]; at: string };
  /** امتیاز بعد از شواهد تکمیلی؛ جدا از ارزیابی اولیه */
  evaluationSupplemental?: { score: number; at: string; discoveryScores?: import("./seo-discovery-scores").SeoDiscoveryScores | null };
  openPageScoreSummary?: { status: string | null; score: number | null; referringDomains: number | null; note: string | null };
  brokenLinkSummary?: { checked: number; confirmedBroken: number; temporary: number; healthy: number; note: string | null };
}

/** نتیجهٔ بررسی بک‌لینک/رپورتاژ یک دامنه (از وب‌سرچ + خواندن صفحه‌ها + Open PageRank) */
export interface SeoFacts {
  coverage?: {
    at: string; queries: number; successful: number; pages: number; failed: number;
    partial: boolean; deep: boolean; truncated: boolean;
  };
  authorityPending?: boolean;
  scan?: { reviewId?: string; retryAt?: string; finishedAt?: string; status: "queued" | "running" | "failed" | "partial" | "done"; deep: boolean; reason?: string };
  previousSamples?: SeoFacts["samples"];
  /** تعداد سایت‌های خارجیِ سرمقاله‌ای (بدون تجمیع‌گر و پلتفرم) که صفحه‌شان در متن اصلی به دامنه لینک واقعی دارد */
  /** null = جست‌وجوی لینک انجام نشده؛ ۰ = جست‌وجو شد و لینکی ثبت نشد */
  referringHosts?: number | null;
  reportageHosts?: number | null;
  /** از referringHosts چندتا لینک «دنبال‌شونده» (بدون nofollow/sponsored/ugc) دارند؛ دادهٔ قدیمی ندارد */
  followedHosts?: number;
  /** نمرهٔ Open PageRank از ۰ تا ۱۰؛ null = نامعلوم */
  opr?: number | null;
  /** Domain Rating Ahrefs ۰–۱۰۰؛ مستقل از opr */
  ahrefsDr?: number | null;
  /** امتیاز OpenPageScore ۰–۱۰۰؛ مستقل از opr و DR */
  opsProfileScore?: number | null;
  /** میانگین Open PageRank لینک‌دهنده‌های دنبال‌شونده (فقط با کلید OPR) */
  linkingOpr?: number | null;
  /** نمونه‌ها به‌عنوان شاهد */
  samples?: {
    host: string; url: string; type: "reportage" | "link"; rel?: "followed" | "nofollow" | "sponsored" | "ugc";
    /** فاز ۵: نوع رسانه، نوع فعالیت (بک‌لینک ≠ رپورتاژ قطعی)، تأیید خواندن صفحه */
    mediaType?: import("./seo").SeoMediaType;
    activity?: "reportage" | "backlink";
    documented?: boolean;
    /** فاز ۳C — از همان HTML خوانده‌شده؛ اختیاری برای نمونه‌های قدیمی */
    targetUrl?: string;
    anchorText?: string | null;
    articleTitle?: string | null;
    publicationDate?: string | null;
    publicationDateSource?: SeoPublicationDateSource | null;
    verifiedAt?: string;
    liveBacklinkVerified?: boolean;
    advertorialKind?: SeoAdvertorialKind;
  }[];
  /** فاز ۵: شواهد مستند (لینک تأییدشده) در برابر استنباط (OPR، نتیجهٔ جست‌وجو بدون تأیید صفحه) */
  seoEvidence?: { documentedNotes: string[]; inferredNotes: string[] };
  /** فاز حرفه‌ای: تفکیک بک‌لینک تأییدشده، رپورتاژ احتمالی، اشارهٔ برند */
  offpageBuckets?: import("./seo-offpage-adaptive").OffpageEvidenceBuckets;
  /** وضعیت و زمان‌بندی هر Provider در تحلیل یکپارچهٔ خارجی */
  offpageProviders?: import("./offpage-providers").OffpageProviderRuns;
  offpageAnalyzedAt?: string;
  /** امتیاز تجمیعی ۰–۱۰۰؛ فقط از سیگنال‌های موجود */
  offpageCompositeScore?: number | null;
  offpageCoverageNote?: string;
}

/** مقدار ۰ تا ۱ فعالیت سئو از روی شمارش‌ها: لینک دنبال‌شونده تمام‌وزن، nofollow نصف؛ رپورتاژ تأییدشده جدا؛ اعتبار دامنه (و لینک‌دهنده‌ها) در صورت وجود. */
export function seoValue(s: SeoFacts): number {
  if (s.offpageCompositeScore != null && s.referringHosts != null) {
    return clamp01(s.offpageCompositeScore / 100);
  }
  const referring = s.referringHosts ?? 0;
  const reportage = s.reportageHosts ?? 0;
  const followed = Math.min(referring, s.followedHosts ?? referring);
  const effective = followed + 0.5 * Math.max(0, referring - followed);
  const opr = s.opr != null ? clamp01(s.opr / 10) : 0;
  const authority = s.linkingOpr != null ? 0.1 * opr + 0.1 * clamp01(s.linkingOpr / 10) : 0.2 * opr;
  return clamp01(0.5 * clamp01(effective / 5) + 0.3 * clamp01(reportage / 2) + authority);
}

export interface BreakdownItem {
  id: string; kind: CriterionKind; label: string; mode: CriterionMode;
  weight: number;
  /** ۰ تا ۱؛ null یعنی داده نبود */
  value: number | null;
  /** امتیاز واقعی این معیار از ۱۰۰ (برای penalty منفی) */
  points: number;
  note: string;
  /** معیار برای این کاندید قابل‌اجرا نبود و در امتیاز نیامد */
  skipped?: boolean;
}

export interface ScoreResult {
  score: number;
  breakdown: BreakdownItem[];
  excluded: boolean;
  excludedReason: string | null;
  /** ۰٫۵ تا ۱: چقدر داده برای این امتیاز بود (کمتر از ۱ یعنی امتیاز به‌خاطر کم‌بودن داده کاهش یافته) */
  confidence?: number;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const norm = (s: string) => normalizeFa(s).toLowerCase();

/** متن‌های قابل جست‌وجو برای هر دامنهٔ کلیدواژه. */
function haystack(f: CandidateFacts, scope: KeywordScope): string | null {
  switch (scope) {
    case "name": return norm(f.name);
    case "domain": return f.domain ? norm(f.domain) : null;
    case "evidence": return f.evidence?.length ? norm(f.evidence.join(" ")) : null;
    case "site": return f.siteText ? norm(f.siteText) : null;
  }
}

const SIGNAL_PATTERNS: Record<SiteSignal, RegExp> = {
  enamad: /enamad\.ir|نماد\s*اعتماد|اینماد/i,
  phone_on_site: /(?:0|\+98|98)?9\d{9}\b|0\d{2}[\s-]?\d{7,8}\b|تلفن|شماره\s*تماس/,
  instagram: /instagram\.com/i,
  about_page: /درباره\s*ما|about[-\s]?us/i,
  wholesale: /عمده|همکاری\s*در\s*فروش|نمایندگی|قیمت\s*همکار/,
  warranty: /گارانتی|ضمانت|warranty/i,
  shipping_nationwide: /ارسال\s*به\s*(?:سراسر|تمام)|پست\s*پیشتاز|تیپاکس|ارسال\s*رایگان/,
  online_pay: /درگاه\s*پرداخت|پرداخت\s*آنلاین|زرین\s*پال|زیبال|بانک\s*ملت/,
};

export const SITE_SIGNAL_LABELS: Record<SiteSignal, string> = {
  enamad: "نماد اعتماد (اینماد)", phone_on_site: "شمارهٔ تماس در سایت", instagram: "لینک اینستاگرام", about_page: "صفحهٔ درباره ما",
  wholesale: "فروش عمده / همکاری", warranty: "گارانتی یا ضمانت", shipping_nationwide: "ارسال به سراسر کشور", online_pay: "درگاه پرداخت آنلاین",
};

export const CRITERION_KIND_LABELS: Record<CriterionKind, string> = {
  product_match: "تطابق محصول", answer_rate: "نرخ پاسخ در تماس‌های قبلی", cooperation: "تمایل به همکاری", deal_history: "سابقهٔ توافق", active_list: "حضور در لیست تهاتر فعال",
  partner: "پارتنر ثبت‌شده", recency: "فاصله از آخرین تماس", contact_ready: "داشتن شمارهٔ تماس", city: "شهر مطلوب",
  multi_source: "یافت‌شدن در چند منبع", source_rank: "رتبه در نتایج گوگل", source_trust: "اعتبار منبع", site_signal: "نشانه در سایت",
  keyword: "کلیدواژه", ai: "پرسش هوشمند", crm_history: "سابقه در CRM تریبون", seo_activity: "بک‌لینک و رپورتاژ",
};

export const CRITERION_KIND_HINTS: Record<CriterionKind, string> = {
  product_match: "چقدر کالایی که این تأمین‌کننده می‌فروشد به کالاهای همین نیاز نزدیک است. نیاز می‌تواند چند محصول و یک دسته داشته باشد. اگر یکی از محصولات نیاز را بفروشد امتیاز کامل، اگر کالایی هم‌دسته با نیاز (یا زیردستهٔ دسته‌ای که نیاز انتخاب کرده) بفروشد حدود ۶۰٪، اگر کالایی از زیردستهٔ خواهر در همان دستهٔ اصلی داشته باشد حدود ۳۰٪، و اگر ربطی نداشته باشد صفر. برای فروشگاه‌هایی که برچسب محصول ندارند (مثلاً تازه از وب پیدا شده‌اند) شباهت نام، توضیح فعالیت و متن سایتشان به عنوان نیاز، نام محصولات نیاز و کلیدواژه‌هایشان سنجیده می‌شود؛ کلیدواژه‌ها را در تنظیمات ← «محصولات و دسته‌ها» می‌توانید اضافه کنید.",
  answer_rate: "چقدر جواب تلفن می‌دهد. هر نتیجه‌ای به‌جز جواب‌ندادن یا خاموش‌بودن پاسخ حساب می‌شود (حتی رد کردن). تماس‌های تازه‌تر اثر بیشتری دارند و چند تماس محدود امتیاز کامل نمی‌دهد. اگر هنوز با او تماس نگرفته‌ایم، این معیار حساب نمی‌شود.",
  cooperation: "وقتی جواب داده، چقدر اهل همکاری بوده: علاقه‌مند شدن یا ارسال آفر مثبت است و هر توافق انجام‌شده مثبتِ قوی (تهاتر دوباره راحت‌تر است)؛ رد کردن یا نیاز نداشتن منفی. تازه‌ترها اثر بیشتری دارند. اگر هیچ‌کدام نبوده، این معیار حساب نمی‌شود.",
  deal_history: "تا حالا با او توافق کرده‌ایم؟ دو توافق یا بیشتر امتیاز کامل، یک توافق ۷۰٪، پارتنر بدون توافق ۵۰٪، و هیچ‌کدام صفر.",
  active_list: "دامنه‌اش در یکی از لیست‌های تهاتر فعال (مثل بک‌لینک یا رپورتاژ) هست یا نه. هست: امتیاز کامل. نیست: صفر.",
  partner: "اگر برایش اطلاعات پارتنری ثبت شده باشد امتیاز کامل می‌گیرد، وگرنه صفر.",
  recency: "برای اینکه مزاحم نشویم: اگر به‌تازگی با او تماس گرفته‌ایم امتیازش کم می‌شود. هرچه از آخرین تماس بیشتر گذشته باشد، امتیازش بیشتر است.",
  contact_ready: "شمارهٔ تماس معتبر دارد یا نه. دارد: امتیاز کامل. ندارد: صفر.",
  city: "اگر شهرش در فهرست شهرهای مطلوب شما باشد امتیاز کامل می‌گیرد، وگرنه صفر.",
  multi_source: "در چند منبع جست‌وجو (مثل ترب، ایمالز و گوگل) پیدا شده. هرچه در منبع‌های بیشتری ظاهر شود قابل‌اعتمادتر است. اگر در یک کشف فقط یک منبع روشن باشد، این معیار حساب نمی‌شود.",
  source_rank: "در نتایج گوگل چقدر بالا آمده. رتبهٔ ۱ بیشترین امتیاز را می‌گیرد و هرچه پایین‌تر باشد کمتر. فروشگاهی که از گوگل نیامده، این معیار برایش حساب نمی‌شود.",
  source_trust: "منبعی که فروشگاه از آن پیدا شده چقدر قابل‌اعتماد است؛ مثلاً ترب بیشتر از جست‌وجوی عمومی وب. برای هر منبع می‌توانید ضریب جدا بگذارید.",
  site_signal: "یک نشانهٔ مشخص (مثل اینماد یا گارانتی) در صفحهٔ اصلی سایتش دیده می‌شود یا نه. برای کار کردن باید «خواندن صفحهٔ اصلی سایت‌ها» روشن باشد.",
  keyword: "کلمه‌ای که شما مهم می‌دانید در نام، دامنه یا متن سایتش هست یا نه.",
  ai: "یک سؤال آزاد دربارهٔ فروشگاه از مدل هوش مصنوعی؛ جوابش عددی بین صفر و یک است. مدل علاوه بر نام و سایت، عنوان و توضیح نیاز، محصولات و کلیدواژه‌هایش، مسیر دسته، توضیح فعالیت شرکت و محصولات ثبت‌شدهٔ تأمین‌کننده را هم می‌بیند و معنای کلی را می‌سنجد (مثلاً «لوازم تحریر» با «فروشگاه خودکار و دفتر»). به مدل زبانی تنظیم‌شده یا ایجنت (MCP) نیاز دارد.",
  crm_history: "این فروشگاه در CRM تریبون مشتری یا سابقه‌دار است؟ اگر باشد امتیاز کامل می‌گیرد؛ اگر نباشد یا CRM در دسترس نباشد، این معیار در محاسبه نمی‌آید (امتیاز دیگران را کم نمی‌کند). فقط برای ۱۵ کاندید برتر کشف بررسی می‌شود.",
  seo_activity: "در کشف هوشمند، بک‌لینک و رپورتاژ هر سایت تازه پس از ذخیره بررسی می‌شود. تعداد دامنه‌های ارجاع‌دهنده، نوع لینک، رپورتاژ تأییدشده و در صورت وجود اعتبار دامنه در این معیار اثر دارند.",
};

/* تازگی تماس‌ها: اثر هر تماس بعد از «نیمه‌عمر» نصف می‌شود؛ تاریخ نامعلوم مثل یک سال پیش. */
export const HALF_LIFE_DAYS = 180;
const UNKNOWN_CALL_AGE = 365;
export const decayWeight = (days: number | null, halfLife: number) => 0.5 ** (Math.max(0, days ?? UNKNOWN_CALL_AGE) / Math.max(1, halfLife));
/** یک «تماس فرضی» نیمه‌مثبت تا یک یا دو تماس امتیاز کامل یا صفر ندهد (۱ از ۱ ← ۰٫۷۵). */
const smoothed = (hit: number, all: number) => clamp01((hit + 0.5) / (all + 1));
const NOT_ANSWERED = new Set<string>(["no_answer", "unreachable", "unknown"]);
const COOP_POSITIVE = new Set<string>(["interested", "sent_offer"]);
const COOP_NEGATIVE = new Set<string>(["refused", "no_need"]);

/** مقدار خام معیار (۰ تا ۱) یا null اگر داده نیست. */
export type EvalResult = { value: number | null; note: string; na?: true };
const NA = (note: string): EvalResult => ({ value: null, note, na: true });

/** امتیاز معیار هوشمند ارتباط (در صورت وجود) برای تعدیل تطابق محصول. */
export function aiRelevanceForProductMatch(f: CandidateFacts): number | null {
  const direct = f.external?.ai_relevance?.value;
  if (direct != null) return clamp01(direct);
  for (const [k, v] of Object.entries(f.external ?? {})) {
    if (k.startsWith("ai") && v.value != null) return clamp01(v.value);
  }
  return null;
}

/** تطابق متنی؛ ai فقط سقف می‌گذارد (جریمهٔ ارتباط پایین)، نه تقویت — تا با معیار ai_relevance دوبار حساب نشود. */
function aiProductMatchCap(aiRel: number): number {
  if (aiRel >= 0.85) return Math.min(0.92, 0.48 + 0.46 * aiRel);
  if (aiRel >= 0.72) return Math.min(0.72, 0.22 + 0.62 * aiRel);
  return 0.15 + 0.65 * aiRel;
}

function textOnlyProductMatch(textMatch: number, aiRel: number | null): { value: number; note: string } {
  const t = clamp01(textMatch);
  if (t <= 0) return { value: 0, note: "شباهتی به نیاز دیده نشد" };
  let v = t >= 0.95 ? (aiRel != null && aiRel >= 0.92 ? Math.min(t, 0.92) : 0.85) : t;
  if (aiRel != null) {
    const cap = aiProductMatchCap(aiRel);
    v = Math.min(v, cap);
    return { value: v, note: v >= 0.8 ? "شباهت متنی به نیاز" : v >= 0.45 ? "شباهت جزئی به نیاز" : "شباهت ضعیف به نیاز" };
  }
  return { value: v, note: v >= 0.85 ? "شباهت متنی به نیاز" : v >= 0.45 ? "شباهت جزئی به نیاز" : "شباهت ضعیف به نیاز" };
}

/** ارزیابی تطابق محصول: کاتالوگ CRM + شواهد متنی/سایت؛ بدون امتیاز کامل صرفاً از واژهٔ مشترک. */
export function evalProductMatch(f: CandidateFacts): EvalResult {
  const aiRel = aiRelevanceForProductMatch(f);
  const textVal = f.textMatch != null ? clamp01(f.textMatch) : null;

  if (f.exactProduct) return { value: 1, note: "تطابق دقیق محصول" };
  if (f.productNameMatch) return { value: 0.72, note: "نام محصول در متن دیده شد؛ عرضهٔ قطعی تأیید نشد" };
  if (f.sameCategory) return { value: 0.6, note: "هم‌دسته" };

  if (f.sameGroup) {
    let upgraded = 0.3;
    let note = "هم‌گروه";
    if (textVal != null && textVal > 0.3) {
      const fromText = textOnlyProductMatch(textVal, aiRel).value;
      if (fromText > upgraded) { upgraded = fromText; note = "هم‌گروه؛ شواهد متنی قوی"; }
    }
    return { value: upgraded, note };
  }

  if (f.exactProduct === false || f.sameCategory === false) {
    if (textVal != null && textVal > 0) return textOnlyProductMatch(textVal, aiRel);
    return { value: 0, note: "محصول مشابه ثبت نشده" };
  }
  if (textVal != null) return textOnlyProductMatch(textVal, aiRel);
  return { value: null, note: "داده‌ای نیست" };
}

export function evalCriterion(c: Criterion, f: CandidateFacts): EvalResult {
  const p = c.params;
  switch (c.kind) {
    case "product_match":
      return evalProductMatch(f);
    case "answer_rate": {
      if (f.calls == null) return NA("تأمین‌کنندهٔ جدید");
      if (f.calls === 0) return NA("هنوز تماسی نگرفته‌ایم");
      const note = `${f.answered ?? 0} پاسخ از ${f.calls} تماس`;
      if (!f.callHistory?.length) return { value: clamp01((f.answered ?? 0) / f.calls), note };
      const half = p.halfLifeDays ?? HALF_LIFE_DAYS;
      let all = 0, ans = 0;
      for (const c of f.callHistory) { const w = decayWeight(c.d, half); all += w; if (!NOT_ANSWERED.has(c.o)) ans += w; }
      return { value: smoothed(ans, all), note };
    }
    case "cooperation": {
      if (f.calls == null && f.dealAges == null) return NA("تأمین‌کنندهٔ جدید");
      const half = p.halfLifeDays ?? HALF_LIFE_DAYS;
      let pos = 0, neg = 0, nPos = 0, nNeg = 0;
      for (const c of f.callHistory ?? []) {
        const w = decayWeight(c.d, half);
        if (COOP_POSITIVE.has(c.o)) { pos += w; nPos++; } else if (COOP_NEGATIVE.has(c.o)) { neg += w; nNeg++; }
      }
      // توافق انجام‌شده قوی‌ترین نشانهٔ همکاری است (تهاتر دوباره راحت‌تر است)؛ هر توافق دو برابر یک تماس مثبت
      const nDeals = f.dealAges?.length ?? 0;
      for (const d of f.dealAges ?? []) pos += 2 * decayWeight(d, half * 2);
      if (!nPos && !nNeg && !nDeals) return NA("هنوز پاسخ روشنی نداده");
      return { value: smoothed(pos, pos + neg), note: `${nPos + nDeals} مثبت${nDeals ? ` (${nDeals} توافق)` : ""}، ${nNeg} منفی` };
    }
    case "deal_history":
      if (f.deals == null && f.partner == null) return NA("تأمین‌کنندهٔ جدید");
      if ((f.deals ?? 0) >= 2) return { value: 1, note: `${f.deals} توافق` };
      if (f.deals === 1) return { value: 0.7, note: "یک توافق" };
      return { value: f.partner ? 0.5 : 0, note: f.partner ? "پارتنر" : "بدون توافق" };
    case "active_list":
      if (f.inActiveList == null) return NA("تأمین‌کنندهٔ جدید");
      return { value: f.inActiveList ? 1 : 0, note: f.inActiveList ? "در لیست فعال" : "در لیست فعال نیست" };
    case "partner":
      if (f.partner == null) return NA("تأمین‌کنندهٔ جدید");
      return { value: f.partner ? 1 : 0, note: f.partner ? "پارتنر" : "پارتنر نیست" };
    case "recency": {
      if (f.daysSinceLastCall === undefined) return NA("تأمین‌کنندهٔ جدید");
      const days = Math.max(1, p.days ?? 30);
      if (f.daysSinceLastCall === null) return { value: 1, note: "تماسی نگرفته‌ایم" };
      return f.daysSinceLastCall >= days ? { value: 1, note: `${f.daysSinceLastCall} روز از آخرین تماس` } : { value: clamp01(f.daysSinceLastCall / days) * 0.5, note: `تماس ${f.daysSinceLastCall} روز پیش` };
    }
    case "contact_ready":
      if (f.hasPhone == null) return NA("تأمین‌کنندهٔ جدید");
      return { value: f.hasPhone ? 1 : 0, note: f.hasPhone ? "شمارهٔ معتبر دارد" : "شمارهٔ معتبر ندارد" };
    case "city": {
      const cities = (p.cities ?? []).map(norm).filter(Boolean);
      if (!cities.length) return NA("شهری تعریف نشده");
      if (!f.city) return { value: null, note: "شهر نامعلوم" };
      const cur = norm(f.city);
      return cities.some((x) => cur.includes(x) || x.includes(cur)) ? { value: 1, note: f.city } : { value: 0, note: `${f.city} (خارج از فهرست)` };
    }
    case "multi_source": {
      if (!f.sources) return NA("فقط برای نتایج کشف");
      if (f.searchedSources != null && f.searchedSources < 2) return NA("فقط یک منبع جست‌وجو شد");
      const n = new Set(f.sources).size;
      if (!n) return { value: null, note: "منبعی نیست" };
      if (n < 2) return NA("تنها در یک منبع دیده شد");
      const target = Math.max(2, p.target ?? 3);
      return { value: clamp01(n / target), note: `${n} منبع` };
    }
    case "source_rank": {
      if (f.sources === undefined) return NA("فقط برای نتایج کشف");
      if (f.rank == null) return NA("در نتایج گوگل نبود");
      const span = Math.max(2, p.span ?? 20);
      return { value: clamp01(1 - f.rank / span), note: `رتبهٔ ${f.rank + 1}` };
    }
    case "source_trust": {
      const trust = { torob: 1, emalls: 0.8, google: 0.7, serpapi: 0.7, web: 0.5, custom: 0.5, agent: 0.7, ai: 0.6, ...(p.trust ?? {}) };
      const vals = (f.sources ?? []).map((s) => trust[s.replace(/^agent:.*/, "agent").replace(/^ai:.*/, "ai") as keyof typeof trust]).filter((v): v is number => typeof v === "number");
      if (f.sources === undefined) return NA("فقط برای نتایج کشف");
      if (!vals.length) return { value: null, note: "منبع نامعلوم" };
      return { value: clamp01(Math.max(...vals)), note: [...new Set(f.sources)].join("، ") };
    }
    case "site_signal": {
      if (!p.signal || !(p.signal in SIGNAL_PATTERNS)) return { value: null, note: "نشانه تعریف نشده" };
      if (!f.siteText) return { value: null, note: "متن سایت خوانده نشد" };
      const hit = SIGNAL_PATTERNS[p.signal].test(f.siteText);
      return { value: hit ? 1 : 0, note: hit ? "در سایت دیده شد" : "در سایت دیده نشد" };
    }
    case "keyword": {
      const words = (p.keywords ?? []).map(norm).filter(Boolean);
      if (!words.length) return { value: null, note: "کلمه‌ای تعریف نشده" };
      const scopes = p.scopes?.length ? p.scopes : (["name", "evidence", "site"] as KeywordScope[]);
      const texts = scopes.map((s) => haystack(f, s)).filter((t): t is string => t !== null);
      if (!texts.length) return { value: null, note: "متنی برای بررسی نبود" };
      const joined = texts.join(" \n ");
      const found = words.filter((w) => joined.includes(w));
      const mode = p.match ?? "any";
      const note = found.length ? `یافت شد: ${found.slice(0, 4).join("، ")}` : "یافت نشد";
      if (mode === "any") return { value: found.length ? 1 : 0, note };
      if (mode === "all") return { value: found.length === words.length ? 1 : 0, note };
      return { value: clamp01(found.length / Math.max(1, Math.min(p.target ?? words.length, words.length))), note: `${found.length} از ${words.length} کلمه` };
    }
    case "crm_history":
      // فقط وقتی مشتری باشد می‌آید؛ «نبودن» یا نامعلوم‌بودن نباید امتیاز دیگران را رقیق کند
      if (f.crmCustomer) return { value: 1, note: "سابقه در CRM تریبون" };
      if (f.crmCustomer === false) return NA("در CRM سابقهٔ مشتری یا خرید تأیید نشده");
      if (f.crmIntegrationActive === false) return NA("اتصال به CRM تریبون برقرار نیست");
      return NA("برای این کاندید هنوز از CRM پرسیده نشده (خارج از سقف بررسی)");
    case "seo_activity": {
      if (!f.seo) return NA(f.seoNote ? `بررسی نشد: ${f.seoNote}` : "بررسی نشد");
      const coverage = externalScoreCoverage(f.seo);
      const score = coverage.tracked ? scoreExternalCompositeFromSeoFacts(f.seo) : null;
      if (coverage.tracked && score == null) return NA("شواهد لینک یا اعتبار دامنه برای امتیازدهی کافی نیست");
      const v = score == null ? seoValue(f.seo) : score / 100;
      const n = f.seo.referringHosts;
      const r = f.seo.reportageHosts;
      if ((n == null || n === 0) && (r == null || r === 0) && f.seo.opr == null && score == null) return { value: 0, note: "لینک یا رپورتاژی پیدا نشد" };
      const ex = (f.seo.samples ?? []).slice(0, 3).map((x) => (x.type === "reportage" ? `${x.host} ‹رپورتاژ›` : x.host)).join("، ");
      const fl = f.seo.followedHosts;
      const nLabel = n == null ? "—" : String(n);
      return {
        value: v,
        note: `${nLabel} سایت لینک‌دهنده${n != null && fl != null && fl < n ? ` (${fl} دنبال‌شونده)` : ""}${r ? `، ${r} رپورتاژ تأییدشده` : ""}${f.seo.opr != null ? `، OPR ${f.seo.opr}` : ""}${ex ? ` (${ex})` : ""}`,
      };
    }
    case "ai": {
      const e = f.external?.[c.id];
      if (!e || !Number.isFinite(e.value)) return NA("پاسخ هوشمند نیامده");
      return { value: clamp01(e.value), note: e.note ?? "" };
    }
  }
}

/** چه معیارهایی به متن سایت یا مدل هوشمند نیاز دارند؟ برای اینکه فقط در صورت لزوم صفحه خوانده شود. */
export const needsSiteText = (cfg: ScoringConfig) =>
  // متن صفحهٔ اصلی به مدل هوشمند هم داده می‌شود: شاهد جست‌وجو فقط یک جمله است و مدل با آن نمی‌تواند بفهمد فروشگاه چه چیزهایی دارد
  cfg.fetchSites && cfg.criteria.some((c) => c.enabled && (c.kind === "site_signal" || c.kind === "ai" || (c.kind === "keyword" && (c.params.scopes ?? []).includes("site"))));
export const aiCriteria = (cfg: ScoringConfig) => cfg.criteria.filter((c) => c.enabled && c.kind === "ai");

/** امتیاز یک کاندید: میانگین وزنی معیارهای bonus (۰ تا ۱۰۰) منهای penalty؛ required ناقص‌ = حذف. */
/** سهم وزنیِ دارای داده که برای اعتماد کامل به امتیاز لازم است */
export const CONFIDENCE_FULL_COVERAGE = 0.35;

export function scoreCandidate(cfg: ScoringConfig, f: CandidateFacts): ScoreResult {
  const breakdown: BreakdownItem[] = [];
  let weighted = 0, total = 0, penalty = 0;
  let excluded = false;
  let excludedReason: string | null = null;

  const dom = f.domain ? normalizeDomain(f.domain) ?? f.domain : null;
  if (dom && cfg.excludeDomains.some((d) => dom === d || dom.endsWith(`.${d}`))) { excluded = true; excludedReason = "دامنه در فهرست حذف است"; }
  const text = norm(`${f.name} ${f.domain ?? ""}`);
  const badWord = cfg.excludeKeywords.map(norm).filter(Boolean).find((w) => text.includes(w));
  if (!excluded && badWord) { excluded = true; excludedReason = `شامل کلمهٔ حذف‌شده «${badWord}»`; }

  for (const c of cfg.criteria) {
    if (!c.enabled || c.weight <= 0) continue;
    const { value, note, na } = evalCriterion(c, f);
    if (na) { breakdown.push({ id: c.id, kind: c.kind, label: c.label, mode: c.mode, weight: c.weight, value: null, points: 0, note: `${note} (در محاسبه نیامد)`, skipped: true }); continue; }
    const eff = value ?? c.unknownAs;
    if (c.mode === "required") {
      if (value !== null && value <= 0 && !excluded) { excluded = true; excludedReason = `شرط الزامی «${c.label}» برقرار نیست`; }
      breakdown.push({ id: c.id, kind: c.kind, label: c.label, mode: c.mode, weight: c.weight, value, points: 0, note: value === null ? `${note} (شرط بررسی نشد)` : note });
    } else if (c.mode === "penalty") {
      const pts = c.weight * (value ?? 0);
      penalty += pts;
      breakdown.push({ id: c.id, kind: c.kind, label: c.label, mode: c.mode, weight: c.weight, value, points: -pts, note });
    } else {
      weighted += c.weight * eff; total += c.weight;
      breakdown.push({ id: c.id, kind: c.kind, label: c.label, mode: c.mode, weight: c.weight, value, points: 0, note: value === null ? `${note} (امتیاز خنثی)` : note });
    }
  }
  if (cfg.requireProductMatch !== false && !excluded && !passesProductRelevanceGate(cfg, f)) {
    excluded = true;
    excludedReason = "تطابق محصول ندارد";
  }
  // سهم هر معیار bonus از ۱۰۰ بعد از نرمال‌سازی وزن‌ها
  for (const b of breakdown) {
    if (b.mode !== "bonus" || b.skipped) continue;
    const c = cfg.criteria.find((x) => x.id === b.id)!;
    b.points = total > 0 ? Math.round(((c.weight * (b.value ?? c.unknownAs)) / total) * 1000) / 10 : 0;
  }
  const base = total > 0 ? (weighted / total) * 100 : 0;
  // اعتماد: معیارهای بدون داده کنار گذاشته می‌شوند، پس اگر فقط یک یا دو معیار داده داشته باشند میانگین فقط روی همان‌هاست و به‌راحتی ۱۰۰ یا ۰ می‌شود.
  // وقتی کمتر از ۳۵٪ وزن معیارهای فعال داده دارد، امتیاز تا نصف کم می‌شود؛ با داده‌ٔ کافی هیچ تغییری نمی‌کند.
  const enabledWeight = cfg.criteria.reduce((s, c) => (c.enabled && c.mode === "bonus" && c.weight > 0 ? s + c.weight : s), 0);
  const coverage = enabledWeight > 0 ? total / enabledWeight : 1;
  const confidence = Math.round((0.5 + 0.5 * Math.min(1, coverage / CONFIDENCE_FULL_COVERAGE)) * 100) / 100;
  const score = Math.max(0, Math.min(100, Math.round(base * confidence - penalty)));
  return { score, breakdown, excluded, excludedReason, confidence };
}

/** سهم درصدی هر معیار bonus از کل ۱۰۰ (برای نمایش وزن‌ها در ویرایشگر). */
export function weightShares(cfg: ScoringConfig): Record<string, number> {
  const act = cfg.criteria.filter((c) => c.enabled && c.mode === "bonus" && c.weight > 0);
  const total = act.reduce((s, c) => s + c.weight, 0);
  return Object.fromEntries(act.map((c) => [c.id, total ? Math.round((c.weight / total) * 1000) / 10 : 0]));
}

/** تطبیق ساده بین متن نیاز و متن کاندید (برای کاندیدهای وب که در سیستم نیستند). */
/**
 * کلمه‌های عمومی که در نام ده‌ها دستهٔ بی‌ربط می‌آیند («لوازم تحریر» و «لوازم آرایشی» هر دو «لوازم» دارند)؛
 * فقط همین کلمه‌ها شباهت حساب نمی‌شود. اگر همهٔ کلمه‌های نیاز عمومی باشند، همان‌ها به‌کار می‌روند.
 */
const GENERIC_WORDS = new Set(["لوازم", "وسایل", "وسیله", "محصولات", "محصول", "کالا", "کالاها", "تجهیزات", "خدمات", "انواع", "فروشگاه", "شرکت", "خرید", "فروش", "عمده", "اصل"].map((w) => norm(w)));

export function textMatchScore(need: string, ...texts: (string | null | undefined)[]): number {
  const all = norm(need).split(/[\s,،\-–—/()]+/).filter((w) => w.length >= 3);
  const specific = all.filter((w) => !GENERIC_WORDS.has(w));
  const words = specific.length ? specific : all;
  if (!words.length) return 0;
  const hay = norm(texts.filter(Boolean).join(" "));
  if (!hay) return 0;
  return clamp01(words.filter((w) => hay.includes(w)).length / words.length);
}

/**
 * شباهت بهترین «گروه نیاز» با متن کاندید. هر گروه یک محصول (یا عنوان) با نام و مترادف‌هایش است؛
 * امتیاز گروه = بهترین عبارتش و امتیاز کل = بهترین گروه، تا کلمه‌های زیاد امتیاز را رقیق نکنند.
 */
export function bestTextMatch(needs: readonly (readonly string[])[], ...texts: (string | null | undefined)[]): number {
  let best = 0;
  for (const group of needs) for (const phrase of group) {
    if (!phrase?.trim()) continue;
    best = Math.max(best, textMatchScore(phrase, ...texts));
    if (best >= 1) return 1;
  }
  return best;
}

/* ---------- ساخت و اعتبارسنجی پیکربندی ---------- */

let seq = 0;
export const newCriterionId = (kind: string) => `${kind}_${Date.now().toString(36)}${(seq++).toString(36)}`;

export function makeCriterion(kind: CriterionKind, over: Partial<Criterion> = {}): Criterion {
  const defaults: Record<CriterionKind, Partial<Criterion>> = {
    product_match: { weight: 40, unknownAs: 0 },
    answer_rate: { weight: 30, unknownAs: 0.33, params: { halfLifeDays: HALF_LIFE_DAYS } },
    cooperation: { weight: 15, unknownAs: 0.3, params: { halfLifeDays: HALF_LIFE_DAYS } },
    deal_history: { weight: 20, unknownAs: 0 },
    active_list: { weight: 10, unknownAs: 0 },
    partner: { weight: 10, unknownAs: 0 },
    recency: { weight: 10, unknownAs: 0.5, params: { days: 30 } },
    contact_ready: { weight: 10, unknownAs: 0.5 },
    city: { weight: 10, unknownAs: 0.3, params: { cities: [] } },
    multi_source: { weight: 15, unknownAs: 0.3, params: { target: 3 } },
    source_rank: { weight: 10, unknownAs: 0.3, params: { span: 20 } },
    source_trust: { weight: 10, unknownAs: 0.3 },
    site_signal: { weight: 10, unknownAs: 0.3, params: { signal: "enamad" } },
    keyword: { weight: 15, unknownAs: 0.2, params: { keywords: [], scopes: ["name", "evidence", "site"], match: "any" } },
    ai: { weight: 20, unknownAs: 0.3, params: { prompt: "" } },
    crm_history: { weight: 15, unknownAs: 0 },
    seo_activity: { weight: 12, unknownAs: 0 },
  };
  const d = defaults[kind];
  return {
    id: newCriterionId(kind), kind, label: CRITERION_KIND_LABELS[kind], enabled: true, mode: "bonus", weight: 10, unknownAs: 0.3,
    ...d, ...over, params: { ...(d.params ?? {}), ...(over.params ?? {}) },
  } as Criterion;
}

/** پروفایل پیش‌فرض: همان وزن‌های قبلی (۴۰/۳۰/۲۰/۱۰) برای داده داخلی + نشانه‌های وب برای کاندیدهای تازه. */
export function defaultScoringConfig(): ScoringConfig {
  return {
    criteria: [
      makeCriterion("product_match", { id: "product_match", weight: 40 }),
      makeCriterion("answer_rate", { id: "answer_rate", weight: 30 }),
      makeCriterion("cooperation", { id: "cooperation", weight: 15 }),
      makeCriterion("deal_history", { id: "deal_history", weight: 20 }),
      makeCriterion("multi_source", { id: "multi_source", weight: 10, enabled: true }),
      makeCriterion("source_rank", { id: "source_rank", weight: 10 }),
      makeCriterion("ai", { id: "ai_relevance", label: "ارتباط با نیاز (هوشمند)", weight: 25, params: { prompt: "چقدر محتمل است این فروشگاه کالا یا خدمت مورد نیاز را بفروشد؟" } }),
      makeCriterion("crm_history", { id: "crm_history", weight: 15 }),
      makeCriterion("seo_activity", { id: "seo_activity", weight: 12 }),
    ],
    minScore: 0, maxResults: 60, excludeDomains: [], excludeKeywords: [],
    // پیش‌فرض: جست‌وجوی Serper/Google + تحلیل هوشمند (AI)؛ خاموش‌کردن هر منبع در پروفایل یا سفارشی‌سازی همین اجرا
    sources: { torob: false, emalls: false, google: true, web: false, custom: false, ai: true, aiModels: [DEFAULT_AI_SEARCH_MODEL] },
    extraQueries: [], fetchSites: true, requireProductMatch: true,
  };
}

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
const strs = (v: unknown, max = 50, len = 80) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((s) => s.trim()).filter(Boolean).slice(0, max).map((s) => s.slice(0, len)) : []);

/** پیکربندی دریافتی (از کاربر/MCP) را به شکل امن و کامل درمی‌آورد. */
export function sanitizeConfig(raw: unknown): ScoringConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const base = defaultScoringConfig();
  const seen = new Set<string>();
  const criteria: Criterion[] = (Array.isArray(r.criteria) ? r.criteria : []).slice(0, 40).flatMap((c: any): Criterion[] => {
    if (!c || !(CRITERION_KINDS as readonly string[]).includes(c.kind) || RETIRED_KINDS.includes(c.kind)) return [];
    let id = typeof c.id === "string" && /^[\w-]{1,60}$/.test(c.id) ? c.id : newCriterionId(c.kind);
    while (seen.has(id)) id = newCriterionId(c.kind);
    seen.add(id);
    const p = (c.params && typeof c.params === "object" ? c.params : {}) as Record<string, any>;
    const params: CriterionParams = {};
    if (p.keywords) params.keywords = strs(p.keywords, 40, 60);
    if (p.scopes) params.scopes = (Array.isArray(p.scopes) ? p.scopes : []).filter((s: string) => (KEYWORD_SCOPES as readonly string[]).includes(s));
    if (p.match && ["any", "all", "count"].includes(p.match)) params.match = p.match;
    if (p.target != null) params.target = num(p.target, 1, 50, 3);
    if (p.signal && (SITE_SIGNALS as readonly string[]).includes(p.signal)) params.signal = p.signal;
    if (p.cities) params.cities = strs(p.cities, 30, 40);
    if (p.days != null) params.days = num(p.days, 1, 365, 30);
    if (p.span != null) params.span = num(p.span, 2, 200, 20);
    if (p.halfLifeDays != null) params.halfLifeDays = num(p.halfLifeDays, 7, 730, HALF_LIFE_DAYS);
    if (p.trust && typeof p.trust === "object") params.trust = Object.fromEntries(Object.entries(p.trust).filter(([, v]) => typeof v === "number").map(([k, v]) => [k.slice(0, 30), num(v, 0, 1, 0.5)]));
    if (typeof p.prompt === "string") params.prompt = p.prompt.slice(0, 400);
    return [{
      // برچسب پیش‌فرض قدیمی «رتبه در نتایج منبع» حالا فقط گوگل را می‌سنجد
      id, kind: c.kind, label: (typeof c.label === "string" && c.label.trim() && c.label.trim() !== "رتبه در نتایج منبع" ? c.label.trim() : CRITERION_KIND_LABELS[c.kind as CriterionKind]).slice(0, 80),
      enabled: c.enabled !== false, mode: (CRITERION_MODES as readonly string[]).includes(c.mode) ? c.mode : "bonus",
      weight: num(c.weight, 0, 100, 10), unknownAs: num(c.unknownAs, 0, 1, 0.3), params,
    }];
  });
  // کانفیگی که اصلاً sources ندارد (کلاینت API/MCP) پیش‌فرض می‌گیرد، نه «همه خاموش»
  const s = (r.sources && typeof r.sources === "object" ? r.sources : base.sources) as Record<string, any>;
  return {
    criteria: Array.isArray(r.criteria) ? criteria : base.criteria,
    minScore: num(r.minScore, 0, 100, 0), maxResults: Math.round(num(r.maxResults, 1, 200, 60)),
    excludeDomains: strs(r.excludeDomains, 200, 100).map((d) => normalizeDomain(d) ?? d.toLowerCase()),
    excludeKeywords: strs(r.excludeKeywords, 100, 60),
    sources: {
      // کلید غایب = پیش‌فرض (ترب/ایمالز/گوگل/وب/سفارشی خاموش)؛ کلید صریح همان‌طور که هست
      torob: s.torob === true, emalls: s.emalls === true, google: s.google === true, web: s.web === true, custom: s.custom === true,
      // پروفایل ذخیره‌شدهٔ قدیمی کلید ai ندارد و باید خاموش بماند تا بی‌خبر هزینهٔ مدل نسازد
      ai: s.ai === true, aiModels: sanitizeModelIds(s.aiModels),
      ...(s.products != null ? { products: Math.round(num(s.products, 1, 20, 3)) } : {}),
      ...(s.shopsPerProduct != null ? { shopsPerProduct: Math.round(num(s.shopsPerProduct, 1, 40, 12)) } : {}),
      ...(s.webResults != null ? { webResults: Math.round(num(s.webResults, WEB_RESULTS_MIN, WEB_RESULTS_MAX, WEB_RESULTS_DEFAULT)) } : {}),
    },
    extraQueries: strs(r.extraQueries, 10, 120), fetchSites: r.fetchSites === true, requireProductMatch: r.requireProductMatch !== false,
    discoveryRun: parseDiscoveryRunMeta(r.discoveryRun),
  };
}

/** شناسهٔ مدل‌های OpenRouter (مثلاً `openai/gpt-4o`): یکتا، ۳ تا ۱۰۰ نویسه، حداکثر ۵ مدل. */
export const MAX_AI_MODELS = 5;
/** مدل پیش‌فرض جست‌وجوی هوش مصنوعی: Gemini Flash، ارزان و با کیفیت جست‌وجوی گوگل (قیمت زنده: openrouter.ai/api/v1/models) */
export const DEFAULT_AI_SEARCH_MODEL = "google/gemini-2.5-flash";
export function sanitizeModelIds(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    const id = typeof x === "string" ? x.trim() : "";
    if (id.length >= 3 && id.length <= 100 && /^[\w.\-:/@+]+$/.test(id) && !id.includes("+") && !out.includes(id)) out.push(id);
    if (out.length >= MAX_AI_MODELS) break;
  }
  return out;
}

/** تغییرات «فقط برای این اجرا» روی پروفایل. */
export interface ScoringOverrides {
  weights?: Record<string, number>;
  disable?: string[];
  extraKeywords?: { word: string; weight?: number; mode?: CriterionMode; scopes?: KeywordScope[] }[];
  extraQueries?: string[];
  sources?: Partial<SourceConfig>;
  minScore?: number;
  excludeDomains?: string[];
  fetchSites?: boolean;
  /** سقف نتایج نهایی همین اجرا (جای maxResults پروفایل) */
  maxResults?: number;
  discoveryRun?: import("./discovery-scoring-goals").DiscoveryRunMeta;
}

export function applyOverrides(cfg: ScoringConfig, o: ScoringOverrides | null | undefined): ScoringConfig {
  if (!o) return cfg;
  const out: ScoringConfig = JSON.parse(JSON.stringify(cfg));
  for (const c of out.criteria) {
    if (o.weights && o.weights[c.id] != null) c.weight = num(o.weights[c.id], 0, 100, c.weight);
    if (o.disable?.includes(c.id)) c.enabled = false;
  }
  for (const k of (o.extraKeywords ?? []).slice(0, 20)) {
    const word = k.word?.trim();
    if (!word) continue;
    out.criteria.push(makeCriterion("keyword", { label: `کلمه: ${word.slice(0, 30)}`, weight: num(k.weight, 0, 100, 15), mode: k.mode ?? "bonus", params: { keywords: [word.slice(0, 60)], scopes: k.scopes?.length ? k.scopes : ["name", "evidence", "site"], match: "any" } }));
    if ((k.scopes?.length ? k.scopes : ["site"]).includes("site")) out.fetchSites = o.fetchSites ?? true;
  }
  if (o.extraQueries) out.extraQueries = [...new Set([...out.extraQueries, ...strs(o.extraQueries, 10, 120)])].slice(0, 10);
  if (o.sources) out.sources = { ...out.sources, ...o.sources };
  if (o.minScore != null) out.minScore = num(o.minScore, 0, 100, out.minScore);
  if (o.excludeDomains) out.excludeDomains = [...new Set([...out.excludeDomains, ...strs(o.excludeDomains, 100, 100).map((d) => normalizeDomain(d) ?? d)])];
  if (o.fetchSites != null) out.fetchSites = o.fetchSites;
  if (o.maxResults != null) out.maxResults = Math.round(num(o.maxResults, 1, 200, out.maxResults));
  if (o.discoveryRun) out.discoveryRun = { ...out.discoveryRun, ...o.discoveryRun };
  return sanitizeConfig(out);
}

/** نمونه‌های آمادهٔ معیار برای افزودن سریع در ویرایشگر. */
export const CRITERION_PRESETS: { key: string; title: string; build: () => Criterion }[] = [
  ...SITE_SIGNALS.map((s) => ({ key: `signal_${s}`, title: `سایت: ${SITE_SIGNAL_LABELS[s]}`, build: () => makeCriterion("site_signal", { label: SITE_SIGNAL_LABELS[s], params: { signal: s } }) })),
  { key: "seo_activity", title: "بک‌لینک و رپورتاژ", build: () => makeCriterion("seo_activity", { id: "seo_activity" }) },
  { key: "kw_wholesale", title: "کلیدواژه: عمده‌فروشی", build: () => makeCriterion("keyword", { label: "عمده‌فروش", params: { keywords: ["عمده", "عمده فروشی", "همکار"], scopes: ["name", "evidence", "site"], match: "any" } }) },
  { key: "kw_brand", title: "کلیدواژه: برند / اصالت کالا", build: () => makeCriterion("keyword", { label: "اصالت کالا", params: { keywords: ["اورجینال", "اصل", "نمایندگی رسمی"], scopes: ["name", "evidence", "site"], match: "any" } }) },
  { key: "city_tehran", title: "شهر: تهران و البرز", build: () => makeCriterion("city", { label: "شهر مطلوب", params: { cities: ["تهران", "کرج"] } }) },
  { key: "penalty_used", title: "جریمه: کالای دست‌دوم", build: () => makeCriterion("keyword", { label: "کالای دست‌دوم", mode: "penalty", weight: 20, params: { keywords: ["دست دوم", "کارکرده", "استوک"], scopes: ["name", "evidence", "site"], match: "any" } }) },
];

/** قالب‌های آمادهٔ پروفایل برای شروع سریع؛ بعد از ساخت، آزادانه قابل‌ویرایش‌اند. */
export const SCORING_TEMPLATES: { key: string; name: string; description: string; build: () => ScoringConfig }[] = [
  { key: "balanced", name: "متعادل", description: "همان امتیازدهی استاندارد: تطابق محصول، نرخ پاسخ، سابقهٔ توافق و لیست فعال + اعتبار منبع برای فروشگاه‌های تازه.", build: () => defaultScoringConfig() },
  {
    key: "history", name: "فقط سابقهٔ همکاری", description: "به تأمین‌کننده‌هایی که قبلاً با ما کار کرده‌اند و پاسخگو بوده‌اند وزن بیشتری می‌دهد؛ برای کارهای فوری.",
    build: () => ({ ...defaultScoringConfig(), criteria: [
      makeCriterion("answer_rate", { id: "answer_rate", weight: 40 }), makeCriterion("cooperation", { id: "cooperation", weight: 20 }), makeCriterion("deal_history", { id: "deal_history", weight: 40 }),
      makeCriterion("product_match", { id: "product_match", weight: 20 }), makeCriterion("recency", { id: "recency", weight: 10, params: { days: 14 } }),
      makeCriterion("contact_ready", { id: "contact_ready", weight: 10 }),
    ] }),
  },
  {
    key: "trusted_wholesale", name: "عمده‌فروش معتبر", description: "فروشگاه‌هایی که اینماد، گارانتی و شمارهٔ تماس دارند و عمده می‌فروشند؛ متن سایت‌ها خوانده می‌شود (کندتر).",
    build: () => ({ ...defaultScoringConfig(), fetchSites: true, minScore: 30, criteria: [
      makeCriterion("product_match", { id: "product_match", weight: 30 }), makeCriterion("multi_source", { id: "multi_source", weight: 15 }),
      makeCriterion("site_signal", { label: SITE_SIGNAL_LABELS.enamad, weight: 20, params: { signal: "enamad" } }),
      makeCriterion("site_signal", { label: SITE_SIGNAL_LABELS.warranty, weight: 10, params: { signal: "warranty" } }),
      makeCriterion("site_signal", { label: SITE_SIGNAL_LABELS.phone_on_site, weight: 10, params: { signal: "phone_on_site" } }),
      makeCriterion("keyword", { label: "عمده‌فروش", weight: 20, params: { keywords: ["عمده", "همکار", "نمایندگی"], scopes: ["name", "evidence", "site"], match: "any" } }),
      makeCriterion("keyword", { label: "کالای دست‌دوم", mode: "penalty", weight: 25, params: { keywords: ["دست دوم", "کارکرده", "استوک"], scopes: ["name", "evidence", "site"], match: "any" } }),
    ] }),
  },
];
