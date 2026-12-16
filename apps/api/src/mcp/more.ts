import { z } from "zod";
import { ROLES } from "@triboon/shared";
import type { Client } from "./dispatch";
import type { ToolDef } from "./tools";

const uuid = (what: string) => z.string().uuid().describe(`${what} (UUID)`);
const confirm = { confirm_token: z.string().optional().describe("فقط بعد از دریافت confirmation_required و تأیید کاربر پر شود") };
const READ = { readOnly: true } as const;
const nameOf = async (call: Client, path: string, pick: (d: any) => string | undefined) => {
  const r = await call("GET", path);
  return r.status === 200 ? pick(r.data) ?? "نامشخص" : "نامشخص";
};
const rest = <T extends Record<string, unknown>>(drop: string[]) => (a: T) => Object.fromEntries(Object.entries(a).filter(([k]) => !drop.includes(k)));

/** ابزارهای تکمیلی MCP: مخاطب، حساب فی‌مابین، پایپ‌لاین، کاربران، هوش مصنوعی و کشف. همه از همان API پنل می‌گذرند (RBAC و audit یکسان). */
export const moreTools: ToolDef[] = [
  /* ---------- مخاطب تأمین‌کننده ---------- */
  {
    name: "add_supplier_contact", title: "افزودن مخاطب به تأمین‌کننده", description: "مخاطب تازه با نام، نقش و شماره (موبایل/ثابت)؛ شمارهٔ تکراری رد می‌شود.",
    shape: {
      supplierId: uuid("تأمین‌کننده"), name: z.string().max(80).optional(), phone: z.string().max(40).optional(),
      role: z.string().max(60).optional(), phoneExtension: z.string().max(12).optional(), attnName: z.string().max(80).optional(),
    },
    perm: "pipeline.work", method: "POST", path: (a) => `/api/suppliers/${a.supplierId}/contacts`, body: rest(["supplierId"]),
  },
  {
    name: "update_supplier_contact", title: "ویرایش مخاطب", description: "نام، نقش یا شمارهٔ یک مخاطب (null = پاک کردن).",
    shape: {
      supplierId: uuid("تأمین‌کننده"), contactId: uuid("مخاطب"), name: z.string().max(80).nullable().optional(),
      phone: z.string().max(40).nullable().optional(), role: z.string().max(60).nullable().optional(),
      phoneExtension: z.string().max(12).nullable().optional(), attnName: z.string().max(80).nullable().optional(),
    },
    perm: "pipeline.work", method: "PATCH", path: (a) => `/api/suppliers/${a.supplierId}/contacts/${a.contactId}`, body: rest(["supplierId", "contactId"]),
  },
  {
    name: "delete_supplier", title: "حذف تأمین‌کننده", description: "تأمین‌کننده‌ای را که هیچ سابقه‌ای ندارد (بدون سرنخ، تماس، توافق و حساب) حذف می‌کند؛ مخاطب‌ها و برچسب محصولش هم می‌روند. اگر سابقه دارد ۴۰۹ می‌دهد (برای تکراری‌ها merge_suppliers). برگشت‌ناپذیر و پرریسک.",
    shape: { supplierId: uuid("تأمین‌کننده"), ...confirm },
    perm: "accounts.admin", destructive: true, method: "DELETE", path: (a) => `/api/suppliers/${a.supplierId}`,
    risk: async (a, call) => `حذف دائمی تأمین‌کنندهٔ «${await nameOf(call, `/api/suppliers/${a.supplierId}`, (d) => d.name)}» (${a.supplierId}) با مخاطب‌ها و برچسب‌هایش؛ برگشت‌ناپذیر`,
  },
  {
    name: "merge_suppliers", title: "ادغام تأمین‌کنندهٔ تکراری", description: "رکورد تکراری (sourceId) را در رکورد اصلی (intoId) ادغام می‌کند: مخاطب، سرنخ، تماس، توافق، حساب، محصول، سابقهٔ پارتنر و پرچم‌ها به intoId می‌روند و sourceId حذف می‌شود. intoId را رکوردی بگیرید که تاریخچهٔ بیشتر دارد. اگر هر دو برای یک نیاز سرنخ دارند ۴۰۹ می‌دهد. برگشت‌ناپذیر و پرریسک.",
    shape: { sourceId: uuid("رکورد تکراری (حذف می‌شود)"), intoId: uuid("رکورد اصلی (می‌ماند)"), ...confirm },
    perm: "accounts.admin", destructive: true, method: "POST", path: (a) => `/api/suppliers/${a.sourceId}/merge`, body: (a) => ({ intoId: a.intoId }),
    risk: async (a, call) => `ادغام «${await nameOf(call, `/api/suppliers/${a.sourceId}`, (d) => d.name)}» (${a.sourceId}) در «${await nameOf(call, `/api/suppliers/${a.intoId}`, (d) => d.name)}» (${a.intoId}) و حذف رکورد اول؛ برگشت‌ناپذیر`,
  },
  {
    name: "delete_supplier_contact", title: "حذف مخاطب", description: "مخاطب حذف می‌شود. پرریسک.", shape: { supplierId: uuid("تأمین‌کننده"), contactId: uuid("مخاطب"), ...confirm },
    perm: "pipeline.work", destructive: true, method: "DELETE", path: (a) => `/api/suppliers/${a.supplierId}/contacts/${a.contactId}`,
    risk: async (a, call) => `حذف مخاطب «${await nameOf(call, `/api/suppliers/${a.supplierId}`, (d) => d.contacts?.find((x: any) => x.id === a.contactId)?.name ?? d.contacts?.find((x: any) => x.id === a.contactId)?.phone)}» از «${await nameOf(call, `/api/suppliers/${a.supplierId}`, (d) => d.name)}»`,
  },

  /* ---------- حساب فی‌مابین: تکمیل ---------- */
  {
    name: "update_facility", title: "ویرایش تعهد", description: "عنوان، نوع دارایی، مبنا، شاهد، تاریخ‌ها، شرکت‌های ذی‌نفع و یادداشت داخلی (مبلغ را فقط change_facility_amount عوض می‌کند).",
    shape: { facilityId: uuid("تعهد"), title: z.string().min(2).max(150).optional(), assetKind: z.string().optional(), basis: z.string().optional(), evidence: z.string().max(2000).nullable().optional(), evidenceUrl: z.string().url().nullable().optional(), validFrom: z.string().nullable().optional(), validUntil: z.string().nullable().optional(), orgIds: z.array(z.number().int()).max(10).optional(), internalNote: z.string().max(2000).nullable().optional() },
    perm: "accounts.manage", method: "PUT", path: (a) => `/api/accounts/facilities/${a.facilityId}`, body: rest(["facilityId"]),
  },
  {
    name: "change_facility_amount", title: "تغییر مبلغ تعهد", description: "مبلغ جدید تعهد (تومان) با دلیل؛ در تاریخچه می‌ماند. فقط مدیر. پرریسک.",
    shape: { facilityId: uuid("تعهد"), amount: z.number().int().positive(), reason: z.string().min(3).max(300), ...confirm },
    perm: "accounts.admin", method: "POST", path: (a) => `/api/accounts/facilities/${a.facilityId}/amount`, body: (a) => ({ amount: a.amount, reason: a.reason }),
    risk: (a) => `تغییر مبلغ تعهد ${a.facilityId} به ${a.amount.toLocaleString("en")} تومان؛ دلیل: ${a.reason}`,
  },
  {
    name: "cancel_facility", title: "لغو تعهد", description: "تعهد لغو می‌شود (اشتباه ثبت شده). فقط مدیر. پرریسک.", shape: { facilityId: uuid("تعهد"), reason: z.string().min(3).max(300), ...confirm },
    perm: "accounts.admin", destructive: true, method: "POST", path: (a) => `/api/accounts/facilities/${a.facilityId}/cancel`, body: (a) => ({ reason: a.reason }),
    risk: (a) => `لغو تعهد ${a.facilityId}؛ دلیل: ${a.reason}`,
  },
  {
    name: "reopen_facility", title: "بازکردن دوبارهٔ تعهد", description: "تعهد بسته‌شده دوباره باز می‌شود. فقط مدیر. پرریسک.", shape: { facilityId: uuid("تعهد"), ...confirm },
    perm: "accounts.admin", method: "POST", path: (a) => `/api/accounts/facilities/${a.facilityId}/reopen`, body: () => ({}),
    risk: (a) => `باز کردن دوبارهٔ تعهد ${a.facilityId}`,
  },
  { name: "list_account_comments", title: "گفتگوهای حساب", description: "گفتگوها و اعتراض‌های یک طرف‌حساب.", shape: { supplierId: uuid("طرف‌حساب") }, ...READ, perm: "accounts.view", method: "GET", path: (a) => `/api/accounts/${a.supplierId}/comments` },
  {
    name: "add_account_comment", title: "ثبت گفتگو روی حساب", description: "پیام روی حساب، تعهد یا ردیف. isPublic=true یعنی طرف‌حساب هم می‌بیند.",
    shape: { supplierId: uuid("طرف‌حساب"), body: z.string().min(1).max(1000), facilityId: z.string().uuid().nullable().optional(), entryId: z.string().uuid().nullable().optional(), isPublic: z.boolean().optional() },
    perm: "accounts.manage", method: "POST", path: (a) => `/api/accounts/${a.supplierId}/comments`, body: rest(["supplierId"]),
  },
  { name: "resolve_account_comment", title: "بستن اعتراض", description: "گفتگو یا اعتراض را رسیدگی‌شده علامت می‌زند.", shape: { commentId: z.number().int() }, perm: "accounts.manage", method: "POST", path: (a) => `/api/accounts/comments/${a.commentId}/resolve`, body: () => ({}) },
  { name: "list_account_links", title: "لینک‌های اشتراک حساب", description: "لینک‌های اشتراک یک طرف‌حساب (بدون توکن؛ فقط وضعیت، انقضا و تعداد بازدید). فقط مدیر.", shape: { supplierId: uuid("طرف‌حساب") }, ...READ, perm: "accounts.admin", method: "GET", path: (a) => `/api/accounts/${a.supplierId}/links` },

  /* ---------- امتیازدهی، تسویه، نیاز ---------- */
  { name: "get_scoring_profile", title: "یک پروفایل امتیازدهی", description: "پروفایل کامل با معیارها و تنظیمات.", shape: { profileId: z.number().int() }, ...READ, perm: "pipeline.work", method: "GET", path: (a) => `/api/scoring/profiles/${a.profileId}` },
  { name: "duplicate_scoring_profile", title: "کپی پروفایل امتیازدهی", description: "از یک پروفایل نسخهٔ تازه می‌سازد تا آزادانه ویرایش شود.", shape: { profileId: z.number().int() }, perm: "discovery.configure", method: "POST", path: (a) => `/api/scoring/profiles/${a.profileId}/duplicate`, body: () => ({}) },
  { name: "add_settlement_note", title: "یادداشت روی تسویه", description: "یادداشت در تاریخچهٔ تسویهٔ پیش‌نویس.", shape: { settlementId: z.number().int(), body: z.string().min(2).max(1000) }, perm: "commissions.manage", method: "POST", path: (a) => `/api/settlements/${a.settlementId}/notes`, body: (a) => ({ body: a.body }) },
  { name: "get_request_counts", title: "شمار نیازها", description: "شمار نیازهای باز، بدون مسئول و مال من.", shape: {}, ...READ, method: "GET", path: () => "/api/requests/counts" },
  {
    name: "delete_request_attachment", title: "حذف پیوست نیاز", description: "پیوست نیاز حذف می‌شود. پرریسک.", shape: { requestId: z.number().int(), attachmentId: z.number().int(), ...confirm },
    perm: "requests.create", destructive: true, method: "DELETE", path: (a) => `/api/requests/${a.requestId}/attachments/${a.attachmentId}`, risk: (a) => `حذف پیوست ${a.attachmentId} از نیاز ${a.requestId}`,
  },

  /* ---------- سرنخ ---------- */
  {
    name: "search_leads", title: "جست‌وجوی سرنخ‌ها", description: "فهرست سرنخ‌ها با فیلتر مرحله، کارشناس، نیاز، عقب‌افتاده (overdue) و نام/دامنهٔ تأمین‌کننده؛ ۵۰ مورد در هر صفحه. get_board فقط نمونه می‌دهد؛ برای کار روی همهٔ سرنخ‌ها این را بخوانید.",
    shape: { stage: z.enum(["new", "queued", "contacted", "negotiating", "meeting", "draft", "won", "lost"]).optional().describe("new قدیمی است و queued حساب می‌شود"), ownerId: uuid("کارشناس").optional(), requestId: z.number().int().optional(), overdue: z.boolean().optional(), q: z.string().optional(), page: z.number().int().min(1).optional() },
    ...READ, perm: "pipeline.work", method: "GET", path: () => "/api/leads", query: (a) => ({ ...a, overdue: a.overdue ? "1" : undefined }),
  },
  {
    name: "move_leads", title: "جابه‌جایی دستهٔ سرنخ‌ها", description: "مرحله یا مالک چند سرنخ را با هم عوض می‌کند (حداکثر ۵۰؛ «won» فقط با create_deal). همیشه تأیید می‌گیرد. اگر بعضی رد شوند نتیجهٔ تک‌تک برمی‌گردد.",
    shape: { leadIds: z.array(z.string().uuid()).min(1).max(50), stage: z.enum(["new", "queued", "contacted", "negotiating", "meeting", "draft", "lost"]).optional().describe("new قدیمی است و queued حساب می‌شود"), loseReason: z.string().optional(), ownerId: uuid("کارشناس").optional(), ...confirm },
    perm: "pipeline.work",
    risk: (a) => `جابه‌جایی ${a.leadIds.length} سرنخ${a.stage ? ` به مرحلهٔ «${a.stage}»${a.stage === "lost" ? ` (دلیل: ${a.loseReason ?? "—"})` : ""}` : ""}${a.ownerId ? " و تغییر کارشناس" : ""}`,
    run: async (a, call) => {
      if (!a.stage && !a.ownerId) return { status: 400, data: { error: "stage یا ownerId لازم است" } };
      const results: { leadId: string; ok: boolean; error?: string }[] = [];
      for (const leadId of a.leadIds as string[]) {
        const r = await call("PATCH", `/api/leads/${leadId}`, { body: { stage: a.stage, loseReason: a.loseReason, ownerId: a.ownerId } });
        results.push(r.status < 400 ? { leadId, ok: true } : { leadId, ok: false, error: r.data?.error ?? String(r.status) });
      }
      return { status: 200, data: { moved: results.filter((x) => x.ok).length, failed: results.filter((x) => !x.ok), total: results.length } };
    },
  },

  {
    name: "archive_stale_leads", title: "بایگانی سرنخ‌های قدیمی", description: "سرنخ‌های فعالِ قدیمی (ساخته‌شده پیش از days روز و بدون تماس، یادداشت، رویداد یا جلسه در این مدت) را از پایپ‌لاین، داشبورد و صف تماس بیرون می‌برد و پیگیری‌شان را پاک می‌کند؛ خود سرنخ و تأمین‌کننده می‌مانند. فقط ادمین. پیش‌فرض dryRun=true فقط می‌شمارد؛ اجرای واقعی (dryRun=false) تأیید می‌گیرد. leadIds سرنخ‌های مشخص را بدون شرط فعالیت بایگانی می‌کند؛ leadIds:[] هیچ کاری نمی‌کند.",
    shape: { dryRun: z.boolean().optional().describe("پیش‌فرض true: فقط شمارش"), days: z.number().int().min(1).max(365).optional().describe("پیش‌فرض ۷"), leadIds: z.array(z.string().uuid()).max(200).optional(), ...confirm },
    perm: "settings.manage", method: "POST", path: () => "/api/leads/archive-stale",
    body: (a) => ({ dryRun: a.dryRun ?? true, days: a.days, leadIds: a.leadIds }),
    risk: (a) => (a.dryRun === false ? `بایگانی واقعی سرنخ‌های فعال${a.leadIds?.length ? ` (${a.leadIds.length} سرنخ مشخص)` : ` قدیمی‌تر از ${a.days ?? 7} روز و بدون فعالیت اخیر`}؛ از پایپ‌لاین و داشبورد بیرون می‌روند و پیگیری‌شان پاک می‌شود` : null),
  },

  /* ---------- کشف ---------- */
  { name: "suggest_search_queries", title: "پیشنهاد عبارت جست‌وجو", description: "از روی عنوان و توضیحات نیاز، عبارت‌های دقیق جست‌وجو پیشنهاد می‌دهد و می‌گوید نیاز مشخص است یا مبهم؛ ذخیره نمی‌کند.", shape: { requestId: z.number().int() }, perm: "pipeline.work", method: "POST", path: (a) => `/api/discovery/${a.requestId}/suggest-queries`, body: () => ({}) },
  { name: "set_search_queries", title: "ثبت عبارت جست‌وجو", description: "عبارت‌های جست‌وجوی کشف را برای یک نیاز ثبت می‌کند (تا ۳۰ عبارت؛ کل فهرست جایگزین می‌شود، [] یعنی ساخت خودکار).", shape: { requestId: z.number().int(), queries: z.array(z.string().max(120)).max(30) }, perm: "pipeline.work", method: "PUT", path: (a) => `/api/discovery/${a.requestId}/queries`, body: (a) => ({ queries: a.queries }) },
  { name: "get_company_profile", title: "معرفی شرکت", description: "معرفی برند، سال و حوزهٔ فعالیت، همهٔ شماره‌ها و ایمیل‌ها، شبکه‌های اجتماعی، آدرس‌ها و منبع‌ها برای یک دامنه؛ null یعنی هنوز تحقیق نشده.", shape: { domain: z.string() }, ...READ, perm: "pipeline.work", method: "GET", path: (a) => `/api/discovery/profile/${encodeURIComponent(a.domain)}` },
  {
    name: "save_company_profile", title: "ثبت معرفی شرکت", description: "معرفی شرکت را که خودتان از سایت و وب تحقیق کرده‌اید (بدون مدل زبانی سرور) ذخیره می‌کند؛ جایگزین پروفایل قبلی همان دامنه می‌شود و شماره‌ها به مخاطبان افزوده می‌شوند. فقط واقعیت‌هایی که در منبع دیده‌اید.",
    shape: {
      domain: z.string(), name: z.string().optional(), summary: z.string().min(10).max(1500).describe("درباره شرکت: چه می‌کند و چه محصول/خدمتی دارد، فارسی و کوتاه"), activity: z.string().max(200).optional().describe("حوزهٔ فعالیت در یک عبارت"),
      foundedYear: z.number().int().optional().describe("سال شمسی تأسیس"), phones: z.array(z.string()).optional(), emails: z.array(z.string()).optional(),
      socials: z.array(z.object({ platform: z.string(), url: z.string() })).optional(), addresses: z.array(z.object({ label: z.string().optional(), text: z.string() })).optional(), sources: z.array(z.string()).optional(),
    },
    perm: "pipeline.work", method: "PUT", path: () => "/api/discovery/profile", body: (a) => a,
  },
  { name: "research_company", title: "تحقیق دربارهٔ شرکت", description: "تحقیق در پس‌زمینه از سایت و وب؛ چند دقیقه بعد نتیجه را با get_company_profile بخوانید. شماره‌ها به مخاطبان تأمین‌کننده هم اضافه می‌شوند.", shape: { domain: z.string(), name: z.string().optional() }, perm: "pipeline.work", method: "POST", path: () => "/api/discovery/profile", body: (a) => a },
  { name: "cancel_discovery_task", title: "لغو وظیفهٔ کشف ایجنت", description: "وظیفهٔ منتظر ایجنت را می‌بندد تا دکمهٔ کشف آزاد شود (taskId از list_discovery_tasks).", shape: { taskId: z.number().int() }, perm: "pipeline.work", method: "POST", path: (a) => `/api/discovery/tasks/${a.taskId}/cancel`, body: () => ({}) },
  { name: "list_discovery_jobs", title: "تاریخچهٔ اجراهای کشف", description: "اجراهای کشف یک نیاز (خودکار و ایجنت) با وضعیت و لاگ.", shape: { requestId: z.number().int() }, ...READ, perm: "pipeline.work", method: "GET", path: (a) => `/api/discovery/${a.requestId}/jobs` },

  /* ---------- هوش مصنوعی و یکپارچه‌سازی ---------- */
  { name: "get_ai_usage", title: "مصرف هوش مصنوعی", description: "مدل فعلی، هزینهٔ امروز و سقف روزانه.", shape: {}, ...READ, perm: "settings.view", method: "GET", path: () => "/api/integrations/ai/usage" },
  {
    name: "get_ai_usage_report", title: "گزارش مصرف هوش مصنوعی", description: "هر فراخوانی مدل (زمان، کاربرد، مدل، توکن، هزینهٔ دلاری واقعی از OpenRouter و نیاز مربوط) با جمع و تفکیک روز/مدل/کاربرد. فیلتر: days، purpose (discovery_score، model_compare، test)، model، requestId، page.",
    shape: { days: z.number().int().min(1).max(365).optional(), purpose: z.string().optional(), model: z.string().optional(), requestId: z.number().int().optional(), page: z.number().int().min(1).optional() },
    ...READ, perm: "settings.view", method: "GET", path: () => "/api/integrations/ai/usage/report", query: (a) => a,
  },
  { name: "test_ai", title: "تست اتصال هوش مصنوعی", description: "یک پرسش کوتاه به مدل تنظیم‌شده؛ هزینهٔ ناچیز.", shape: {}, perm: "settings.manage", method: "POST", path: () => "/api/integrations/ai/test", body: () => ({}) },
  {
    name: "compare_ai_models", title: "مقایسهٔ مدل‌های هوش مصنوعی", description: "همان پرسش امتیازدهی را روی کاندیدهای واقعی یک نیاز (که قبلاً کشف شده) با ۱ تا ۵ مدل OpenRouter اجرا می‌کند و هزینه، زمان و میزان هم‌نظری هر مدل با اولی را برمی‌گرداند؛ چیزی ذخیره نمی‌شود. برای انتخاب مدل ارزان و مناسب.",
    shape: { requestId: z.number().int(), models: z.array(z.string()).min(1).max(5).describe("شناسهٔ مدل‌ها مثل deepseek/deepseek-v4.1-flash"), limit: z.number().int().min(3).max(40).optional() },
    perm: "settings.manage", method: "POST", path: () => "/api/integrations/ai/compare", body: (a) => a,
  },
  { name: "get_mail_status", title: "وضعیت ایمیل", description: "SMTP تنظیم شده یا نه (بدون نمایش رمز).", shape: {}, ...READ, perm: "settings.view", method: "GET", path: () => "/api/integrations/mail/status" },
  { name: "test_mail", title: "ایمیل آزمایشی", description: "یک ایمیل آزمایشی به آدرس داده‌شده می‌فرستد. پرریسک چون بیرون می‌فرستد.", shape: { to: z.string().email(), ...confirm }, perm: "settings.manage", method: "POST", path: () => "/api/integrations/mail/test", body: (a) => ({ to: a.to }), risk: (a) => `ارسال ایمیل آزمایشی به ${a.to}` },
  { name: "test_crm", title: "تست اتصال CRM تریبون", description: "اتصال به CRM تریبون را می‌سنجد.", shape: {}, perm: "settings.manage", method: "POST", path: () => "/api/integrations/crm/test", body: () => ({}) },

  /* ---------- کاربران (فقط مدیر؛ بدون رمز و بدون نقش مدیر سیستم) ---------- */
  { name: "list_users", title: "فهرست کاربران", description: "همهٔ کاربران با نقش و وضعیت (بدون رمز).", shape: {}, ...READ, perm: "users.manage", method: "GET", path: () => "/api/users" },
  {
    name: "create_user", title: "ساخت کاربر", description: "کاربر تازه؛ رمز تعیین نمی‌شود و لینک تعیین رمز به ایمیل کاربر می‌رود (ایمیل لازم است). نقش admin از اینجا ممکن نیست. پرریسک.",
    shape: { username: z.string().describe("۳ تا ۳۲ حرف لاتین کوچک، رقم یا . _ -"), name: z.string().min(2).max(80), email: z.string().email(), role: z.enum(ROLES.filter((r) => r !== "admin") as [string, ...string[]]), organizationId: z.number().int().nullable().optional().describe("برای نقش org_member الزامی"), ...confirm },
    perm: "users.manage", method: "POST", path: () => "/api/users", body: rest(["confirm_token"]),
    risk: (a) => `ساخت کاربر «${a.name}» (${a.username}) با نقش ${a.role} و ارسال لینک تعیین رمز به ${a.email}`,
  },
  {
    name: "update_user", title: "ویرایش کاربر", description: "نام، ایمیل، نقش (نه admin)، سازمان یا فعال/غیرفعال. رمز، مدیر سیستم و حساب خودتان از اینجا قابل تغییر نیست. پرریسک.",
    shape: { userId: uuid("کاربر"), name: z.string().min(2).max(80).optional(), email: z.string().email().nullable().optional(), role: z.enum(ROLES.filter((r) => r !== "admin") as [string, ...string[]]).optional(), organizationId: z.number().int().nullable().optional(), isActive: z.boolean().optional(), ...confirm },
    perm: "users.manage", method: "PATCH", path: (a) => `/api/users/${a.userId}`, body: rest(["userId", "confirm_token"]),
    risk: async (a, call) => {
      const who = await nameOf(call, "/api/users", (d) => d.find((u: any) => u.id === a.userId)?.name);
      const parts = [a.role && `نقش ← ${a.role}`, a.isActive !== undefined && (a.isActive ? "فعال شدن" : "غیرفعال شدن"), a.email !== undefined && `ایمیل ← ${a.email ?? "حذف"}`, a.organizationId !== undefined && "تغییر سازمان"].filter(Boolean);
      return a.role || a.isActive !== undefined || a.email !== undefined || a.organizationId !== undefined ? `ویرایش کاربر «${who}»: ${parts.join("، ")}` : null;
    },
  },
  {
    name: "send_password_link", title: "ارسال لینک تعیین رمز", description: "لینک یک‌بارمصرف تعیین رمز را به ایمیل کاربر می‌فرستد (کاربر تازه یا فراموشی رمز). پرریسک چون ایمیل می‌فرستد.", shape: { userId: uuid("کاربر"), ...confirm },
    perm: "users.manage", method: "POST", path: (a) => `/api/users/${a.userId}/send-password-link`, body: () => ({}),
    risk: async (a, call) => `ارسال لینک تعیین رمز به «${await nameOf(call, "/api/users", (d) => d.find((u: any) => u.id === a.userId)?.name)}»`,
  },
];
