/* ---------- فهرست تنظیمات قابل ویرایش از صفحهٔ تنظیمات ----------
 * هر کلید یک‌بار این‌جا تعریف می‌شود؛ API با همین فهرست اعتبارسنجی می‌کند و فرانت فرم را از آن می‌سازد.
 * کلیدهای `secret` رمزنگاری‌شده ذخیره می‌شوند و مقدارشان هرگز به فرانت برنمی‌گردد.
 */
export type SettingType = "number" | "string" | "url" | "boolean" | "secret" | "select";

export interface SettingDef {
  key: string;
  section: SettingSection;
  label: string;
  hint?: string;
  type: SettingType;
  default: string | number | boolean | null;
  options?: { value: string; label: string; description?: string }[];
  min?: number;
  max?: number;
}

export type SettingSection = "calls" | "money" | "discovery" | "ai" | "mcp" | "crm";

export const SETTING_SECTIONS: Record<SettingSection, string> = {
  calls: "تماس و پیگیری",
  money: "پول و تسویه",
  discovery: "کشف تأمین‌کننده از وب",
  ai: "هوش مصنوعی (OpenRouter)",
  mcp: "MCP و ایجنت‌های هوش مصنوعی",
  crm: "اتصال CRM تریبون",
};

export const SETTINGS: SettingDef[] = [
  { key: "calls.dailyTarget", section: "calls", label: "هدف تماس روزانهٔ هر کارشناس", type: "number", default: 20, min: 0 },
  { key: "deals.monthlyTarget", section: "money", label: "هدف تعداد توافق ماهانه", type: "number", default: 28, min: 0, hint: "برای نوار پیشرفت داشبورد و منوی کناری." },
  { key: "settlements.separateApprovers", section: "money", label: "تأیید مدیر و تأیید مالی را دو نفر جدا انجام دهند", type: "boolean", default: false, hint: "روشن = کسی که تسویه را تأیید مدیر کرده نمی‌تواند تأیید مالی هم بزند. (هیچ‌کس تسویهٔ خودش را تأیید یا پرداخت نمی‌کند، حتی با خاموش‌بودن.)" },
  { key: "calls.noAnswerFollowUpDays", section: "calls", label: "پیگیری خودکار بعد از «بی‌پاسخ» (روز)", type: "number", default: 2, min: 0 },
  {
    key: "money.settlementRounding", section: "money", label: "گرد کردن مبلغ نهایی تسویه", type: "select", default: "nearest",
    hint: "کمیسیون ردیف‌ها گرد نمی‌شود؛ فقط مبلغ نهایی تسویه به تومان صحیح گرد می‌شود.",
    options: [
      { value: "nearest", label: "نزدیک‌ترین تومان", description: "مثلاً ۱٬۲۳۴٬۵۶۷٫۶ می‌شود ۱٬۲۳۴٬۵۶۸ و ۱٬۲۳۴٬۵۶۷٫۴ می‌شود ۱٬۲۳۴٬۵۶۷." },
      { value: "floor", label: "رو به پایین", description: "همیشه کسر تومان حذف می‌شود؛ ۱٬۲۳۴٬۵۶۷٫۹ می‌شود ۱٬۲۳۴٬۵۶۷. به نفع پرداخت‌کننده." },
      { value: "ceil", label: "رو به بالا", description: "هر کسری یک تومان کامل حساب می‌شود؛ ۱٬۲۳۴٬۵۶۷٫۱ می‌شود ۱٬۲۳۴٬۵۶۸. به نفع دریافت‌کننده." },
    ],
  },
  { key: "discovery.torobProducts", section: "discovery", label: "تعداد محصول ترب برای هر جست‌وجو", type: "number", default: 3, min: 1, hint: "هر محصول چند فروشگاه دارد؛ بیشتر = کندتر." },
  { key: "discovery.shopsPerProduct", section: "discovery", label: "حداکثر فروشگاه از هر محصول", type: "number", default: 12, min: 1 },
  { key: "discovery.emallsEnabled", section: "discovery", label: "جست‌وجو در ایمالز", type: "boolean", default: true },
  {
    key: "discovery.webSearchProvider", section: "discovery", label: "جست‌وجوی گوگل", type: "select", default: "none",
    hint: "از API رسمی استفاده می‌شود، نه اسکرپ مستقیم. از ایران ممکن است رله لازم باشد.",
    options: [
      { value: "none", label: "خاموش", description: "منبع گوگل در کشف اجرا نمی‌شود. بدون کلید API هم همین حالت را نگه دارید." },
      { value: "google_cse", label: "Google Programmable Search", description: "API رسمی خود گوگل (کلید API و cx). از ژانویهٔ ۲۰۲۶ برای مشتری جدید بسته شده و فقط پروژه‌هایی که قبلاً داشته‌اند تا ۱ ژانویهٔ ۲۰۲۷ کار می‌کنند. برای راه‌اندازی تازه SerpAPI را انتخاب کنید." },
      { value: "serpapi", label: "SerpAPI", description: "سرویس واسطی که نتیجهٔ گوگل را برمی‌گرداند. فقط کلید API می‌خواهد (cx لازم نیست). پلن رایگان ۲۵۰ جست‌وجو در ماه دارد؛ بیشتر از آن پولی است." },
      { value: "serper", label: "Serper.dev", description: "سرویس واسطی که نتیجهٔ گوگل را برمی‌گرداند؛ فقط کلید API می‌خواهد (cx لازم نیست). با ثبت‌نام اعتبار اولیهٔ رایگان می‌دهد و بعد از آن بسیار ارزان است." },
    ],
  },
  { key: "discovery.webSearchKey", section: "discovery", label: "کلید جست‌وجوی گوگل (API key)", type: "secret", default: null },
  { key: "discovery.searchRelayUrl", section: "discovery", label: "آدرس رلهٔ جست‌وجو (Cloudflare)", type: "url", default: "", hint: "اگر Serper یا SerpAPI از IP سرور مسدود است، Worker رله را اینجا بگذارید: https://…workers.dev/<PREFIX>. خالی = اتصال مستقیم. راهنما: infra/search-relay." },
  { key: "discovery.paidOperationsEnabled", section: "discovery", label: "عملیات پولی تکمیلی (مدیریتی)", type: "boolean", default: false, hint: "فقط پس از ثبت تعرفهٔ اعتبار جست‌وجو و تأیید سقف‌ها. تا خاموش است مسیر enrichment پولی و مجوز یکجا فعال نمی‌شود." },
  {
    key: "discovery.enrichmentSectionLeases",
    section: "discovery",
    label: "Lease بخش‌های تکمیل اطلاعات (موج ۳)",
    type: "boolean",
    default: false,
    hint: "اجرا موازی بخش‌های enrichment با قفل در DB؛ فقط پس از migrate 0064 روی همان DB روشن شود. متغیر ENRICHMENT_SECTION_LEASES هم همین رفتار را override می‌کند.",
  },
  { key: "discovery.usdPerSearchCredit", section: "discovery", label: "تعرفهٔ دلاری هر اعتبار جست‌وجو", type: "number", default: 0, min: 0, hint: "از قرارداد Serper/SerpAPI/CSE؛ ۰ = نامشخص — سقف دلاری جست‌وجو تضمین نمی‌شود." },
  { key: "discovery.dailySearchUsdCap", section: "discovery", label: "سقف دلاری روزانهٔ جست‌وجوی وب", type: "number", default: 0, min: 0, hint: "نیازمند تعرفهٔ اعتبار؛ ۰ = فقط سقف اعتبار (تعداد) اعمال می‌شود." },
  { key: "discovery.enrichmentMaxUsdPerCandidate", section: "discovery", label: "سقف دلاری تکمیل اطلاعات هر تأمین‌کننده", type: "number", default: 0, min: 0, hint: "۰ = فقط سقف مجوز یکجای همان اجرا؛ مقدار مثبت سقف سخت per-candidate است." },
  { key: "discovery.searchCreditCap", section: "discovery", label: "سقف اعتبار جست‌وجوی وب", type: "number", default: 2000, min: 0, hint: "جمع جست‌وجوهای پولی (Serper/SerpAPI/گوگل) از «شروع شمارش» به بعد؛ وقتی پر شود جست‌وجوی پولی متوقف می‌شود. ۰ = بدون سقف. اعتبار رایگان Serper یک‌باره ۲٬۵۰۰ است." },
  { key: "discovery.searchCreditsFrom", section: "discovery", label: "شروع شمارش اعتبار جست‌وجو (تاریخ)", type: "string", default: "", hint: "بعد از شارژ یا شروع ماه پلن، با دکمهٔ «شمارش از نو» در کارت مصرف روی امروز می‌رود. خالی = از ابتدا." },
  { key: "discovery.googleCx", section: "discovery", label: "شناسهٔ موتور جست‌وجو (cx)", type: "string", default: "", hint: "فقط برای Google Programmable Search؛ موتور را روی «کل وب» تنظیم کنید." },
  {
    key: "discovery.mode", section: "discovery", label: "روش کشف از وب", type: "select", default: "builtin",
    hint: "«ایجنت کاربر»: دکمهٔ کشف یک وظیفه می‌سازد و ایجنت شما (Claude/ChatGPT/Gemini) از طریق MCP جست‌وجو و کاندید ثبت می‌کند؛ نیازی به OpenRouter نیست.",
    options: [
      { value: "builtin", label: "خودکار روی سرور", description: "سیستم خودش از منبع‌های فعال (ترب، ایمالز، گوگل و …) می‌گردد و چند دقیقه بعد نتیجه در صف تأیید است. کاری از کارشناس نمی‌خواهد." },
      { value: "agent", label: "ایجنت کاربر از طریق MCP", description: "دکمهٔ کشف فقط یک وظیفه می‌سازد؛ دستیار هوش مصنوعی خود شما (Claude، ChatGPT یا Gemini متصل به MCP) جست‌وجو را انجام می‌دهد. نیازی به مدل روی سرور نیست." },
    ],
  },
  {
    key: "reach.enabled", section: "discovery", label: "ابزار وب با agent-reach", type: "boolean", default: false,
    hint: "جست‌وجو (Exa) و خواندن صفحه (Jina) برای ابزارهای web_search/web_read و کشف خودکار. آدرس‌ها و عبارت‌های جست‌وجو به این سرویس‌های خارجی فرستاده می‌شود.",
  },
  { key: "discovery.extraSearchUrl", section: "discovery", label: "منبع سفارشی (اختیاری)", type: "url", default: "", hint: "آدرس صفحهٔ نتایج هر سایت با {q}؛ دامنه‌های بیرونی لینک‌ها کاندید می‌شوند. خالی = غیرفعال." },
  { key: "discovery.enrichTop", section: "discovery", label: "تحقیق تماس و معرفی پس از کشف", type: "number", default: 0, min: 0, hint: "هر مقدار بزرگ‌تر از ۰ یعنی فعال: برای همهٔ نتایج ذخیره‌شدهٔ همان اجرا (تا «تعداد نتیجه» همان کشف) قبل از اتمام، تماس و معرفی تکمیل می‌شود. ۰ = خاموش." },
  { key: "discovery.savePartialOnDeadline", section: "discovery", label: "ذخیرهٔ نتایج هنگام اتمام زمان کشف", type: "boolean", default: true, hint: "اگر کشف به مهلت ۸ دقیقه خورد ولی کاندیدهای امتیازدار آماده بودند، همان‌ها ذخیره می‌شوند (با هشدار در لاگ)." },
  { key: "discovery.expandSavedBuyQuery", section: "discovery", label: "تنوع عبارت وقتی فقط «خرید …» ذخیره شده", type: "boolean", default: false, hint: "بدون تغییر مدل ساخت عبارت: عبارات مکمل از عنوان/محصول به همان عبارت اصلی اضافه می‌شوند." },
  { key: "discovery.enhancedAiSearchPrompt", section: "discovery", label: "پرامپت بهبودیافتهٔ جست‌وجوی هوشمند (فاز ۲)", type: "boolean", default: false, hint: "استراتژی نیاز-aware و تأکید بر ارتباط و شواهد؛ بدون تغییر مدل. خاموش = همان رفتار قبل از فاز ۲." },
  { key: "discovery.needAwareQueries", section: "discovery", label: "عبارات مکمل بر اساس نوع نیاز", type: "boolean", default: false, hint: "۱–۲ عبارت مکمل (تولید/عمده/سازمانی/خدمات) به انتهای عبارت‌های فعلی اضافه می‌شود؛ عبارت کاربر دست نخورده می‌ماند." },
  { key: "discovery.defaultQueryCount", section: "discovery", label: "تعداد پیش‌فرض عبارت‌های جست‌وجو", type: "number", default: 7, min: 3, max: 15, hint: "تعداد عبارتی که مدل در اولین پیشنهاد (یا تکمیل) می‌سازد؛ سقف ذخیرهٔ کاربر تا ۳۰ عبارت است." },
  { key: "discovery.aiCostEstimate", section: "discovery", label: "برآورد هزینهٔ کشف با مدل AI", type: "boolean", default: true, hint: "در مودال تأیید هزینه، جمع را با مدل سبک از روی مانیفست کار همان اجرا تنظیم می‌کند؛ خاموش = فقط فرمول Serper/توکن." },
  { key: "discovery.enhancedQueryGen", section: "discovery", label: "ساخت عبارت هوشمند بهبودیافته", type: "boolean", default: false, hint: "فقط وقتی عبارت ذخیره نشده؛ پرامپت query_gen با حفظ برند/مدل/موقعیت." },
  { key: "discovery.supplierDataLabels", section: "discovery", label: "برچسب منبع دادهٔ کاندید (فاز ۳)", type: "boolean", default: false, hint: "شاهد وب، متن سایت، تحقیق شرکت و استنباط مدل در کارت کاندید جدا نمایش داده می‌شود." },
  { key: "discovery.supplierEvidenceCheck", section: "discovery", label: "اعتبارسنجی نرم شواهد تأمین‌کننده (فاز ۳)", type: "boolean", default: false, hint: "بررسی ارتباط با نیاز از دادهٔ موجود؛ فقط بازارچه حذف سخت می‌شود، نه سایت موقتاً در دسترس." },
  { key: "discovery.prioritizeEnrichWeak", section: "discovery", label: "اولویت خواندن سایت و تحقیق برای شواهد ضعیف (فاز ۳)", type: "boolean", default: false, hint: "کاندیدهای با شاهد کمتر زودتر در سقف enrichTop و خواندن سایت قرار می‌گیرند؛ ترتیب امتیازدهی هوشمند از پیش‌رتبه جدا مانده است." },
  { key: "discovery.rankIncludeSiteInTextMatch", section: "discovery", label: "شباهت متنی با متن مرتبط سایت (فاز ۴)", type: "boolean", default: false, hint: "فقط وقتی کلیدواژهٔ نیاز در متن صفحهٔ اصلی دیده شود در تطابق متنی می‌آید؛ بدون تغییر وزن معیارها." },
  { key: "discovery.rankTieBreakers", section: "discovery", label: "مرتب‌سازی ثانویه برای امتیاز مساوی (فاز ۴)", type: "boolean", default: false, hint: "برای score یکسان: اعتماد، شواهد فاز ۳، شباهت متنی، رتبهٔ گوگل، تعداد منبع، دامنه." },
  { key: "discovery.offpageWorkers", section: "discovery", label: "تعداد بررسی هم‌زمان دامنه‌های خارجی", type: "number", default: 8, min: 1, max: 16 },
  { key: "discovery.offpagePages", section: "discovery", label: "حداکثر صفحهٔ رسانه برای هر سایت", type: "number", default: 20, min: 8, max: 50 },
  { key: "discovery.offpageDeepPages", section: "discovery", label: "حداکثر صفحه در بررسی عمیق دستی", type: "number", default: 50, min: 20, max: 100 },
  { key: "discovery.offpageCacheDays", section: "discovery", label: "اعتبار بررسی دارای شاهد (روز)", type: "number", default: 14, min: 1, max: 90 },
  { key: "discovery.offpageEmptyDays", section: "discovery", label: "اعتبار بررسی بدون شاهد (روز)", type: "number", default: 3, min: 1, max: 14 },
  { key: "discovery.seoPhase5", section: "discovery", label: "تحلیل تکمیلی در مسیرهای قدیمی (کشف هوشمند همیشه فعال است)", type: "boolean", default: false, hint: "جست‌وجوی سریالی، کش خطای موقت، لینک/رپورتاژ دقیق‌تر، نمونهٔ رسانه و تفکیک شواهد مستند از استنباط؛ بدون تغییر وزن امتیاز." },
  { key: "discovery.seoInsightsPhase1", section: "discovery", label: "تحلیل تکمیلی سئو در کشف (فاز ۱)", type: "boolean", default: false, hint: "برای کاندیدهای منتخب: سئوی داخلی/تکنیکال از HTML، موقعیت مشاهده‌شده در گوگل، نمایش بک‌لینک و ابزارها؛ بدون تغییر امتیاز." },
  { key: "discovery.seoInsightsPhase2", section: "discovery", label: "امتیازدهی سئو و فرصت فروش (فاز ۲)", type: "boolean", default: false, hint: "سلامت سئو، فرصت فروش، پوشش تحلیل و صلاحیت تهاتر مستقل از امتیاز تطابق نیاز؛ نمایش و مرتب‌سازی اختیاری." },
  { key: "discovery.scoringEngineV3", section: "discovery", label: "موتور امتیازدهی v3 (فاز ۳B)", type: "boolean", default: false, hint: "خانواده‌های مستقل Need Fit / SEO / Sales با coverage و confidence جدا؛ رتبه‌بندی عملیاتی legacy حفظ می‌شود تا تأیید کامل." },
  { key: "discovery.seoInsightsPhase3", section: "discovery", label: "پیشنهاد هوشمند فروش (فاز ۳)", type: "boolean", default: false, hint: "تشخیص نیاز سئو و پیشنهاد خدمت/متن مذاکره بر اساس قواعد قطعی؛ بدون تغییر امتیاز یا تهاتر." },
  {
    key: "discovery.seoDiscoveryScoreWeights",
    section: "discovery",
    label: "وزن معیارهای امتیاز سئو/فرصت فروش (JSON)",
    type: "string",
    default: "{\"seoHealth\":{\"internal\":0.25,\"technical\":0.25,\"external\":0.25,\"google\":0.25},\"salesOpportunity\":{\"needFit\":0.3,\"commercial\":0.25,\"tribuneServiceGap\":0.25,\"purchaseContext\":0.2}}",
    hint: "وزن‌های نسبی فاز ۲؛ در زمان امتیازدهی snapshot می‌شود تا «چرا این امتیاز؟» با نتایج ذخیره‌شده بماند.",
  },
  { key: "discovery.barterEligibilityRules", section: "discovery", label: "قوانین صلاحیت تهاتر (JSON)", type: "string", default: "[]", hint: "آرایهٔ JSON از قواعد مالی/خرید تا زمان تأیید کسب‌وکار خالی بماند؛ وضعیت تهاتر «نامشخص» می‌ماند." },
  { key: "seo.insightsTop", section: "discovery", label: "سقف کاندید برای تحلیل تکمیلی سئو", type: "number", default: 5, min: 0, max: 20, hint: "وقتی «تحلیل تکمیلی سئو» روشن است، حداکثر این تعداد از کاندیدهای برتر (بعد از خواندن سایت) بررسی می‌شود. ۰ = خاموش حتی با پرچم فاز ۱." },
  { key: "seo.insightsBudgetSec", section: "discovery", label: "بودجهٔ زمانی مرحلهٔ تحلیل سئو (ثانیه)", type: "number", default: 60, min: 15, max: 180, hint: "سقف زمانی کل تحلیل تکمیلی در یک کشف؛ پس از آن بقیهٔ کاندیدها «بررسی نشد» می‌مانند." },
  { key: "seo.pageSpeedReady", section: "discovery", label: "آمادگی اتصال PageSpeed (فاز بعد)", type: "boolean", default: false, hint: "فقط در UI تحلیل سئو نشان می‌دهد اتصال اختیاری PageSpeed آماده است؛ هیچ درخواست خارجی در این فاز اجرا نمی‌شود." },
  { key: "seo.technicalEnhance", section: "discovery", label: "تحلیل تکمیلی سئوی تکنیکال", type: "boolean", default: false, hint: "ریدایرکت، HTTPS نهایی، canonical چندگانه، دادهٔ ساختاریافته و robots برای خزندهٔ تریبون؛ ابتدا robots خوانده می‌شود تا درخواست غیرمجاز نشود. بدون API خارجی و بدون تغییر امتیاز." },
  { key: "seo.multiPageOnPage", section: "discovery", label: "ممیزی On-page چندصفحه‌ای (حرفه‌ای)", type: "boolean", default: false, hint: "۵ تا ۸ صفحهٔ مهم هر دامنه از sitemap و لینک داخلی؛ HTML مشترک با تکنیکال/تماس. بدون تغییر امتیاز." },
  { key: "discovery.professionalMultiPageMax", section: "discovery", label: "سقف صفحه On-page (حرفه‌ای)", type: "number", default: 8, min: 1, max: 12, hint: "۰ = پیش‌فرض حالت (۸)." },
  { key: "discovery.professionalOffpageInitial", section: "discovery", label: "جست‌وجوی اولیه Off-page", type: "number", default: 3, min: 0, max: 8 },
  { key: "discovery.professionalOffpageAdaptiveExtra", section: "discovery", label: "جست‌وجوی تکمیلی Off-page", type: "number", default: 4, min: 0, max: 8 },
  { key: "discovery.professionalGoogleKeywords", section: "discovery", label: "سقف عبارت Google visibility", type: "number", default: 5, min: 0, max: 8 },
  { key: "discovery.professionalInsightsCap", section: "discovery", label: "سقف admin تحلیل تکمیلی (۰=maxResults)", type: "number", default: 0, min: 0, max: 60 },
  { key: "discovery.professionalSeoCheckTop", section: "discovery", label: "سقف admin بک‌لینک (۰=پیش‌فرض حالت)", type: "number", default: 0, min: 0, max: 40 },
  { key: "discovery.professionalInsightsBudgetSec", section: "discovery", label: "بودجهٔ زمانی insights حرفه‌ای (ثانیه)", type: "number", default: 120, min: 30, max: 300 },
  { key: "seo.brokenLinkCheck", section: "discovery", label: "بررسی سبک لینک داخلی خراب (دستی)", type: "boolean", default: false, hint: "نمایش و اجرای دستی از جزئیات کشف؛ حداکثر ۵ لینک از صفحهٔ اصلی، ~۱۰ثانیه، کش ۷روزه؛ بدون اتصال به کشف و بدون تغییر امتیاز." },
  { key: "seo.openPageScoreEnabled", section: "discovery", label: "اعتبار دامنه OpenPageScore (دستی)", type: "boolean", default: false, hint: "نمایش و تحلیل تکمیلی دستی از گراف Common Crawl؛ بدون اتصال به کشف و بدون تغییر امتیاز." },
  { key: "seo.openPageRankKey", section: "discovery", label: "کلید OpenPageRank", type: "secret", default: null, hint: "برای امتیاز اعتبار دامنه در تحلیل Off-page. پس از ذخیره، مقدار کلید نشان داده نمی‌شود. بدون کلید فقط لینک‌های پیداشده از وب شمرده می‌شود." },
  { key: "seo.ahrefsApiKey", section: "discovery", label: "کلید Ahrefs API (DR رایگان)", type: "secret", default: null, hint: "فقط برای endpoint رایگان Domain Rating؛ در مرکز ابزار سئو مدیریت می‌شود." },
  { key: "seo.pageSpeedApiKey", section: "discovery", label: "کلید Google PageSpeed Insights", type: "secret", default: null, hint: "برای PSI و Lighthouse در مرکز ابزار سئو." },
  { key: "seo.cruxApiKey", section: "discovery", label: "کلید Google CrUX", type: "secret", default: null, hint: "دادهٔ میدانی Core Web Vitals؛ اختیاری." },
  {
    key: "seo.toolRegistry",
    section: "discovery",
    label: "رجیستری ابزار سئو (JSON)",
    type: "string",
    default: "",
    hint: "از بخش «مدیریت ابزارهای سئو» ویرایش می‌شود؛ خالی = پیش‌فرض سازگار با کشف فعلی.",
  },
  { key: "seo.checkTop", section: "discovery", label: "فعال‌سازی بررسی بک‌لینک/رپورتاژ", type: "number", default: 10, min: 0, hint: "این محدودیت فقط برای مسیرهای قدیمی است. کشف هوشمند تمام سایت‌های تازه را مستقل از این عدد بررسی می‌کند." },
  { key: "ai.openrouterApiKey", section: "ai", label: "کلید API اوپن‌روتر", type: "secret", default: null, hint: "حساب را تریبون شارژ می‌کند." },
  { key: "ai.model", section: "ai", label: "مدل", type: "string", default: "", hint: "شناسهٔ مدل در OpenRouter؛ بدون مدل و کلید، امتیاز هوش مصنوعی خاموش است." },
  { key: "ai.fallbackModel", section: "ai", label: "مدل پشتیبان", type: "string", default: "", hint: "اگر مدل اصلی خطا بدهد یا در دسترس نباشد، OpenRouter خودش این مدل را امتحان می‌کند. خالی = بدون پشتیبان." },
  { key: "ai.queryModel", section: "ai", label: "مدل کارهای سبک", type: "string", default: "openai/gpt-5.6-luna", hint: "مدل کارهای متنی سبک: عبارت‌های جست‌وجو و سوال‌های روشن‌ساز کشف، پیشنهاد محصول برای تأمین‌کننده و تحقیق دربارهٔ شرکت. خالی کردنش یعنی همان «مدل» اصلی. جست‌وجوی فروشگاه و امتیازدهی هوشمند مدل‌های جدای خودشان را دارند (سفارشی‌سازی کشف و «مدل» اصلی)." },
  { key: "ai.suggestModel", section: "ai", label: "مدل پیشنهاد هوشمند نیاز", type: "string", default: "deepseek/deepseek-v4.1-flash", hint: "مدل ارزان و سریع برای دکمهٔ «پیشنهاد هوشمند» در فرم ثبت نیاز (انتخاب محصول و دسته از کاتالوگ). خالی کردنش یعنی «مدل کارهای سبک»." },
  { key: "ai.relayUrl", section: "ai", label: "آدرس رلهٔ خارج از ایران", type: "url", default: "", hint: "خالی یعنی اتصال مستقیم" },
  { key: "ai.dailyCostCapUsd", section: "ai", label: "سقف هزینهٔ روزانه (دلار)", type: "number", default: 5, min: 0 },
  { key: "mcp.enabled", section: "mcp", label: "اتصال MCP و توکن‌های API فعال باشد", type: "boolean", default: false, hint: "تا وقتی خاموش است، هیچ توکنی پذیرفته نمی‌شود." },
  { key: "app.publicUrl", section: "mcp", label: "آدرس عمومی سامانه (HTTPS)", type: "url", default: "", hint: "برای ساخت آدرس MCP و OAuth؛ مثلاً https://triboon.example.ir" },
  { key: "crm.enabled", section: "crm", label: "اتصال فعال باشد", type: "boolean", default: false, hint: "تا گرفتن دسترسی API خاموش بماند." },
  { key: "crm.liveHttpEnabled", section: "crm", label: "فراخوانی HTTP زنده (پس از قرارداد API)", type: "boolean", default: false, hint: "پیش‌فرض خاموش؛ فقط بعد از تأیید مستندات API شرکت روشن شود." },
  { key: "crm.baseUrl", section: "crm", label: "آدرس API", type: "url", default: "" },
  { key: "crm.cacheTtlMinutes", section: "crm", label: "کش پاسخ CRM (دقیقه)", type: "number", default: 60, min: 5, max: 1440 },
  { key: "crm.apiToken", section: "crm", label: "توکن API", type: "secret", default: null },
];

export const settingByKey = (key: string) => SETTINGS.find((s) => s.key === key);

/** مقدار ورودی را با نوع تنظیم تطبیق می‌دهد؛ پیام خطای فارسی یا مقدار نرمال‌شده. */
export function validateSettingValue(def: SettingDef, value: unknown): { ok: true; value: string | number | boolean | null } | { ok: false; error: string } {
  switch (def.type) {
    case "number": {
      if (typeof value !== "number" || !Number.isFinite(value)) return { ok: false, error: "عدد معتبر وارد کنید" };
      if (def.min !== undefined && value < def.min) return { ok: false, error: `حداقل ${def.min}` };
      if (def.max !== undefined && value > def.max) return { ok: false, error: `حداکثر ${def.max}` };
      return { ok: true, value };
    }
    case "boolean":
      return typeof value === "boolean" ? { ok: true, value } : { ok: false, error: "مقدار نامعتبر" };
    case "select":
      return typeof value === "string" && def.options?.some((o) => o.value === value)
        ? { ok: true, value } : { ok: false, error: "گزینهٔ نامعتبر" };
    case "url": {
      if (typeof value !== "string") return { ok: false, error: "مقدار نامعتبر" };
      const v = value.trim();
      if (!v) return { ok: true, value: "" };
      try {
        const u = new URL(v);
        if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error();
        return { ok: true, value: v };
      } catch {
        return { ok: false, error: "آدرس معتبر (http/https) وارد کنید" };
      }
    }
    case "string":
      return typeof value === "string" ? { ok: true, value: value.trim() } : { ok: false, error: "مقدار نامعتبر" };
    case "secret":
      // null یعنی پاک کردن
      if (value === null) return { ok: true, value: null };
      return typeof value === "string" && value.trim().length > 0
        ? { ok: true, value: value.trim() } : { ok: false, error: "مقدار را وارد کنید" };
  }
}
