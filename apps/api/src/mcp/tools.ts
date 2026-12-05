import { z } from "zod";
import {
  ASSET_KINDS, FACILITY_BASES, FACILITY_DIRECTIONS, CALL_OUTCOMES, CREDIT_KINDS, DEAL_LINE_KINDS, DEAL_LINE_LABELS, LINE_TYPES, LOST_REASONS, PAY_MODES, PRIORITIES, REQUEST_KINDS, REQUEST_STATUSES, STAGES, fmtToman, normalizeDomain,
  type Permission,
} from "@triboon/shared";
import type { AppDeps } from "../context";
import type { ApiResult, Client, Method } from "./dispatch";

/** تعریف یک ابزار MCP: نگاشت به یک درخواست API (یا یک اجرای ترکیبی)، با مجوز لازم و در صورت پرریسک بودن، سازندهٔ خلاصهٔ تأیید. */
export interface ToolDef {
  name: string;
  title: string;
  description: string;
  shape: z.ZodRawShape;
  perm?: Permission;
  readOnly?: boolean;
  destructive?: boolean;
  method?: Method;
  path?: (a: any) => string;
  query?: (a: any) => Record<string, unknown>;
  body?: (a: any) => unknown;
  run?: (a: any, call: Client, ctx: { deps: AppDeps }) => Promise<ApiResult>;
  post?: (data: any, a: any) => unknown;
  /** خلاصهٔ فارسی برای تأیید؛ null یعنی این فراخوانی پرریسک نیست */
  risk?: (a: any, call: Client) => Promise<string | null> | string | null;
}

const uuid = (what: string) => z.string().uuid().describe(`${what} (UUID)`);
const iso = (what: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe(`${what}، میلادی YYYY-MM-DD`);
const period = z.string().regex(/^\d{4}-\d{2}$/).describe("دورهٔ شمسی مثل 1405-05");
const toman = (what: string) => z.number().int().positive().describe(`${what} به تومان (عدد صحیح)`);
const page = z.number().int().min(1).optional().describe("شمارهٔ صفحه");
const confirm = { confirm_token: z.string().optional().describe("فقط بعد از دریافت confirmation_required و تأیید کاربر پر شود") };

const OVERRIDES = z.object({
  weights: z.record(z.string(), z.number().min(0).max(100)).optional().describe("وزن جدید به‌ازای id معیار"),
  disable: z.array(z.string()).optional().describe("id معیارهایی که خاموش شوند"),
  extraKeywords: z.array(z.object({ word: z.string(), weight: z.number().optional(), mode: z.enum(["bonus", "required", "penalty"]).optional() })).optional().describe("کلمهٔ مهم فقط برای همین اجرا"),
  extraQueries: z.array(z.string()).optional().describe("عبارت جست‌وجوی اضافه؛ {product} = نام محصول"),
  sources: z.object({ torob: z.boolean(), emalls: z.boolean(), google: z.boolean(), web: z.boolean(), custom: z.boolean(), ai: z.boolean().describe("جست‌وجوی هوش مصنوعی با وب‌سرچ"), aiModels: z.array(z.string()).max(5).describe("شناسهٔ مدل‌های OpenRouter؛ هر مدل جدا جست‌وجو می‌کند"), webResults: z.number().int().min(5).max(30).describe("تعداد نتایج وب‌سرچ برای هر عبارت (پیش‌فرض ۸)") }).partial().optional(),
  minScore: z.number().min(0).max(100).optional(), excludeDomains: z.array(z.string()).optional(), fetchSites: z.boolean().optional(),
}).describe("تغییرات فقط برای همین اجرا روی پروفایل");

const PAYER = z.enum(["triboon", "kousha"]);
const dealLine = z.object({
  kind: z.enum(DEAL_LINE_KINDS).describe(Object.entries(DEAL_LINE_LABELS).map(([k, v]) => `${k}=${v}`).join("، ")),
  amount: toman("مبلغ ردیف"),
  listKind: z.enum(["reportage", "backlink"]).optional().describe("فقط برای list_media"),
});
const dealFields = {
  dealDate: iso("تاریخ توافق (تعیین‌کنندهٔ دورهٔ تسویه)"),
  lines: z.array(dealLine).min(1).max(20),
  leadId: uuid("سرنخ مرتبط").optional(),
  recipientOrgIds: z.array(z.number().int().positive()).max(10).optional().describe("شناسهٔ یک یا چند شرکت گروه دریافت‌کنندهٔ رسانه (از list_organizations)"),
  goods: z.string().optional(), note: z.string().optional(),
  isAsset: z.boolean().optional().describe("دارایی؟ (نرخ کمیسیون متفاوت)"),
  cashPaidAmount: z.number().int().min(0).optional().describe("نقدی که تریبون روی تهاتر پرداخته، تومان"),
  resoldTo: z.string().optional(), usage: z.enum(["unknown", "used", "unused"]).optional(),
};
const linesText = (lines: { kind: string; amount: number; listKind?: string }[]) =>
  lines.map((l) => `${DEAL_LINE_LABELS[l.kind as keyof typeof DEAL_LINE_LABELS] ?? l.kind}${l.listKind ? ` (${l.listKind === "reportage" ? "رپورتاژ" : "بک‌لینک"})` : ""}: ${fmtToman(l.amount)}`).join("، ");
const nameOf = async (call: Client, path: string, pick: (d: any) => string | undefined) => {
  const r = await call("GET", path);
  return r.status === 200 ? pick(r.data) ?? "نامشخص" : "نامشخص";
};

/** برای خروجی‌های بزرگ: فقط نمونه برمی‌گردد تا پنجرهٔ ایجنت پر نشود. */
const capBoard = (data: any, a: any) => {
  if (!data?.columns) return data;
  const stage = a.stage as string | undefined;
  const limit = a.limit ?? 15;
  return {
    owners: data.owners,
    columns: Object.fromEntries(Object.entries<any>(data.columns).filter(([k]) => !stage || k === stage).map(([k, c]) => [k, { total: c.total, value: c.value, shown: Math.min(c.cards.length, limit), cards: c.cards.slice(0, limit) }])),
    note: "برای دیدن مرحلهٔ مشخص stage و limit بدهید.",
  };
};

/** خروجی کامل کشف (ریز امتیاز و متن سایت هر کاندید) از سقف پنجرهٔ ایجنت رد می‌شود؛ خلاصه برمی‌گردد. */
const capDiscovery = (data: any, a: any) => {
  if (a.candidateId) return data.candidates.find((c: any) => c.id === a.candidateId) ?? { error: "این کاندید در صف تأیید نیست" };
  const offset = a.offset ?? 0, limit = a.limit ?? 30;
  return {
    mode: data.mode, searchQueries: data.searchQueries, effectiveQueries: data.effectiveQueries, job: data.job, total: data.candidates.length, offset,
    candidates: data.candidates.slice(offset, offset + limit).map((c: any) => ({ id: c.id, name: c.name, domain: c.domain, city: c.city, source: c.source, score: c.score, existing: c.existing, reason: c.aiReason?.slice(0, 160) ?? null, companySummary: c.profile?.summary?.slice(0, 220) ?? null, profileStatus: c.profile?.status ?? null })),
  };
};

const READ = { readOnly: true } as const;

export const TOOLS: ToolDef[] = [
  /* ---------- مرجع ---------- */
  { name: "whoami", title: "کاربر جاری", description: "کاربر و نقش فعلی (نقش تعیین می‌کند چه ابزارهایی کار می‌کنند).", shape: {}, ...READ, method: "GET", path: () => "/api/auth/me" },
  { name: "list_assignable_users", title: "کارشناسان قابل اساین", description: "کاربران فعال با نقش admin/manager/specialist؛ برای اساین نیاز یا سرنخ.", shape: {}, ...READ, perm: "pipeline.work", method: "GET", path: () => "/api/requests/assignees" },
  { name: "list_organizations", title: "سازمان‌های گروه", description: "تریبون، آویشه، ایماژ، یکتانت، کوشا (شخصی) با شناسه.", shape: {}, ...READ, method: "GET", path: () => "/api/organizations" },
  { name: "list_catalog", title: "دسته‌ها و محصولات", description: "دسته‌ها، محصولات استاندارد و سازمان‌ها برای فیلتر و ساخت نیاز.", shape: {}, ...READ, perm: "pipeline.work", method: "GET", path: () => "/api/suppliers/filters" },
  { name: "get_settings", title: "تنظیمات", description: "همهٔ تنظیمات سامانه (مقدار کلیدهای محرمانه هرگز نمایش داده نمی‌شود).", shape: {}, ...READ, perm: "settings.view", method: "GET", path: () => "/api/settings" },
  {
    name: "update_setting", title: "تغییر تنظیم", description: "تغییر یک تنظیم غیرمحرمانه (کلیدهای secret فقط از پنل).", shape: { key: z.string(), value: z.union([z.string(), z.number(), z.boolean()]), ...confirm },
    perm: "settings.manage", method: "PUT", path: (a) => `/api/settings/${encodeURIComponent(a.key)}`, body: (a) => ({ value: a.value }),
    risk: (a) => `تغییر تنظیم «${a.key}» به «${String(a.value)}»`,
  },

  /* ---------- تأمین‌کننده ---------- */
  {
    name: "search_suppliers", title: "جست‌وجوی تأمین‌کننده", description: "جست‌وجو با نام/دامنه/مخاطب/تلفن و فیلتر دسته، محصول، سازمان، پارتنر یکتانت یا «تماس نگیرید». ۴۰ مورد در هر صفحه.",
    shape: { q: z.string().optional(), categoryId: z.number().int().optional(), productId: z.number().int().optional(), orgId: z.number().int().optional(), partner: z.boolean().optional(), barter: z.enum(["yektanet", "triboon", "any", "both"]).optional().describe("سابقهٔ تهاتر: با یکتانت، با تریبون، هرکدام یا هر دو"), doNotContact: z.boolean().optional(), page },
    ...READ, perm: "pipeline.work", method: "GET", path: () => "/api/suppliers",
    query: (a) => ({ q: a.q, categoryId: a.categoryId, productId: a.productId, orgId: a.orgId, partner: a.partner ? "1" : undefined, barter: a.barter, dnc: a.doNotContact ? "1" : undefined, page: a.page }),
  },
  { name: "get_supplier", title: "جزئیات تأمین‌کننده", description: "مخاطب‌ها، سرنخ‌ها، تاریخچهٔ تماس و سابقهٔ پارتنر.", shape: { supplierId: uuid("تأمین‌کننده") }, ...READ, perm: "pipeline.work", method: "GET", path: (a) => `/api/suppliers/${a.supplierId}` },
  {
    name: "create_supplier", title: "ساخت تأمین‌کننده", description: "تأمین‌کنندهٔ دستی؛ دامنهٔ تکراری ۴۰۹ می‌دهد و شناسهٔ موجود را برمی‌گرداند.",
    shape: { name: z.string().min(2), domain: z.string().optional(), city: z.string().optional(), yektanetBarter: z.boolean().optional().describe("یکتانت با این شرکت تهاتر کرده است"), contactName: z.string().optional(), phone: z.string().optional(), products: z.array(z.string()).optional().describe("نام محصولات؛ محصول ناموجود ساخته می‌شود") },
    perm: "pipeline.work", method: "POST", path: () => "/api/suppliers", body: ({ products, ...rest }) => ({ ...rest, ...(products ? { productNames: products } : {}) }),
  },
  {
    name: "update_supplier", title: "ویرایش تأمین‌کننده", description: "نام، دامنه، شهر، یادداشت، پرچم «تماس نگیرید»، پرچم «تهاتر با یکتانت» یا فهرست محصولات (products جایگزین کل فهرست قبلی می‌شود).",
    shape: { supplierId: uuid("تأمین‌کننده"), name: z.string().optional(), domain: z.string().nullable().optional(), yektanetBarter: z.boolean().optional(), city: z.string().nullable().optional(), notes: z.string().nullable().optional(), doNotContact: z.boolean().optional(), products: z.array(z.string()).optional().describe("نام محصولات؛ جایگزین کل فهرست") },
    perm: "pipeline.work", method: "PATCH", path: (a) => `/api/suppliers/${a.supplierId}`, body: ({ supplierId: _s, products, ...rest }) => ({ ...rest, ...(products ? { productNames: products } : {}) }),
  },

  /* ---------- نیازها ---------- */
  {
    name: "list_requests", title: "فهرست نیازها", description: "نیازهای تهاتر با مسئول، وضعیت و شمار سرنخ‌ها. assignee: me | unassigned | شناسهٔ کاربر. ۲۰۰ مورد آخر. نیازهای آرشیو‌شده فقط با status=archived دیده می‌شوند.",
    shape: { q: z.string().optional(), assignee: z.string().optional(), status: z.enum([...REQUEST_STATUSES, "active", "archived"]).optional(), orgId: z.number().int().optional() },
    ...READ, method: "GET", path: () => "/api/requests", query: (a) => a,
  },
  { name: "get_request", title: "جزئیات نیاز", description: "نیاز با سرنخ‌هایش (برای شرکت‌های گروه فقط شمارش).", shape: { requestId: z.number().int() }, ...READ, method: "GET", path: (a) => `/api/requests/${a.requestId}` },
  { name: "get_request_timeline", title: "تاریخچهٔ نیاز", description: "رویدادهای سرنخ‌ها و تماس‌های یک نیاز، تازه‌ترین اول.", shape: { requestId: z.number().int() }, ...READ, perm: "pipeline.work", method: "GET", path: (a) => `/api/requests/${a.requestId}/timeline` },
  {
    name: "create_request", title: "ثبت نیاز", description: "نیاز تهاتر تازه (کد BTR-… خودکار). برای شرکت‌های گروه همیشه سازمان خودشان. محصول فقط دسته‌بندی است و کشف با آن جست‌وجو نمی‌کند؛ عنوان را دقیق بنویسید و در صورت امکان searchQueries بدهید.",
    shape: {
      title: z.string().min(2), purpose: z.string().optional(), productId: z.number().int().optional(), products: z.array(z.string().min(2).max(80)).max(10).optional().describe("نام محصولات نیاز (تا ۱۰)؛ نام ناموجود محصول تازه می‌سازد. اولی محصول اصلی است"), categoryId: z.number().int().optional().describe("دستهٔ نیاز (سطح اول یا زیردسته)"), quantity: z.string().optional(),
      estimatedValue: toman("ارزش برآوردی").optional(), organizationId: z.number().int().optional(),
      description: z.string().max(4000).optional().describe("توضیحات بیشتر"), links: z.array(z.object({ url: z.string().url(), title: z.string().optional() })).max(10).optional().describe("لینک‌های مرجع (http/https)"),
      searchQueries: z.array(z.string().max(120)).max(30).optional().describe("عبارت‌های دقیق جست‌وجو برای کشف؛ جای محصول را می‌گیرد"),
      priority: z.enum(PRIORITIES).optional().describe("اولویت: low کم، medium متوسط (پیش‌فرض)، high بالا، urgent فوری"),
      kind: z.enum(REQUEST_KINDS).nullable().optional().describe("goods کالا، service خدمت، both هر دو"),
      dueDate: z.string().nullable().optional().describe("تاریخ مدنظر برای تحویل‌گرفتن، میلادی YYYY-MM-DD"),
      allowDuplicate: z.boolean().optional().describe("اگر نیاز بازِ مشابه هست و کاربر تأیید کرد بازهم ثبت شود"),
    },
    perm: "requests.create", method: "POST", path: () => "/api/requests", body: ({ products, ...rest }) => ({ ...rest, ...(products ? { productNames: products } : {}) }),
  },
  {
    name: "update_request_details", title: "ویرایش مشخصات نیاز", description: "عنوان، توضیحات، لینک‌ها، محصول، مقدار، ارزش یا سازمان نیاز را عوض می‌کند (فقط مسئول، ثبت‌کننده یا مدیر). links کل فهرست جایگزین می‌شود.",
    shape: {
      requestId: z.number().int(), title: z.string().min(2).optional(), description: z.string().max(4000).nullable().optional(),
      links: z.array(z.object({ url: z.string().url(), title: z.string().optional() })).max(10).optional(), productId: z.number().int().nullable().optional(),
      products: z.array(z.string().min(2).max(80)).max(10).optional().describe("نام محصولات نیاز؛ کل فهرست جایگزین می‌شود ([] = پاک‌کردن)"), categoryId: z.number().int().nullable().optional().describe("دستهٔ نیاز"),
      quantity: z.string().nullable().optional(), estimatedValue: toman("ارزش برآوردی").nullable().optional(), organizationId: z.number().int().nullable().optional(),
      searchQueries: z.array(z.string().max(120)).max(30).optional().describe("عبارت‌های دقیق جست‌وجو برای کشف؛ جای محصول را می‌گیرد"),
      priority: z.enum(PRIORITIES).optional().describe("اولویت: low کم، medium متوسط (پیش‌فرض)، high بالا، urgent فوری"),
      kind: z.enum(REQUEST_KINDS).nullable().optional().describe("goods کالا، service خدمت، both هر دو"),
      dueDate: z.string().nullable().optional().describe("تاریخ مدنظر برای تحویل‌گرفتن، میلادی YYYY-MM-DD"),
    },
    perm: "requests.create", method: "PUT", path: (a) => `/api/requests/${a.requestId}/details`, body: ({ requestId: _r, products, ...rest }) => ({ ...rest, ...(products ? { productNames: products } : {}) }),
  },
  { name: "seed_catalog", title: "افزودن کاتالوگ پایه", description: "دسته‌ها، زیردسته‌ها و محصولات پایهٔ حوزه‌های مختلف را افزایشی اضافه می‌کند؛ هیچ دسته یا محصول موجودی عوض یا ادغام نمی‌شود (فقط محصول بی‌دسته دسته می‌گیرد). idempotent.", shape: {}, perm: "catalog.manage", method: "POST", path: () => "/api/catalog/seed-defaults", body: () => ({}) },
  { name: "create_product", title: "افزودن محصول", description: "اگر محصولی در فهرست نیست بسازید؛ نام‌های مشابه (فاصله، نیم‌فاصله، املا) تکراری ساخته نمی‌شود و همان قبلی برمی‌گردد (existing=true).", shape: { name: z.string().min(2).max(80), categoryId: z.number().int().optional() }, perm: "requests.create", method: "POST", path: () => "/api/catalog/products", body: (a) => a },
  {
    name: "review_product_suggestions", title: "پیشنهادهای برچسب محصول", description: "پیشنهاد محصول برای تأمین‌کننده‌ها (از سرنخ نیازها یا هوش مصنوعی روی پروفایل شرکت). action=list بدون supplierId همهٔ پیشنهادهای در انتظار کاتالوگ و با supplierId پیشنهادهای همان تأمین‌کننده را می‌دهد؛ accept برچسب را می‌سازد؛ reject ردش می‌کند و دوباره پیشنهاد نمی‌شود؛ suggest_ai پیشنهاد تازه از پروفایل شرکت می‌گیرد (مدل زبانی لازم است).",
    shape: { action: z.enum(["list", "accept", "reject", "suggest_ai"]).default("list"), supplierId: uuid("تأمین‌کننده").optional(), productId: z.number().int().optional().describe("برای accept و reject") },
    perm: "pipeline.work", method: "GET", path: () => "/api/catalog/suggestions",
    run: async (a, call) => {
      const action = a.action ?? "list";
      if (action === "list") {
        if (!a.supplierId) return call("GET", "/api/catalog/suggestions");
        const r = await call("GET", `/api/suppliers/${a.supplierId}`);
        return r.status === 200 ? { status: 200, data: r.data.productSuggestions } : r;
      }
      if (!a.supplierId) return { status: 400, data: { error: "supplierId لازم است" } };
      if (action === "suggest_ai") return call("POST", `/api/suppliers/${a.supplierId}/suggest-products`, { body: {} });
      if (!a.productId) return { status: 400, data: { error: "productId لازم است" } };
      return call("POST", `/api/suppliers/${a.supplierId}/product-suggestions/${a.productId}`, { body: { action } });
    },
  },
  { name: "create_organization", title: "افزودن شرکت", description: "شرکت درخواست‌دهندهٔ تازه؛ تکراری ساخته نمی‌شود. فقط تیم تهاتر.", shape: { name: z.string().min(2).max(80) }, perm: "pipeline.work", method: "POST", path: () => "/api/catalog/organizations", body: (a) => a },
  {
    name: "assign_request", title: "اساین نیاز", description: "نیاز را به یک کارشناس بسپارید؛ با cascadeLeads سرنخ‌های باز هم به او می‌روند. فقط مدیر.",
    shape: { requestId: z.number().int(), assigneeId: uuid("کارشناس"), cascadeLeads: z.boolean().optional(), ...confirm },
    perm: "requests.assign", method: "POST", path: (a) => `/api/requests/${a.requestId}/assign`, body: (a) => ({ assigneeId: a.assigneeId, cascadeLeads: a.cascadeLeads ?? false }),
    risk: async (a, call) => {
      const [who, req] = await Promise.all([
        nameOf(call, "/api/requests/assignees", (d) => d.find((u: any) => u.id === a.assigneeId)?.name),
        nameOf(call, `/api/requests/${a.requestId}`, (d) => `${d.code} — ${d.title}${d.assignee ? ` (مسئول فعلی: ${d.assignee})` : ""}`),
      ]);
      return a.cascadeLeads ? `اساین نیاز ${req} به «${who}» و انتقال سرنخ‌های باز آن` : null;
    },
  },
  {
    name: "update_request", title: "تغییر وضعیت نیاز", description: "وضعیت (open/in_progress/done/cancelled)، مسئول یا آرشیو نیاز (archived=true آرشیو، false بازگردانی؛ وضعیت دست نمی‌خورد). فقط مدیر؛ لغو نیاز پرریسک است.",
    shape: { requestId: z.number().int(), status: z.enum(REQUEST_STATUSES).optional(), assigneeId: uuid("مسئول").nullable().optional(), archived: z.boolean().optional(), ...confirm },
    perm: "requests.assign", method: "PATCH", path: (a) => `/api/requests/${a.requestId}`, body: ({ requestId: _r, ...rest }) => rest,
    risk: async (a, call) => (a.status === "cancelled" ? `لغو نیاز ${await nameOf(call, `/api/requests/${a.requestId}`, (d) => `${d.code} — ${d.title}`)}` : null),
  },
  { name: "get_candidates", title: "کاندیدهای داخلی نیاز", description: "تأمین‌کننده‌های موجود با امتیاز و ریز محاسبه طبق یک پروفایل امتیازدهی (پیش‌فرض یا profileId از list_scoring_profiles). q برای جست‌وجوی آزاد.", shape: { requestId: z.number().int(), q: z.string().optional(), profileId: z.number().int().optional() }, ...READ, perm: "pipeline.work", method: "GET", path: (a) => `/api/requests/${a.requestId}/candidates`, query: (a) => ({ q: a.q, profileId: a.profileId }) },
  {
    name: "add_leads", title: "افزودن سرنخ به نیاز", description: "تأمین‌کننده‌ها را به پایپ‌لاین نیاز می‌افزاید (مرحلهٔ «جدید»؛ مسئول = مسئول نیاز). بیش از ۱۰ مورد نیاز به تأیید دارد.",
    shape: { requestId: z.number().int(), supplierIds: z.array(uuid("تأمین‌کننده")).min(1).max(50), ...confirm },
    perm: "pipeline.work", method: "POST", path: (a) => `/api/requests/${a.requestId}/leads`, body: (a) => ({ supplierIds: a.supplierIds }),
    risk: (a) => (a.supplierIds.length > 10 ? `افزودن ${a.supplierIds.length} تأمین‌کننده به پایپ‌لاین نیاز ${a.requestId}` : null),
  },

  /* ---------- سرنخ و پایپ‌لاین ---------- */
  {
    name: "get_board", title: "تختهٔ پایپ‌لاین", description: "تعداد و ارزش هر مرحله و نمونهٔ کارت‌ها. stages: queued (در صف تماس), contacted (پیگیری), negotiating (در مذاکره), meeting (جلسه), draft (پروپوزال), won, lost.",
    shape: { ownerId: uuid("کارشناس").optional(), requestId: z.number().int().optional(), stage: z.enum(STAGES.map((s) => s.id) as [string, ...string[]]).optional(), limit: z.number().int().min(1).max(60).optional() },
    ...READ, perm: "pipeline.work", method: "GET", path: () => "/api/leads/board", query: (a) => ({ ownerId: a.ownerId, requestId: a.requestId }), post: capBoard,
  },
  { name: "get_lead", title: "جزئیات سرنخ", description: "مخاطب‌ها (با شماره)، تاریخچهٔ تماس و توافق‌های سرنخ.", shape: { leadId: uuid("سرنخ") }, ...READ, perm: "pipeline.work", method: "GET", path: (a) => `/api/leads/${a.leadId}` },
  {
    name: "move_lead", title: "جابه‌جایی مرحلهٔ سرنخ", description: "مرحله را عوض می‌کند. «won» فقط با create_deal؛ «lost» نیاز به دلیل دارد. تغییر مالک فقط مدیر.",
    shape: { leadId: uuid("سرنخ"), stage: z.enum(["new", "queued", "contacted", "negotiating", "meeting", "draft", "lost"]).optional().describe("new قدیمی است و queued حساب می‌شود"), loseReason: z.string().optional().describe(`یکی از: ${LOST_REASONS.join("، ")}`), ownerId: uuid("کارشناس").optional(), ...confirm },
    perm: "pipeline.work", method: "PATCH", path: (a) => `/api/leads/${a.leadId}`, body: ({ leadId: _l, ...rest }) => rest,
    risk: async (a, call) => (a.stage === "lost" ? `بستن سرنخ ${await nameOf(call, `/api/leads/${a.leadId}`, (d) => `${d.supplierName} (${d.requestCode})`)} به‌عنوان شکست — دلیل: ${a.loseReason ?? "—"}` : null),
  },
  {
    name: "assign_leads", title: "اساین سرنخ‌ها", description: "مالک چند سرنخ را با هم عوض می‌کند. فقط مدیر؛ بیش از ۱۰ سرنخ نیاز به تأیید دارد.",
    shape: { leadIds: z.array(uuid("سرنخ")).min(1).max(200), ownerId: uuid("کارشناس جدید"), ...confirm },
    perm: "requests.assign", method: "POST", path: () => "/api/leads/assign", body: (a) => ({ leadIds: a.leadIds, ownerId: a.ownerId }),
    risk: async (a, call) => (a.leadIds.length > 10 ? `انتقال ${a.leadIds.length} سرنخ به «${await nameOf(call, "/api/requests/assignees", (d) => d.find((u: any) => u.id === a.ownerId)?.name)}»` : null),
  },

  /* ---------- تماس ---------- */
  { name: "get_call_queue", title: "صف تماس", description: "پیگیری‌های رسیده و سرنخ‌های تازهٔ بی‌تماس. scope=all فقط برای مدیر.", shape: { scope: z.enum(["mine", "all"]).optional() }, ...READ, perm: "pipeline.work", method: "GET", path: () => "/api/calls/queue", query: (a) => ({ scope: a.scope === "all" ? "all" : undefined }) },
  {
    name: "log_call", title: "ثبت تماس", description: "نتیجهٔ یک تماس را روی سرنخ ثبت می‌کند و پیگیری بعدی را تنظیم می‌کند.",
    shape: { leadId: uuid("سرنخ"), outcome: z.enum(CALL_OUTCOMES), note: z.string().optional(), contactId: uuid("مخاطب").optional(), followUpDays: z.number().int().min(0).max(365).nullable().optional().describe("چند روز بعد پیگیری (ساعت ۱۰ صبح)؛ null = بدون پیگیری؛ خالی = پیش‌فرض"), followUpAt: z.string().datetime().optional().describe("زمان دقیق پیگیری ISO مثل «یک ساعت دیگر»؛ بر followUpDays مقدم است"), stage: z.enum(["contacted", "negotiating", "draft", "lost"]).optional(), loseReason: z.string().optional() },
    perm: "pipeline.work", method: "POST", path: () => "/api/calls", body: (a) => a,
  },
  {
    name: "snooze_lead", title: "به تعویق انداختن پیگیری", description: "وقتی مشتری گفت «یک ساعت دیگر زنگ بزنید»: پیگیری را بدون ثبت تماس به minutes دقیقه بعد (یا زمان دقیق at) می‌برد؛ تا آن موقع از صف «الان» بیرون می‌ماند.",
    shape: { leadId: uuid("سرنخ"), minutes: z.number().int().min(5).max(20160).optional(), at: z.string().datetime().optional() },
    perm: "pipeline.work", method: "POST", path: (a) => `/api/leads/${a.leadId}/snooze`, body: ({ leadId: _l, ...rest }) => rest,
  },
  { name: "get_call_stats", title: "آمار تماس", description: "تماس امروز من/همه، هدف روزانه، نرخ پاسخ ۳۰ روز و شمار سرنخ‌ها در هر مرحله.", shape: {}, ...READ, perm: "pipeline.work", method: "GET", path: () => "/api/calls/stats" },

  /* ---------- کشف ---------- */
  { name: "start_discovery", title: "شروع کشف از وب", description: "کشف برای یک نیاز: mode=builtin کشف خودکار سرور (ترب/ایمالز/گوگل/Exa، با OpenRouter برای معیارهای هوشمند) و mode=agent وظیفه‌ای برای ایجنت؛ نیاز مبهم خطای needsDetail می‌گیرد و اجرا نمی‌شود؛ عبارت دقیق با set_search_queries بدهید. نتیجه با get_discovery.", shape: { requestId: z.number().int(), profileId: z.number().int().optional().describe("پروفایل امتیازدهی؛ خالی = پیش‌فرض"), overrides: OVERRIDES.optional(), mode: z.enum(["builtin", "agent"]).optional().describe("builtin = اجرای خودکار سرور؛ agent = ساخت وظیفه برای ایجنت (list_discovery_tasks)؛ خالی = پیش‌فرض تنظیمات"), force: z.boolean().optional().describe("فقط اگر کاربر با وجود خطای needsDetail خواست اجرا شود") }, perm: "pipeline.work", method: "POST", path: () => "/api/discovery/start", body: (a) => ({ requestId: a.requestId, profileId: a.profileId, overrides: a.overrides, mode: a.mode, force: a.force }),
    // کشف خودکار با مدل زبانی هزینهٔ دلاری دارد؛ اول برآورد را به کاربر نشان بده و بعد از تأیید اجرا کن
    risk: async (a, call) => {
      if (a.mode === "agent") return null;
      const plan = await call("POST", `/api/discovery/${a.requestId}/plan`, { body: { profileId: a.profileId, overrides: a.overrides, mode: a.mode } });
      const d = plan.data as { needsConfirm?: boolean; estimate?: { usdMin: number; usdTypical: number; usdMax: number } } | null;
      if (plan.status >= 400 || !d?.needsConfirm || !d.estimate) return null;
      return `شروع کشف خودکار برای نیاز ${a.requestId}؛ هزینهٔ احتمالی هوش مصنوعی ≈ $${d.estimate.usdTypical.toFixed(2)} (بازهٔ $${d.estimate.usdMin.toFixed(2)} تا $${d.estimate.usdMax.toFixed(2)})`;
    } },
  /* ---------- حساب فی‌مابین با طرف‌حساب‌ها ---------- */
  { name: "list_accounts", title: "حساب طرف‌حساب‌ها", description: "نمای کلی حساب هر طرف‌حساب: تعهد، مصرف و مانده هر جهت (received = آن‌ها به ما، given = ما به آن‌ها)، تراز (مثبت = ما بدهکاریم)، مغایرت و انقضا.", shape: {}, ...READ, perm: "accounts.view", method: "GET", path: () => "/api/accounts" },
  { name: "get_account", title: "حساب یک طرف‌حساب", description: "خلاصه، تعهدها (با مصرف و مانده)، ریز حساب و گفتگوهای یک طرف‌حساب (supplierId از search_suppliers).", shape: { supplierId: uuid("طرف‌حساب") }, ...READ, perm: "accounts.view", method: "GET", path: (a) => `/api/accounts/${a.supplierId}` },
  { name: "list_account_disputes", title: "مغایرت‌های باز حساب", description: "ردیف‌هایی که طرف‌حساب از طریق لینک اشتراک به آن‌ها اعتراض کرده و تعداد پیام‌های بررسی‌نشده.", shape: {}, ...READ, perm: "accounts.view", method: "GET", path: () => "/api/accounts/disputes" },
  {
    name: "create_facility", title: "ثبت تعهد اعتبار", description: "تعهد اعتبار با طرف‌حساب: direction=received یعنی آن‌ها به ما اعتبار داده‌اند، given یعنی ما به آن‌ها. basis مبنای تعهد (verbal، chat، written، contract، invoice) و evidence شاهدش است؛ مبلغ تومان. پرریسک.",
    shape: {
      supplierId: uuid("طرف‌حساب"), direction: z.enum(FACILITY_DIRECTIONS), title: z.string().min(2).max(150), amount: toman("مبلغ تعهد"), assetKind: z.enum(ASSET_KINDS).optional(),
      basis: z.enum(FACILITY_BASES).optional(), evidence: z.string().max(2000).optional(), validUntil: iso("انقضا").optional(), orgIds: z.array(z.number().int()).max(10).optional().describe("یک یا چند شرکت گروه ذی‌نفع"),
      internalNote: z.string().max(2000).optional(), ...confirm,
    },
    perm: "accounts.manage", method: "POST", path: (a) => `/api/accounts/${a.supplierId}/facilities`, body: ({ supplierId: _s, confirm_token: _c, ...rest }) => rest,
    risk: async (a, call) => `ثبت تعهد ${a.direction === "received" ? "دریافتی (آن‌ها به ما)" : "اعطایی (ما به آن‌ها)"} «${a.title}» با ${await nameOf(call, `/api/accounts/${a.supplierId}`, (d) => d.supplier?.name)} به مبلغ ${fmtToman(a.amount)}${a.basis ? ` — مبنا: ${a.basis}` : ""}.`,
  },
  {
    name: "record_account_usage", title: "ثبت استفاده از تعهد", description: "مصرفی که از یک تعهد انجام شده (کالا/خدمتی که گرفتیم یا اعتباری که آن‌ها مصرف کردند). اگر از مانده بیشتر باشد رد می‌شود مگر allowOverdraw با overdrawReason. پرریسک.",
    shape: { supplierId: uuid("طرف‌حساب"), facilityId: uuid("تعهد"), amount: toman("مبلغ"), occurredOn: iso("تاریخ").optional(), description: z.string().max(500).optional().describe("چه کالا/خدمتی"), orgIds: z.array(z.number().int()).max(10).optional().describe("شرکت‌های گروهی که استفاده کرده‌اند"), visible: z.boolean().optional().describe("برای طرف‌حساب هم نمایش داده شود (پیش‌فرض بله)"), allowOverdraw: z.boolean().optional(), overdrawReason: z.string().optional(), ...confirm },
    perm: "accounts.manage", method: "POST", path: (a) => `/api/accounts/${a.supplierId}/entries`, body: ({ supplierId: _s, confirm_token: _c, ...rest }) => ({ ...rest, type: "usage" }),
    risk: async (a, call) => `ثبت استفادهٔ ${fmtToman(a.amount)} از تعهد «${await nameOf(call, `/api/accounts/${a.supplierId}`, (d) => d.facilities?.find((f: any) => f.id === a.facilityId)?.title)}»${a.description ? ` (${a.description})` : ""}${a.allowOverdraw ? " — بیش از مانده، با دلیل: " + (a.overdrawReason ?? "") : ""}.`,
  },
  {
    name: "record_account_payment", title: "ثبت پرداخت نقدی بین دو طرف", description: "type=payment_out یعنی ما نقد پرداخت کردیم، payment_in یعنی از آن‌ها نقد گرفتیم؛ تراز حساب را تغییر می‌دهد. پرریسک.",
    shape: { supplierId: uuid("طرف‌حساب"), type: z.enum(["payment_out", "payment_in"]), amount: toman("مبلغ"), occurredOn: iso("تاریخ").optional(), description: z.string().max(500).optional(), ...confirm },
    perm: "accounts.manage", method: "POST", path: (a) => `/api/accounts/${a.supplierId}/entries`, body: ({ supplierId: _s, confirm_token: _c, ...rest }) => rest,
    risk: async (a, call) => `${a.type === "payment_out" ? "پرداخت نقدی ما به" : "دریافت نقدی از"} ${await nameOf(call, `/api/accounts/${a.supplierId}`, (d) => d.supplier?.name)} به مبلغ ${fmtToman(a.amount)}.`,
  },
  {
    name: "void_account_entry", title: "ابطال ردیف حساب", description: "ردیف حذف نمی‌شود و با دلیل باطل می‌شود؛ مانده برمی‌گردد. فقط مدیر. پرریسک.", shape: { entryId: uuid("ردیف"), reason: z.string().min(3).max(300), ...confirm },
    perm: "accounts.admin", destructive: true, method: "POST", path: (a) => `/api/accounts/entries/${a.entryId}/void`, body: (a) => ({ reason: a.reason }),
    risk: (a) => `ابطال ردیف ${a.entryId} حساب فی‌مابین؛ دلیل: ${a.reason}`,
  },
  {
    name: "close_facility", title: "بستن تعهد", description: "تعهد بسته می‌شود و دیگر استفاده‌ای رویش ثبت نمی‌شود (مانده‌اش از «باز» حذف می‌شود). فقط مدیر. پرریسک.", shape: { facilityId: uuid("تعهد"), reason: z.string().min(3).max(300), ...confirm },
    perm: "accounts.admin", destructive: true, method: "POST", path: (a) => `/api/accounts/facilities/${a.facilityId}/close`, body: (a) => ({ reason: a.reason }),
    risk: (a) => `بستن تعهد ${a.facilityId}؛ دلیل: ${a.reason}`,
  },
  {
    name: "create_account_link", title: "ساخت لینک اشتراک حساب", description: "لینک فقط‌خواندنی برای طرف‌حساب (بدون ورود) می‌سازد؛ توکن فقط همین‌یک بار برمی‌گردد. فقط مدیر. پرریسک چون بیرون از سازمان حساب را نشان می‌دهد.",
    shape: { supplierId: uuid("طرف‌حساب"), label: z.string().max(60).optional(), expiresInDays: z.number().int().min(1).max(365).optional(), ...confirm },
    perm: "accounts.admin", method: "POST", path: (a) => `/api/accounts/${a.supplierId}/links`, body: ({ supplierId: _s, confirm_token: _c, ...rest }) => rest,
    risk: async (a, call) => `ساخت لینک عمومی فقط‌خواندنی حساب ${await nameOf(call, `/api/accounts/${a.supplierId}`, (d) => d.supplier?.name)} (اعتبار ${a.expiresInDays ?? 30} روز)؛ هر کس لینک را داشته باشد می‌تواند حساب را ببیند.`,
  },
  { name: "revoke_account_link", title: "ابطال لینک اشتراک", description: "لینک اشتراک باطل می‌شود. فقط مدیر.", shape: { linkId: z.number().int(), ...confirm }, perm: "accounts.admin", destructive: true, method: "DELETE", path: (a) => `/api/accounts/links/${a.linkId}`, body: () => ({}), risk: (a) => `ابطال لینک اشتراک شمارهٔ ${a.linkId}` },

  {
    name: "add_lead_note", title: "ثبت پیام یا یادداشت روی سرنخ", description: "kind=message برای پیام ارسالی/دریافتی (channel: whatsapp، telegram، sms، email، other و direction: out یا in) و kind=note برای یادداشت آزاد. تماس حساب نمی‌شود؛ برای تماس log_call. followUpDays پیگیری بعدی را تعیین می‌کند.",
    shape: { leadId: uuid("سرنخ"), kind: z.enum(["message", "note"]), body: z.string().min(1).max(1500), channel: z.enum(["whatsapp", "telegram", "sms", "email", "other"]).optional(), direction: z.enum(["out", "in"]).optional(), contactId: uuid("مخاطب").optional(), followUpDays: z.number().int().min(0).max(365).optional(), followUpAt: z.string().datetime().optional() },
    perm: "pipeline.work", method: "POST", path: (a) => `/api/leads/${a.leadId}/notes`, body: ({ leadId: _l, ...rest }) => rest,
  },
  { name: "list_lead_meetings", title: "جلسه‌های سرنخ", description: "همهٔ جلسه‌های یک سرنخ (تازه‌ترین اول): وضعیت (pending_schedule/scheduled/held/cancelled)، زمان اختیاری، توضیحات و نتیجه.", shape: { leadId: uuid("سرنخ") }, ...READ, perm: "pipeline.work", method: "GET", path: (a) => `/api/leads/${a.leadId}/meetings` },
  {
    name: "add_lead_meeting", title: "ثبت جلسه برای سرنخ", description: "جلسهٔ تازه برای سرنخ ثبت می‌کند؛ زمان (scheduledAt، ISO) اختیاری است. سرنخی که در صف تماس/پیگیری/مذاکره است به مرحلهٔ «جلسه» می‌رود؛ جلسه‌های قبلی می‌مانند.",
    shape: { leadId: uuid("سرنخ"), scheduledAt: z.string().datetime().optional().describe("زمان جلسه (ISO)؛ خالی = در انتظار تعیین زمان"), notes: z.string().max(2000).optional() },
    perm: "pipeline.work", method: "POST", path: (a) => `/api/leads/${a.leadId}/meetings`, body: ({ leadId: _l, ...rest }) => rest,
  },
  {
    name: "update_lead_meeting", title: "تغییر جلسهٔ سرنخ", description: "تعیین/تغییر زمان (scheduledAt؛ null = برداشتن زمان)، status=held (برگزار شد؛ با result) یا cancelled، و یادداشت. برگزاری جلسه مرحلهٔ سرنخ را عوض نمی‌کند؛ برای برگشت به مذاکره از move_lead استفاده کنید.",
    shape: { leadId: uuid("سرنخ"), meetingId: z.number().int(), scheduledAt: z.string().datetime().nullable().optional(), status: z.enum(["held", "cancelled"]).optional(), notes: z.string().max(2000).nullable().optional(), result: z.string().max(2000).nullable().optional() },
    perm: "pipeline.work", method: "PATCH", path: (a) => `/api/leads/${a.leadId}/meetings/${a.meetingId}`, body: ({ leadId: _l, meetingId: _m, ...rest }) => rest,
  },
  { name: "rescore_candidates", title: "امتیازدهی دوبارهٔ کاندیدهای کشف", description: "کاندیدهای در انتظار تأیید یک نیاز را بدون جست‌وجوی مجدد، با پروفایل یا تنظیم دیگر امتیاز می‌دهد. کاندیدی حذف نمی‌شود؛ ردشده‌ها امتیاز ۰ می‌گیرند.", shape: { requestId: z.number().int(), profileId: z.number().int().optional(), overrides: OVERRIDES.optional() }, perm: "pipeline.work", method: "POST", path: (a) => `/api/discovery/${a.requestId}/rescore`, body: (a) => ({ profileId: a.profileId, overrides: a.overrides }) },
  { name: "list_scoring_profiles", title: "پروفایل‌های امتیازدهی", description: "پروفایل‌های امتیازدهی کشف و جست‌وجو با معیارها و وزن‌ها. بخوانید تا بدانید برای کاربر چه چیزی مهم است.", shape: {}, ...READ, perm: "pipeline.work", method: "GET", path: () => "/api/scoring/profiles" },
  { name: "get_scoring_catalog", title: "فهرست معیارهای امتیازدهی", description: "انواع معیار، نشانه‌های سایت، نمونه‌ها و قالب‌های آمادهٔ پروفایل.", shape: {}, ...READ, perm: "pipeline.work", method: "GET", path: () => "/api/scoring/catalog" },
  {
    name: "save_scoring_profile", title: "ساخت یا ویرایش پروفایل امتیازدهی", description: "بدون profileId پروفایل تازه می‌سازد (می‌توانید templateKey بدهید)، با profileId ویرایش می‌کند. config شامل criteria[{kind,label,weight,mode(bonus|required|penalty),params…}]، minScore، excludeDomains و … است؛ ورودی اعتبارسنجی و پاک‌سازی می‌شود. فقط مدیر.",
    shape: { profileId: z.number().int().optional(), name: z.string().min(2).max(60).optional(), description: z.string().max(400).optional(), templateKey: z.string().optional(), config: z.record(z.string(), z.unknown()).optional().describe("ساختار ScoringConfig؛ برای نمونه از list_scoring_profiles بخوانید") },
    perm: "discovery.configure", method: "POST", path: (a) => (a.profileId ? `/api/scoring/profiles/${a.profileId}` : "/api/scoring/profiles"),
    run: async (a, call) => {
      const body = { name: a.name, description: a.description, config: a.config, templateKey: a.templateKey };
      return a.profileId ? call("PUT", `/api/scoring/profiles/${a.profileId}`, { body }) : call("POST", "/api/scoring/profiles", { body: { ...body, name: a.name ?? "پروفایل ایجنت" } });
    },
  },
  {
    name: "set_default_scoring_profile", title: "پروفایل پیش‌فرض امتیازدهی", description: "این پروفایل برای همهٔ کشف‌ها و فهرست‌ها پیش‌فرض می‌شود. پرریسک.", shape: { profileId: z.number().int(), ...confirm },
    perm: "discovery.configure", method: "POST", path: (a) => `/api/scoring/profiles/${a.profileId}/default`, body: () => ({}),
    risk: async (a, call) => `پروفایل «${await nameOf(call, `/api/scoring/profiles/${a.profileId}`, (d) => d.name)}» برای همهٔ کاربران پیش‌فرض امتیازدهی می‌شود.`,
  },
  {
    name: "archive_scoring_profile", title: "حذف پروفایل امتیازدهی", description: "پروفایل بایگانی می‌شود (پیش‌فرض را نمی‌شود). پرریسک.", shape: { profileId: z.number().int(), ...confirm },
    perm: "discovery.configure", destructive: true, method: "DELETE", path: (a) => `/api/scoring/profiles/${a.profileId}`, body: () => ({}),
    risk: async (a, call) => `پروفایل «${await nameOf(call, `/api/scoring/profiles/${a.profileId}`, (d) => d.name)}» حذف (بایگانی) می‌شود.`,
  },
  { name: "test_scoring", title: "آزمایش پروفایل روی تأمین‌کننده‌های داخلی", description: "با یک config (ذخیره‌نشده) تأمین‌کننده‌های داخلی یک نیاز را امتیاز می‌دهد و ریز محاسبه را برمی‌گرداند؛ چیزی ذخیره نمی‌شود.", shape: { requestId: z.number().int(), config: z.record(z.string(), z.unknown()), q: z.string().optional() }, ...READ, perm: "pipeline.work", method: "POST", path: () => "/api/scoring/preview", body: (a) => a },
  { name: "test_domain_scoring", title: "آزمایش پروفایل روی یک دامنه", description: "یک دامنه را (در صورت نیاز با خواندن صفحهٔ اصلی) با config امتیاز می‌دهد و ریز محاسبه را برمی‌گرداند؛ چیزی ذخیره نمی‌شود.", shape: { requestId: z.number().int(), config: z.record(z.string(), z.unknown()), domain: z.string() }, ...READ, perm: "pipeline.work", method: "POST", path: () => "/api/scoring/preview-domain", body: (a) => a },
  {
    name: "get_discovery", title: "نتیجهٔ کشف", description: "آخرین اجرای کشف و کاندیدهای در انتظار تأیید، خلاصه و مرتب با امتیاز (۳۰ مورد در هر بار؛ offset برای بقیه). با candidateId جزئیات کامل یک کاندید (ریز امتیاز و روش کار ایجنت) برمی‌گردد.",
    shape: { requestId: z.number().int(), limit: z.number().int().min(1).max(60).optional(), offset: z.number().int().min(0).optional(), candidateId: z.number().int().optional() },
    ...READ, perm: "pipeline.work", method: "GET", path: (a) => `/api/discovery/${a.requestId}`, post: capDiscovery,
  },
  {
    name: "decide_candidates", title: "تأیید/رد کاندیدهای کشف", description: "approve = ساخت تأمین‌کننده و سرنخ؛ reject = حذف از صف. بیش از ۱۰ مورد نیاز به تأیید دارد.",
    shape: { ids: z.array(z.number().int()).min(1).max(100), action: z.enum(["approve", "reject"]), ...confirm },
    perm: "pipeline.work", method: "POST", path: () => "/api/discovery/decide", body: (a) => ({ ids: a.ids, action: a.action }),
    risk: (a) => (a.ids.length > 10 ? `${a.action === "approve" ? "تأیید" : "رد"} ${a.ids.length} کاندید کشف` : null),
  },

  /* ---------- توافق و اعتبار ---------- */
  { name: "list_deals", title: "فهرست توافق‌ها", description: "توافق‌ها با ردیف‌های مبلغ؛ فیلتر دوره (1405-05) یا تأمین‌کننده. ۵۰ مورد در هر صفحه + جمع.", shape: { period: period.optional(), supplierId: uuid("تأمین‌کننده").optional(), page }, ...READ, perm: "deals.view", method: "GET", path: () => "/api/deals", query: (a) => a },
  { name: "get_deal", title: "جزئیات توافق", description: "یک توافق با ردیف‌هایش.", shape: { dealId: uuid("توافق") }, ...READ, perm: "deals.view", method: "GET", path: (a) => `/api/deals/${a.dealId}` },
  {
    name: "create_deal", title: "ثبت توافق", description: "توافق تازه با ردیف‌های مبلغ (رسانه از لیست/شارژ پنل یکتانت به اعتبار تأمین‌کننده اضافه می‌شود؛ نقد و سایر نه). کمیسیون خودکار محاسبه می‌شود. پرریسک: نیاز به تأیید.",
    shape: { supplierId: uuid("تأمین‌کننده"), ...dealFields, ...confirm },
    perm: "deals.manage", method: "POST", path: () => "/api/deals", body: ({ confirm_token: _c, ...rest }) => rest,
    risk: async (a, call) => `ثبت توافق با «${await nameOf(call, `/api/suppliers/${a.supplierId}`, (d) => d.name)}» در تاریخ ${a.dealDate}؛ ردیف‌ها: ${linesText(a.lines)}؛ جمع ${fmtToman(a.lines.reduce((s: number, l: any) => s + l.amount, 0))}${a.cashPaidAmount ? `؛ نقد پرداختی ${fmtToman(a.cashPaidAmount)}` : ""}`,
  },
  {
    name: "update_deal", title: "ویرایش توافق", description: "تغییر تاریخ، ردیف‌ها یا فیلدها؛ با ارسال lines ردیف‌ها و اعتبار ثبت‌شده بازنویسی می‌شوند. اگر ماه بسته شده باشد اصلاحیه می‌سازد. پرریسک.",
    shape: { dealId: uuid("توافق"), ...Object.fromEntries(Object.entries(dealFields).map(([k, v]) => [k, (v as z.ZodTypeAny).optional()])), ...confirm },
    perm: "deals.manage", method: "PATCH", path: (a) => `/api/deals/${a.dealId}`, body: ({ dealId: _d, confirm_token: _c, ...rest }) => rest,
    risk: async (a, call) => {
      const before = await call("GET", `/api/deals/${a.dealId}`);
      const d = before.data;
      return `ویرایش توافق ${d?.supplierName ?? a.dealId} (فعلی: ${d?.lines ? linesText(d.lines) : "؟"}، تاریخ ${d?.dealDate ?? "؟"})${a.lines ? ` ← ردیف‌های جدید: ${linesText(a.lines)}` : ""}${a.dealDate ? ` ← تاریخ جدید ${a.dealDate}` : ""}`;
    },
  },
  {
    name: "delete_deal", title: "حذف توافق", description: "حذف توافق همراه اعتبار و کمیسیونش؛ فقط admin، فقط وقتی تسویهٔ ماه بسته نشده، با دلیل. بسیار پرریسک.",
    shape: { dealId: uuid("توافق"), reason: z.string().min(3), ...confirm },
    perm: "deals.delete", destructive: true, method: "DELETE", path: (a) => `/api/deals/${a.dealId}`, body: (a) => ({ reason: a.reason }),
    risk: async (a, call) => { const d = (await call("GET", `/api/deals/${a.dealId}`)).data; return `حذف دائمی توافق ${d?.supplierName ?? a.dealId} به مبلغ ${fmtToman(d?.total ?? 0)} (${d?.dealDate ?? ""}) — دلیل: ${a.reason}`; },
  },
  { name: "list_deals_to_review", title: "توافق‌های نیازمند بازبینی", description: "توافق‌های واردشده که نام تأمین‌کننده‌شان دقیق تطبیق نخورده.", shape: {}, ...READ, perm: "deals.view", method: "GET", path: () => "/api/deals/review" },
  {
    name: "review_deal", title: "بازبینی تطبیق توافق", description: "تأیید تطبیق، یا انتقال توافق (و اعتبارش) به تأمین‌کنندهٔ درست با supplierId.",
    shape: { dealId: uuid("توافق"), supplierId: uuid("تأمین‌کنندهٔ درست").optional(), ...confirm },
    perm: "deals.manage", method: "POST", path: (a) => `/api/deals/${a.dealId}/review`, body: (a) => ({ supplierId: a.supplierId }),
    risk: async (a, call) => (a.supplierId ? `انتقال توافق ${a.dealId} (و اعتبار آن) به «${await nameOf(call, `/api/suppliers/${a.supplierId}`, (d) => d.name)}»` : null),
  },
  { name: "get_credits", title: "مانده اعتبار", description: "مانده اعتبار رسانه از لیست و پنل یکتانت؛ با supplierId یک تأمین‌کننده، وگرنه همهٔ دارای مانده.", shape: { supplierId: uuid("تأمین‌کننده").optional() }, ...READ, perm: "deals.view", method: "GET", path: () => "/api/credits", query: (a) => a },
  { name: "get_credit_ledger", title: "دفتر اعتبار", description: "ورودی/خروجی‌های اعتبار یک تأمین‌کننده.", shape: { supplierId: uuid("تأمین‌کننده") }, ...READ, perm: "deals.view", method: "GET", path: () => "/api/credits/ledger", query: (a) => a },
  {
    name: "credit_entry", title: "ثبت مصرف یا تعدیل اعتبار", description: "consume = مصرف اعتبار توسط تأمین‌کننده؛ adjust = تعدیل (increases=true افزایش، false کاهش). عدد مالی: پرریسک.",
    shape: { supplierId: uuid("تأمین‌کننده"), kind: z.enum(CREDIT_KINDS), entryType: z.enum(["consume", "adjust"]), amount: toman("مبلغ"), increases: z.boolean().optional(), occurredOn: iso("تاریخ").optional(), note: z.string().optional(), ...confirm },
    perm: "deals.manage", method: "POST", path: () => "/api/credits", body: ({ confirm_token: _c, ...rest }) => rest,
    risk: async (a, call) => `${a.entryType === "consume" ? "مصرف" : a.increases === false ? "کسر تعدیلی" : "افزایش تعدیلی"} ${fmtToman(a.amount)} از اعتبار ${a.kind === "list_media" ? "رسانه" : "پنل یکتانت"} «${await nameOf(call, `/api/suppliers/${a.supplierId}`, (d) => d.name)}»${a.note ? ` — ${a.note}` : ""}`,
  },
  { name: "list_barter_lists", title: "لیست‌های تهاتر", description: "نسخه‌های رپورتاژ و بک‌لینک با تعداد دامنه.", shape: {}, ...READ, perm: "deals.view", method: "GET", path: () => "/api/barter-lists" },
  {
    name: "check_domain_in_lists", title: "دامنه در لیست‌های فعال؟", description: "بررسی می‌کند دامنه در لیست‌های تهاتر فعال (رپورتاژ/بک‌لینک) هست یا نه.",
    shape: { domain: z.string() }, ...READ, perm: "deals.view",
    run: async (a, call) => {
      const d = normalizeDomain(a.domain);
      if (!d) return { status: 400, data: { error: "دامنه نامعتبر است" } };
      const lists = await call("GET", "/api/barter-lists");
      if (lists.status !== 200) return lists;
      const found: string[] = [];
      for (const l of (lists.data as any[]).filter((x) => x.isActive)) {
        const items = await call("GET", `/api/barter-lists/${l.id}/items`);
        if (items.status === 200 && (items.data as string[]).includes(d)) found.push(l.kind === "reportage" ? "رپورتاژ" : "بک‌لینک");
      }
      return { status: 200, data: { domain: d, inLists: found, inAnyList: found.length > 0 } };
    },
  },

  /* ---------- کمیسیون و تسویه ---------- */
  { name: "get_commission_rules", title: "قواعد کمیسیون", description: "قواعد فعلی و نسخه‌های هر پرداخت‌کننده (triboon، kousha).", shape: {}, ...READ, perm: "commissions.config", method: "GET", path: () => "/api/commissions/rules" },
  {
    name: "put_commission_rules", title: "ثبت نسخهٔ تازهٔ قواعد کمیسیون", description: "نسخهٔ جدید قواعد یک پرداخت‌کننده از تاریخ اجرا؛ قواعد به ترتیب اولویت، اولین منطبق برنده است. ماه بسته‌شده تغییر نمی‌کند. پرریسک.",
    shape: {
      payer: PAYER, effectiveFrom: iso("تاریخ اجرا"), note: z.string().optional(),
      rules: z.array(z.object({
        priority: z.number().int(), label: z.string(),
        conditions: z.object({ kinds: z.array(z.enum(DEAL_LINE_KINDS)).optional(), isAsset: z.boolean().optional(), recipientOrgs: z.array(z.string()).optional(), notRecipientOrgs: z.array(z.string()).optional(), resold: z.boolean().optional(), minAmount: z.number().int().optional(), maxAmount: z.number().int().optional(), specialistIds: z.array(z.string()).optional() }),
        ratePct: z.string().nullable().describe("درصد مثل \"3.5\"؛ یا null با fixedAmount"), fixedAmount: z.number().int().nullable(),
      })).max(50), ...confirm,
    },
    perm: "commissions.config", method: "PUT", path: (a) => `/api/commissions/rules/${a.payer}`, body: ({ payer: _p, confirm_token: _c, ...rest }) => rest,
    risk: (a) => `ثبت نسخهٔ تازهٔ قواعد کمیسیون «${a.payer === "triboon" ? "تریبون" : "کوشا"}» از ${a.effectiveFrom} با ${a.rules.length} قاعده: ${a.rules.map((r: any) => `${r.label} (${r.ratePct !== null ? `${r.ratePct}٪` : fmtToman(r.fixedAmount)})`).join("، ")}`,
  },
  {
    name: "preview_commission_rules", title: "پیش‌نمایش قواعد", description: "اثر قواعد پیشنهادی را روی توافق‌های یک ماه نسبت به قواعد فعلی نشان می‌دهد (ذخیره نمی‌کند).",
    shape: { payer: PAYER, period, rules: z.array(z.any()).max(50) }, ...READ, perm: "commissions.config", method: "POST", path: () => "/api/commissions/rules/preview", body: (a) => a,
  },
  { name: "get_pay_schemes", title: "طرح‌های پرداخت", description: "طرح فعلی و نسخه‌های هر کارشناس (حالت، حقوق، کف، پله‌ها، draw).", shape: {}, ...READ, perm: "commissions.config", method: "GET", path: () => "/api/commissions/schemes" },
  {
    name: "put_pay_scheme", title: "ثبت نسخهٔ طرح پرداخت", description: "طرح پرداخت یک کارشناس از تاریخ اجرا. پرریسک.",
    shape: {
      userId: uuid("کارشناس"), effectiveFrom: iso("تاریخ اجرا"),
      config: z.object({
        mode: z.enum(PAY_MODES), salary: z.number().int().min(0), baseKinds: z.array(z.enum(DEAL_LINE_KINDS)).min(1), floor: z.number().int().min(0),
        belowFloor: z.enum(["none", "warn", "prorate"]), tierMethod: z.enum(["total", "marginal"]), draw: z.enum(["none", "non_recoverable", "recoverable"]),
        tiers: z.array(z.object({ from: z.number().int().min(0), ratePct: z.string() })).max(12),
      }), ...confirm,
    },
    perm: "commissions.config", method: "PUT", path: (a) => `/api/commissions/schemes/${a.userId}`, body: ({ userId: _u, confirm_token: _c, ...rest }) => rest,
    risk: async (a, call) => `ثبت طرح پرداخت «${await nameOf(call, "/api/requests/assignees", (d) => d.find((u: any) => u.id === a.userId)?.name)}» از ${a.effectiveFrom}: حالت ${a.config.mode}، حقوق ${fmtToman(a.config.salary)}، کف ${fmtToman(a.config.floor)}، ${a.config.tiers.length} پله`,
  },
  {
    name: "simulate_pay", title: "شبیه‌ساز پرداخت", description: "طرح (ذخیره‌نشده) را روی اعداد دستی یا ماه واقعی (real) یک کارشناس اجرا می‌کند؛ خروجی خط‌به‌خط.",
    shape: { scheme: z.any().describe("همان ساختار config در put_pay_scheme"), sales: z.number().int().optional(), triboon: z.number().optional(), kousha: z.number().optional(), carryIn: z.number().optional(), real: z.object({ period, payeeId: uuid("کارشناس") }).optional() },
    ...READ, perm: "commissions.config", method: "POST", path: () => "/api/commissions/simulate", body: (a) => a,
  },
  { name: "list_commission_periods", title: "دوره‌های دارای کمیسیون", description: "دوره‌هایی که کمیسیون یا تسویه دارند.", shape: {}, ...READ, perm: "commissions.view", method: "GET", path: () => "/api/commissions/periods" },
  { name: "list_commission_entries", title: "کمیسیون توافق‌ها", description: "کمیسیون هر توافق در یک دوره به تفکیک پرداخت‌کننده، با پیشنهاد قواعد و override.", shape: { period, payeeId: uuid("کارشناس").optional() }, ...READ, perm: "commissions.view", method: "GET", path: () => "/api/commissions/entries", query: (a) => a },
  {
    name: "override_commission", title: "تغییر دستی کمیسیون یک توافق", description: "amount به تومان (اعشار مجاز) با دلیل؛ amount=null برمی‌گرداند به قواعد. پرریسک.",
    shape: { entryId: z.number().int(), amount: z.number().min(0).nullable(), reason: z.string().optional(), ...confirm },
    perm: "commissions.manage", method: "PATCH", path: (a) => `/api/commissions/entries/${a.entryId}`, body: (a) => ({ amount: a.amount, reason: a.reason }),
    risk: (a) => (a.amount === null ? `بازگرداندن کمیسیون ردیف ${a.entryId} به قواعد` : `تعیین دستی کمیسیون ردیف ${a.entryId} روی ${fmtToman(a.amount)} — دلیل: ${a.reason ?? "—"}`),
  },
  { name: "recompute_commissions", title: "محاسبهٔ دوبارهٔ کمیسیون ماه", description: "کمیسیون همهٔ توافق‌های یک دوره را از قواعد فعلی می‌سازد (overrideها می‌مانند).", shape: { period, ...confirm }, perm: "commissions.manage", method: "POST", path: () => "/api/commissions/recompute", body: (a) => ({ period: a.period }), risk: (a) => `محاسبهٔ دوبارهٔ کمیسیون همهٔ توافق‌های ${a.period}` },
  { name: "list_settlements", title: "تسویه‌های ماه", description: "تسویه هر کارشناس با خطوط، وضعیت و مبلغ نهایی (کارشناس فقط خودش).", shape: { period }, ...READ, perm: "commissions.view", method: "GET", path: () => "/api/settlements", query: (a) => a },
  { name: "generate_settlements", title: "ساخت پیش‌نویس تسویه", description: "پیش‌نویس تسویهٔ همهٔ کارشناسان ماه را از کمیسیون‌ها و طرح‌ها می‌سازد/به‌روز می‌کند (تأییدشده‌ها دست نمی‌خورند).", shape: { period, ...confirm }, perm: "commissions.manage", method: "POST", path: () => "/api/settlements/generate", body: (a) => ({ period: a.period }), risk: (a) => `ساخت/به‌روزرسانی پیش‌نویس تسویهٔ ${a.period} برای همهٔ کارشناسان` },
  {
    name: "add_settlement_line", title: "افزودن خط دستی به تسویه", description: "پیش‌پرداخت، بازپرداخت، کسر بدهی و … در تسویهٔ پیش‌نویس؛ amount علامت‌دار (منفی = کسر). پرریسک.",
    shape: { settlementId: z.number().int(), type: z.enum(LINE_TYPES), payer: PAYER.nullable().optional(), amount: z.number(), label: z.string().min(2), ...confirm },
    perm: "commissions.manage", method: "POST", path: (a) => `/api/settlements/${a.settlementId}/lines`, body: ({ settlementId: _s, confirm_token: _c, ...rest }) => rest,
    risk: (a) => `افزودن خط «${a.label}» (${a.type}) به مبلغ ${fmtToman(a.amount)} به تسویهٔ ${a.settlementId}`,
  },
  { name: "remove_settlement_line", title: "حذف خط دستی تسویه", description: "فقط خطوط دستی در تسویهٔ پیش‌نویس. پرریسک.", shape: { settlementId: z.number().int(), lineId: z.number().int(), ...confirm }, perm: "commissions.manage", destructive: true, method: "DELETE", path: (a) => `/api/settlements/${a.settlementId}/lines/${a.lineId}`, risk: (a) => `حذف خط ${a.lineId} از تسویهٔ ${a.settlementId}` },
  ...(["manager-approve", "finance-approve", "pay", "reopen", "reverse-payment"] as const).map((act): ToolDef => ({
    name: `settlement_${act.replace("-", "_")}`,
    title: { "manager-approve": "تأیید مدیر تسویه", "finance-approve": "تأیید مالی تسویه", pay: "ثبت پرداخت تسویه", reopen: "بازگشت تسویه به پیش‌نویس", "reverse-payment": "برگشت پرداخت تسویه" }[act],
    description: { "manager-approve": "پیش‌نویس ← تأیید مدیر.", "finance-approve": "تأیید مدیر ← تأیید مالی.", pay: "تأیید مالی ← پرداخت‌شده (paidOn، method: bank|cash|other، reference اختیاری).", reopen: "برگشت به پیش‌نویس قبل از پرداخت؛ reason الزامی.", "reverse-payment": "برگشت پرداخت‌شده به تأیید مالی (فیش برگشت خورد یا اشتباه ثبت شد)؛ reason الزامی." }[act] + " هیچ‌کس تسویهٔ خودش را تأیید یا پرداخت نمی‌کند. expectedTotal مبلغ دیده‌شده را قفل می‌کند. پرریسک.",
    shape: {
      settlementId: z.number().int(), expectedTotal: z.number().int().optional().describe("مبلغ نهایی که دیده‌اید؛ اگر عوض شده باشد رد می‌شود"),
      note: z.string().max(500).optional(), reason: z.string().max(500).optional().describe("برای reopen و reverse-payment الزامی"),
      ...(act === "pay" ? { paidOn: iso("تاریخ پرداخت").optional(), method: z.enum(["bank", "cash", "other"]).optional(), reference: z.string().max(100).optional() } : {}), ...confirm,
    },
    perm: act === "manager-approve" || act === "reopen" ? "commissions.approve.manager" : "commissions.approve.finance",
    method: "POST", path: (a) => `/api/settlements/${a.settlementId}/${act}`, body: ({ settlementId: _s, confirm_token: _c, ...rest }) => rest,
    risk: async (a, call) => {
      return `${{ "manager-approve": "تأیید مدیر", "finance-approve": "تأیید مالی", pay: "ثبت پرداخت", reopen: "بازگرداندن به پیش‌نویس", "reverse-payment": "برگشت پرداخت" }[act]} تسویهٔ شمارهٔ ${a.settlementId}${await settlementBrief(call, a.settlementId)}${a.reason ? ` — دلیل: ${a.reason}` : ""}`;
    },
  })),

  /* ---------- گزارش‌ها و پایش ---------- */
  { name: "get_dashboard", title: "داشبورد", description: "KPIهای ماه، قیف، پیگیری‌های پیش رو، نیازهای اخیر و فعالیت‌ها.", shape: {}, ...READ, perm: "dashboard.view", method: "GET", path: () => "/api/dashboard" },
  {
    name: "get_performance_report", title: "گزارش عملکرد تیم", description: "گزارش روزانه/هفتگی(شنبه تا جمعه)/ماهانه/جامع/سفارشی: تماس، نرخ پاسخ، توافق، سرنخ فعال، عقب‌افتاده به تفکیک کارشناس + سری زمانی + قیف + وضعیت نیازها.",
    shape: { range: z.enum(["day", "week", "month", "all", "custom"]).optional(), at: iso("روز مرجع").optional(), from: iso("شروع (custom)").optional(), to: iso("پایان (custom، شامل)").optional(), userId: uuid("کارشناس").optional() },
    ...READ, perm: "reports.view", method: "GET", path: () => "/api/reports/performance", query: (a) => a,
  },
  {
    name: "get_audit_log", title: "تاریخچهٔ تغییرات", description: "چه کسی، چه زمانی، از کجا (web/mcp) چه کرد. فیلتر entity، entityId، actorId، via، since؛ deletions=1 فقط حذف/بایگانی/ابطال؛ offset برای صفحه‌بندی.",
    shape: { entity: z.string().optional(), entityId: z.string().optional(), actorId: uuid("کاربر").optional(), via: z.enum(["web", "mcp"]).optional(), since: z.string().optional(), deletions: z.union([z.literal("1"), z.literal("true")]).optional(), limit: z.number().int().min(1).max(200).optional(), offset: z.number().int().min(0).optional() },
    ...READ, perm: "settings.view", method: "GET", path: () => "/api/audit", query: (a) => a,
  },
];

async function settlementBrief(call: Client, id: number): Promise<string> {
  // تسویه‌ها بر اساس دوره فهرست می‌شوند؛ از دوره‌های اخیر جست‌وجو می‌کنیم
  const periods = await call("GET", "/api/commissions/periods");
  for (const p of ((periods.data as string[]) ?? []).slice(0, 6)) {
    const r = await call("GET", "/api/settlements", { query: { period: p } });
    const s = (r.data as any[])?.find?.((x) => x.id === id);
    if (s) return ` — ${s.payee}، دورهٔ ${s.period}، مبلغ نهایی ${fmtToman(s.roundedTotal)} (وضعیت فعلی: ${s.status})`;
  }
  return "";
}
