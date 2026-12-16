import { sql } from "drizzle-orm";
import {
  type AnyPgColumn, bigint, bigserial, boolean, check, customType, date, index, integer, jsonb, numeric, pgEnum, pgTable, primaryKey, real, serial, text, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import { ACK_STATES, ASSET_KINDS, CALL_OUTCOMES, ENTRY_TYPES, FACILITY_BASES, FACILITY_DIRECTIONS, FACILITY_STATUSES, LINE_TYPES, ROLES, type JobProgress, type PayScheme, type RuleConditions, type ScoringConfig, type SeoFacts } from "@triboon/shared";

export interface PartnerInfo {
  category: string | null;
  totalToman: number | null;
  netToman: number | null;
  firstCooperation: string | null;
  lastCooperation: string | null;
  requesters: string | null;
}

export const roleEnum = pgEnum("role", ROLES);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/** سازمان‌های گروه: تریبون، آویشه، ایماژ، یکتانت، کوشا/شخصی. */
export const organizations = pgTable("organizations", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** همیشه با حروف کوچک ذخیره می‌شود. */
  username: text("username").notNull().unique(),
  /** برای بازیابی رمز؛ با حروف کوچک ذخیره می‌شود و اختیاری است (چند NULL مجاز است). */
  email: text("email").unique(),
  name: text("name").notNull(),
  role: roleEnum("role").notNull(),
  organizationId: integer("organization_id").references(() => organizations.id),
  passwordHash: text("password_hash").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  /** حذف منطقی: هویت تاریخی حفظ می‌شود، اما حساب دیگر قابل فعال‌سازی نیست. */
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  /** شمارهٔ آواتار پیش‌فرض انتخاب‌شده (۰ تا ۴۷)؛ null = خودکار از روی نام. */
  avatarPick: integer("avatar_pick"),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [check("users_deleted_inactive_ck", sql`${t.deletedAt} is null or not ${t.isActive}`)]);

/** عکس پروفایل؛ جدا از users نگه داشته می‌شود تا ردیف کاربر و audit سنگین نشود. */
export const userAvatars = pgTable("user_avatars", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  mime: text("mime").notNull(),
  data: bytea("data").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** شناسهٔ نشست = sha256 توکن کوکی؛ خود توکن هیچ‌جا ذخیره نمی‌شود. */
export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  userAgent: text("user_agent"),
  /** اگر نشست از «پنل توسعه‌دهنده» ساخته شده باشد، شناسهٔ مدیری که جای کاربر وارد شده است. */
  impersonatorId: uuid("impersonator_id").references(() => users.id, { onDelete: "cascade" }),
}, (t) => [index("sessions_user_idx").on(t.userId)]);

/** توکن بازیابی رمز؛ مثل نشست فقط sha256 توکن ذخیره می‌شود و هر توکن یک‌بار مصرف است. */
export const passwordResets = pgTable("password_resets", {
  id: text("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("password_resets_user_idx").on(t.userId)]);

/** تنظیمات کلید/مقدار؛ مقدار secret فقط رمزنگاری‌شده در `secret_ciphertext`. */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value"),
  secretCiphertext: text("secret_ciphertext"),
  updatedBy: uuid("updated_by").references(() => users.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const auditLog = pgTable("audit_log", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  actorId: uuid("actor_id").references(() => users.id),
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  entityId: text("entity_id"),
  before: jsonb("before"),
  after: jsonb("after"),
  /** web | mcp؛ اگر از MCP آمده باشد نام ابزار در tool می‌آید */
  via: text("via").notNull().default("web"),
  tool: text("tool"),
  at: timestamp("at", { withTimezone: true }).notNull().default(sql`now()`),
}, (t) => [index("audit_entity_idx").on(t.entity, t.entityId)]);

/* ---------- فاز ۱: تأمین‌کننده، نیاز، تماس ---------- */
export const categories = pgTable("categories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  sortOrder: integer("sort_order").notNull().default(0),
  /** دسته‌بندی دوسطحی: زیردسته به دستهٔ سطح‌اول اشاره می‌کند (عمق در API کنترل می‌شود) */
  parentId: integer("parent_id").references((): AnyPgColumn => categories.id),
  /** کلیدواژه و مترادف؛ در شباهت متنی و عبارت‌های کشف به‌کار می‌رود */
  keywords: text("keywords").array().notNull().default(sql`'{}'::text[]`),
  /** شناسهٔ عددی دسته در ترب و ایمالز؛ نتایج بازار را به همین دسته محدود می‌کند */
  torobRef: text("torob_ref"),
  emallsRef: text("emalls_ref"),
});

export const products = pgTable("products", {
  id: serial("id").primaryKey(),
  /** نام استاندارد محصول */
  name: text("name").notNull().unique(),
  categoryId: integer("category_id").references(() => categories.id),
  keywords: text("keywords").array().notNull().default(sql`'{}'::text[]`),
});

/** نام‌های آزاد/غلط‌املایی که به یک محصول استاندارد نگاشت می‌شوند. کلید = squashKey(alias) */
export const productAliases = pgTable("product_aliases", {
  key: text("key").primaryKey(),
  alias: text("alias").notNull(),
  productId: integer("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
});

export const sourceEnum = pgEnum("data_source", ["import", "manual", "ai", "partners"]);
/** `new` فقط برای سازگاری با داده و تاریخچهٔ قدیمی در enum مانده؛ سرنخ تازه همیشه `queued` است. */
export const stageEnum = pgEnum("lead_stage", ["new", "queued", "contacted", "negotiating", "meeting", "draft", "won", "lost"]);
export const meetingStatusEnum = pgEnum("meeting_status", ["pending_schedule", "scheduled", "held", "cancelled"]);
export const outcomeEnum = pgEnum("call_outcome", CALL_OUTCOMES);
export const channelEnum = pgEnum("contact_channel", ["tel", "whatsapp", "meet"]);

export const suppliers = pgTable("suppliers", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** squashKey(name)؛ برای یافتن تکراری وقتی دامنه نیست */
  nameKey: text("name_key").notNull(),
  domain: text("domain"),
  city: text("city"),
  source: sourceEnum("source").notNull().default("manual"),
  doNotContact: boolean("do_not_contact").notNull().default(false),
  yektanetAdvertiserId: text("yektanet_advertiser_id"),
  /** در گزارش «ارزش تهاتر برای یکتانت» آمده؛ یعنی یکتانت با این شرکت تهاتر کرده (بدون مبلغ) */
  yektanetBarter: boolean("yektanet_barter").notNull().default(false),
  crmExternalId: text("crm_external_id"),
  /** سابقهٔ پارتنر تهاتری از فایل «مشتریان تهاتری»: دسته، مبلغ کل/خالص (تومان)، اولین/آخرین همکاری، درخواست‌دهندگان */
  partnerInfo: jsonb("partner_info").$type<PartnerInfo | null>(),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("suppliers_domain_uq").on(t.domain),
  index("suppliers_name_key_idx").on(t.nameKey),
]);

export const supplierProducts = pgTable("supplier_products", {
  supplierId: uuid("supplier_id").notNull().references(() => suppliers.id, { onDelete: "cascade" }),
  productId: integer("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  /** manual | deal | import | ai: برچسب از کجا آمده */
  source: text("source").notNull().default("manual"),
}, (t) => [primaryKey({ columns: [t.supplierId, t.productId] }), index("supplier_products_product_idx").on(t.productId)]);

/** پیشنهاد برچسب محصول برای تأمین‌کننده (از سرنخ یا هوش مصنوعی)؛ با تأیید یک کاربر به supplier_products می‌رود. ردشده‌ها می‌مانند تا دوباره پیشنهاد نشوند. */
export const supplierProductSuggestions = pgTable("supplier_product_suggestions", {
  supplierId: uuid("supplier_id").notNull().references(() => suppliers.id, { onDelete: "cascade" }),
  productId: integer("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  source: text("source").notNull(),
  confidence: real("confidence"),
  reason: text("reason"),
  status: text("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.supplierId, t.productId] })]);

export const contacts = pgTable("contacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  supplierId: uuid("supplier_id").notNull().references(() => suppliers.id, { onDelete: "cascade" }),
  name: text("name"),
  role: text("role"),
  /** شمارهٔ نرمال (۰۹…) یا null */
  phone: text("phone"),
  /** متن اصلی وقتی شماره نامعتبر/ناقص است (برای بازبینی) */
  phoneRaw: text("phone_raw"),
  /** داخلی خط ثابت (فقط رقم، اختیاری) */
  phoneExtension: text("phone_extension"),
  /** نام شخص پشت داخلی (با آقای/خانم در صورت انتخاب عنوان) */
  attnName: text("attn_name"),
  channel: channelEnum("channel").notNull().default("tel"),
}, (t) => [index("contacts_supplier_idx").on(t.supplierId), index("contacts_phone_idx").on(t.phone)]);

export const requestStatusEnum = pgEnum("request_status", ["open", "in_progress", "done", "cancelled"]);

/** هدف‌های نیاز؛ فقط برچسب است و ادمین می‌تواند اضافه یا غیرفعال کند. کلیدِ ثابت در barter_requests.purpose ذخیره می‌شود. */
export const requestPurposes = pgTable("request_purposes", {
  key: text("key").primaryKey(),
  label: text("label").notNull().unique(),
  sortOrder: integer("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
});

export const barterRequests = pgTable("barter_requests", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  organizationId: integer("organization_id").references(() => organizations.id),
  purpose: text("purpose").notNull().default("unknown"),
  title: text("title").notNull(),
  productId: integer("product_id").references(() => products.id),
  categoryId: integer("category_id").references(() => categories.id),
  quantity: text("quantity"),
  estimatedValue: bigint("estimated_value", { mode: "number" }),
  /** اولویت (low|medium|high|urgent)، نوع (goods|service|both) و تاریخ مدنظر برای تحویل‌گرفتنِ کالا یا خدمت */
  priority: text("priority").notNull().default("medium"),
  kind: text("kind"),
  dueDate: date("due_date"),
  /** توضیحات بیشتر و لینک‌های مرجع (مثلاً صفحهٔ محصول مدنظر) */
  description: text("description"),
  links: jsonb("links").$type<{ url: string; title: string | null }[]>().notNull().default(sql`'[]'::jsonb`),
  /** عبارت‌های دقیق جست‌وجو برای کشف؛ محصول فقط دسته‌بندی است و برای جست‌وجو معمولاً کلی است */
  searchQueries: text("search_queries").array().notNull().default(sql`'{}'::text[]`),
  /** پاسخ سوال‌های روشن‌ساز پیش از کشف هوشمند */
  discoveryBrief: jsonb("discovery_brief").$type<{ answers: { question: string; answer: string }[]; at: string; by: string | null } | null>(),
  source: sourceEnum("source").notNull().default("manual"),
  /** مسئول نیاز؛ سرنخ‌های تازه به‌صورت پیش‌فرض به او می‌رسند */
  assigneeId: uuid("assignee_id").references(() => users.id),
  assignedBy: uuid("assigned_by").references(() => users.id),
  assignedAt: timestamp("assigned_at", { withTimezone: true }),
  status: requestStatusEnum("status").notNull().default("open"),
  /** آرشیو: پرچم جدا از وضعیت؛ نیاز از فهرست‌ها و آمار کنار می‌رود ولی سابقه می‌ماند و قابل بازگردانی است. */
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  archivedBy: uuid("archived_by").references(() => users.id),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("requests_assignee_idx").on(t.assigneeId),
  index("requests_archived_idx").on(t.archivedAt),
  index("requests_org_purpose_product_idx").on(t.organizationId, t.purpose, t.productId),
]);

/** محصولات یک نیاز (چندتایی). barter_requests.product_id همان «محصول اصلی» (اولین) است. */
export const requestProducts = pgTable("request_products", {
  requestId: integer("request_id").notNull().references(() => barterRequests.id, { onDelete: "cascade" }),
  productId: integer("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.requestId, t.productId] })]);

/** پیوست‌های نیاز (عکس و PDF)؛ حجم کم است و در خود دیتابیس می‌ماند تا پشتیبان‌گیری یکجا باشد. */
export const requestAttachments = pgTable("request_attachments", {
  id: serial("id").primaryKey(),
  requestId: integer("request_id").notNull().references(() => barterRequests.id, { onDelete: "cascade" }),
  filename: text("filename").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  uploadedBy: uuid("uploaded_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("request_attachments_request_idx").on(t.requestId)]);

export const leads = pgTable("leads", {
  id: uuid("id").primaryKey().defaultRandom(),
  requestId: integer("request_id").notNull().references(() => barterRequests.id),
  supplierId: uuid("supplier_id").notNull().references(() => suppliers.id),
  ownerId: uuid("owner_id").references(() => users.id),
  stage: stageEnum("stage").notNull().default("queued"),
  nextFollowUpAt: timestamp("next_follow_up_at", { withTimezone: true }),
  /** بایگانی: سرنخ از پایپ‌لاین، داشبورد و صف تماس بیرون می‌رود ولی مرحله و تاریخچه‌اش می‌ماند. */
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  loseReason: text("lose_reason"),
  loseNote: text("lose_note"),
  /** احتمال موفقیت سرنخ (۰ تا ۱۰۰؛ معمولاً ۲۵، ۵۰، ۷۵، ۹۰ یا null) */
  winProbability: integer("win_probability"),
  /** مبلغ تقریبی توافق در لحظهٔ موفق‌شدن (تومان؛ صرفاً برآوردی و بدون اثر مالی/کمیسیونی تا ثبت توافق) */
  wonEstimatedAmount: bigint("won_estimated_amount", { mode: "number" }),
  /** خلاصهٔ کوتاه توافق در لحظهٔ موفق‌شدن */
  wonNote: text("won_note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("leads_request_supplier_uq").on(t.requestId, t.supplierId),
  index("leads_follow_up_idx").on(t.nextFollowUpAt),
]);

/** جلسه‌های یک سرنخ؛ چندتا برای هر سرنخ و ثبت جلسهٔ تازه قبلی‌ها را تغییر نمی‌دهد. زمان اختیاری است. */
export const leadMeetings = pgTable("lead_meetings", {
  id: serial("id").primaryKey(),
  leadId: uuid("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
  status: meetingStatusEnum("status").notNull().default("pending_schedule"),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  notes: text("notes"),
  result: text("result"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("lead_meetings_lead_idx").on(t.leadId, t.createdAt)]);

export const callLogs = pgTable("call_logs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  leadId: uuid("lead_id").references(() => leads.id),
  supplierId: uuid("supplier_id").notNull().references(() => suppliers.id),
  contactId: uuid("contact_id").references(() => contacts.id),
  userId: uuid("user_id").references(() => users.id),
  /** زمان تماس. در داده‌های import همان زمان ثبت ردیف در اکسل است (نه لزوماً زمان تماس). */
  calledAt: timestamp("called_at", { withTimezone: true }),
  dateUnknown: boolean("date_unknown").notNull().default(false),
  outcome: outcomeEnum("outcome").notNull().default("unknown"),
  note: text("note"),
  source: sourceEnum("source").notNull().default("manual"),
  /** شمارهٔ ردیف در فایل import (برای ردیابی و جلوگیری از import دوباره) */
  importRow: integer("import_row"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("calls_supplier_idx").on(t.supplierId, t.calledAt),
  index("calls_lead_idx").on(t.leadId),
  index("calls_user_day_idx").on(t.userId, t.calledAt),
  uniqueIndex("calls_import_row_uq").on(t.source, t.importRow),
]);

/** پیام (واتساپ، تلگرام، پیامک…) و یادداشتِ آزاد روی سرنخ؛ تماس نیستند و در آمار تماس نمی‌آیند. */
export const leadNotes = pgTable("lead_notes", {
  id: serial("id").primaryKey(),
  leadId: uuid("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
  supplierId: uuid("supplier_id").notNull().references(() => suppliers.id),
  contactId: uuid("contact_id").references(() => contacts.id),
  userId: uuid("user_id").references(() => users.id),
  /** message | note */
  kind: text("kind").notNull(),
  /** برای پیام: whatsapp | telegram | sms | email | other */
  channel: text("channel"),
  /** برای پیام: out = ما فرستادیم، in = آن‌ها پیام دادند */
  direction: text("direction"),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("lead_notes_lead_idx").on(t.leadId, t.createdAt)]);

/** گفتگوی تیمی روی یک فرصت فروش؛ جدا از یادداشت تماسی lead_notes. */
export const leadComments = pgTable("lead_comments", {
  id: serial("id").primaryKey(),
  leadId: uuid("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id),
  parentId: integer("parent_id").references((): AnyPgColumn => leadComments.id, { onDelete: "set null" }),
  threadAnchorType: text("thread_anchor_type"),
  threadAnchorId: text("thread_anchor_id"),
  replyToType: text("reply_to_type"),
  replyToId: text("reply_to_id"),
  body: text("body").notNull(),
  editedAt: timestamp("edited_at", { withTimezone: true }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("lead_comments_lead_idx").on(t.leadId, t.createdAt)]);

/** لایک/دیسلایک روی پیام یا رویداد تاریخچهٔ همان سرنخ. */
export const leadReactions = pgTable("lead_reactions", {
  id: serial("id").primaryKey(),
  leadId: uuid("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  userId: uuid("user_id").notNull().references(() => users.id),
  kind: text("kind").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("lead_reactions_user_target_uq").on(t.targetType, t.targetId, t.userId),
  index("lead_reactions_lead_idx").on(t.leadId),
]);

/* ---------- فاز ۲: لیست تهاتر، توافق، دفتر اعتبار ---------- */
export const listKindEnum = pgEnum("barter_list_kind", ["reportage", "backlink"]);
export const dealLineKindEnum = pgEnum("deal_line_kind", ["list_media", "yektanet_panel", "cash_received", "other"]);
export const usageEnum = pgEnum("goods_usage", ["unknown", "used", "unused"]);
export const ledgerTypeEnum = pgEnum("ledger_entry_type", ["grant", "consume", "adjust"]);

/** لیست رپورتاژ/بک‌لینک؛ هر نسخه جدا نگه داشته می‌شود و هیچ‌وقت حذف نمی‌شود. */
export const barterLists = pgTable("barter_lists", {
  id: serial("id").primaryKey(),
  kind: listKindEnum("kind").notNull(),
  title: text("title").notNull(),
  effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
  sourceFile: text("source_file"),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const barterListItems = pgTable("barter_list_items", {
  listId: integer("list_id").notNull().references(() => barterLists.id, { onDelete: "cascade" }),
  domain: text("domain").notNull(),
}, (t) => [primaryKey({ columns: [t.listId, t.domain] })]);

export const deals = pgTable("deals", {
  id: uuid("id").primaryKey().defaultRandom(),
  supplierId: uuid("supplier_id").notNull().references(() => suppliers.id),
  leadId: uuid("lead_id").references(() => leads.id),
  /** سازمان ذی‌نفع/تحویل‌گیرندهٔ کالا (تریبون، آویشه، کوشا…) */
  recipientOrgId: integer("recipient_org_id").references(() => organizations.id),
  /** همهٔ گیرندگان؛ recipientOrgId همان اولی است و کمیسیون با آن حساب می‌شود */
  recipientOrgIds: integer("recipient_org_ids").array().notNull().default(sql`'{}'::integer[]`),
  specialistId: uuid("specialist_id").references(() => users.id),
  /** روز توافق (میلادی)؛ قابل ویرایش */
  dealDate: date("deal_date", { mode: "string" }).notNull(),
  /** ماه شمسی تسویه، مثل 1405-05؛ پیش‌فرض از dealDate */
  period: text("period").notNull(),
  goods: text("goods"),
  note: text("note"),
  isAsset: boolean("is_asset").notNull().default(false),
  /** نقدی که روی تهاتر پرداخت شده؛ جزو پایهٔ کمیسیون نیست */
  cashPaidAmount: bigint("cash_paid_amount", { mode: "number" }).notNull().default(0),
  resoldTo: text("resold_to"),
  usage: usageEnum("usage").notNull().default("unknown"),
  source: sourceEnum("source").notNull().default("manual"),
  importKey: text("import_key"),
  /** درجهٔ اطمینان تطبیق نام توافق با تأمین‌کننده در import: verified | name | new؛ ثبت دستی = null. `reviewedAt` بعد از بازبینی پر می‌شود. */
  matchConfidence: text("match_confidence"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  /** کمیسیون‌هایی که در اکسل بوده (تومان، بدون گرد کردن)؛ مرجع تست‌های فاز ۳ */
  legacyCommissionTriboon: numeric("legacy_commission_triboon", { precision: 18, scale: 3 }),
  legacyCommissionKousha: numeric("legacy_commission_kousha", { precision: 18, scale: 3 }),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("deals_import_key_uq").on(t.source, t.importKey),
  index("deals_period_idx").on(t.period),
  index("deals_supplier_idx").on(t.supplierId),
]);

export const dealLines = pgTable("deal_lines", {
  id: serial("id").primaryKey(),
  dealId: uuid("deal_id").notNull().references(() => deals.id, { onDelete: "cascade" }),
  kind: dealLineKindEnum("kind").notNull(),
  amount: bigint("amount", { mode: "number" }).notNull(),
  /** سازمان ارائه‌دهندهٔ اعتبار/Benefit Provider */
  providerOrgId: integer("provider_org_id").references(() => organizations.id),
  /** برای list_media: لیست و نوعش */
  barterListId: integer("barter_list_id").references(() => barterLists.id),
  listKind: listKindEnum("list_kind"),
}, (t) => [index("deal_lines_deal_idx").on(t.dealId)]);

/** دفتر اعتبار: مانده = grant − consume ± adjust به ازای تأمین‌کننده و نوع اعتبار (list_media | yektanet_panel). */
export const creditLedger = pgTable("credit_ledger", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  supplierId: uuid("supplier_id").notNull().references(() => suppliers.id),
  kind: dealLineKindEnum("kind").notNull(),
  entryType: ledgerTypeEnum("entry_type").notNull(),
  /** همیشه مثبت؛ علامت از entryType می‌آید (adjust: مثبت = افزایش مانده، منفی با فیلد signed) */
  amount: bigint("amount", { mode: "number" }).notNull(),
  /** فقط برای adjust: جهت تعدیل */
  increases: boolean("increases").notNull().default(true),
  dealId: uuid("deal_id").references(() => deals.id, { onDelete: "set null" }),
  occurredOn: date("occurred_on", { mode: "string" }).notNull(),
  note: text("note"),
  /** کلید یکتا برای ردیف‌های واردشده (مثلاً «yektanet:<id>») تا import دوباره تکرار نشود */
  importKey: text("import_key"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("ledger_supplier_idx").on(t.supplierId, t.kind),
  uniqueIndex("ledger_import_key_uq").on(t.importKey),
]);

/* ---------- فاز ۳: کمیسیون و تسویه ---------- */
export const payerEnum = pgEnum("payer", ["triboon", "kousha"]);
export const settlementStatusEnum = pgEnum("settlement_status", ["draft", "manager_approved", "finance_approved", "paid"]);
export const lineTypeEnum = pgEnum("settlement_line_type", LINE_TYPES);

/** هر ذخیره، یک نسخهٔ تازه از قواعدِ یک پرداخت‌کننده است؛ نسخهٔ مؤثر = آخرین effectiveFrom ≤ تاریخ توافق. */
export const commissionRuleSets = pgTable("commission_rule_sets", {
  id: serial("id").primaryKey(),
  payer: payerEnum("payer").notNull(),
  effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
  note: text("note"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("rule_sets_payer_idx").on(t.payer, t.effectiveFrom)]);

export const commissionRules = pgTable("commission_rules", {
  id: serial("id").primaryKey(),
  ruleSetId: integer("rule_set_id").notNull().references(() => commissionRuleSets.id, { onDelete: "cascade" }),
  priority: integer("priority").notNull(),
  label: text("label").notNull(),
  conditions: jsonb("conditions").$type<RuleConditions>().notNull().default({}),
  ratePct: numeric("rate_pct", { precision: 7, scale: 4 }),
  fixedAmount: bigint("fixed_amount", { mode: "number" }),
});

/** طرح پرداخت هر کاربر؛ نسخه‌دار با effectiveFrom. */
export const paySchemes = pgTable("pay_schemes", {
  id: serial("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id),
  effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
  config: jsonb("config").$type<PayScheme>().notNull(),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("pay_schemes_user_idx").on(t.userId, t.effectiveFrom)]);

/** کمیسیون هر توافق به ازای هر پرداخت‌کننده. مبالغ میلی‌تومان (هزارم تومان) و صحیح‌اند. */
export const commissionEntries = pgTable("commission_entries", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  dealId: uuid("deal_id").notNull().references(() => deals.id, { onDelete: "cascade" }),
  payer: payerEnum("payer").notNull(),
  payeeId: uuid("payee_id").notNull().references(() => users.id),
  period: text("period").notNull(),
  base: bigint("base", { mode: "number" }).notNull(),
  suggestedMilli: bigint("suggested_milli", { mode: "bigint" }).notNull(),
  breakdown: jsonb("breakdown").$type<{ kind: string; amount: number; ruleLabel: string | null; ratePct: string | null; fixed: number | null; milli: string }[]>().notNull().default([]),
  ruleSetId: integer("rule_set_id").references(() => commissionRuleSets.id),
  /** مبلغ دستی به‌جای پیشنهاد قواعد (با دلیل الزامی) */
  overrideMilli: bigint("override_milli", { mode: "bigint" }),
  overrideReason: text("override_reason"),
  overrideBy: uuid("override_by").references(() => users.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("entries_deal_payer_uq").on(t.dealId, t.payer),
  index("entries_period_idx").on(t.period, t.payeeId),
]);

export const settlements = pgTable("settlements", {
  id: serial("id").primaryKey(),
  period: text("period").notNull(),
  payeeId: uuid("payee_id").notNull().references(() => users.id),
  status: settlementStatusEnum("status").notNull().default("draft"),
  totalMilli: bigint("total_milli", { mode: "bigint" }).notNull().default(sql`0`),
  /** مبلغ نهایی گردشده به تومان صحیح (طبق تنظیم گرد کردن) */
  roundedTotal: bigint("rounded_total", { mode: "number" }).notNull().default(0),
  warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
  schemeSnapshot: jsonb("scheme_snapshot").$type<PayScheme | null>(),
  managerApprovedBy: uuid("manager_approved_by").references(() => users.id),
  managerApprovedAt: timestamp("manager_approved_at", { withTimezone: true }),
  financeApprovedBy: uuid("finance_approved_by").references(() => users.id),
  financeApprovedAt: timestamp("finance_approved_at", { withTimezone: true }),
  paidBy: uuid("paid_by").references(() => users.id),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  /** تاریخ واقعی پرداخت، روش و شمارهٔ پیگیری/فیش (برای تطبیق با بانک) */
  paidOn: date("paid_on", { mode: "string" }),
  paymentMethod: text("payment_method"),
  paymentRef: text("payment_ref"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("settlements_period_payee_uq").on(t.period, t.payeeId)]);

/** دفتر رویدادهای تسویه: هر تأیید، پرداخت، برگشت، خط دستی و یادداشت با کاربر، زمان و دلیل؛ هرگز حذف نمی‌شود. */
export const settlementEvents = pgTable("settlement_events", {
  id: serial("id").primaryKey(),
  settlementId: integer("settlement_id").notNull().references(() => settlements.id, { onDelete: "cascade" }),
  /** manager_approve | finance_approve | pay | reopen | reverse_payment | line_added | line_removed | note */
  type: text("type").notNull(),
  fromStatus: text("from_status"),
  toStatus: text("to_status"),
  actorId: uuid("actor_id").references(() => users.id),
  note: text("note"),
  extra: jsonb("extra").$type<Record<string, unknown> | null>(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("settlement_events_idx").on(t.settlementId, t.at)]);

export const settlementLines = pgTable("settlement_lines", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  settlementId: integer("settlement_id").notNull().references(() => settlements.id, { onDelete: "cascade" }),
  type: lineTypeEnum("type").notNull(),
  payer: payerEnum("payer"),
  /** علامت‌دار: مثبت = پرداخت به کارشناس، منفی = کسر */
  amountMilli: bigint("amount_milli", { mode: "bigint" }).notNull(),
  label: text("label").notNull(),
  manual: boolean("manual").notNull().default(false),
  /** اصلاحیه: ماه بسته‌شده‌ای که این تغییر از آن آمده */
  sourceSettlementId: integer("source_settlement_id").references(() => settlements.id, { onDelete: "set null" }),
  dealId: uuid("deal_id").references(() => deals.id, { onDelete: "set null" }),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("lines_settlement_idx").on(t.settlementId)]);

/* ---------- فاز ۴: کشف از وب و هوش مصنوعی ---------- */
export const discoveryStatusEnum = pgEnum("discovery_status", ["running", "done", "failed", "waiting_agent", "cancelled", "queued"]);
export const candidateStatusEnum = pgEnum("candidate_status", ["pending", "approved", "rejected", "saved"]);

/** ارائهدهندهٔ هوش مصنوعی سفارشی (سازگار با OpenAI)؛ فقط یکی active است و با اتمام اعتبار exhausted می‌شود */
export const aiProviders = pgTable("ai_providers", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  baseUrl: text("base_url").notNull(),
  secretCiphertext: text("secret_ciphertext"),
  /** نگاشت نقش به شناسهٔ مدل همین ارائه‌دهنده: main | light | suggest | search */
  models: jsonb("models").$type<Record<string, string>>().notNull().default({}),
  /** tools: سرچ وب با tools:[{type:"web_search"}]؛ none: پشتیبانی نمی‌شود */
  webSearch: text("web_search").notNull().default("tools"),
  balancePath: text("balance_path"),
  /** inactive | active | exhausted */
  status: text("status").notNull().default("inactive"),
  statusReason: text("status_reason"),
  statusAt: timestamp("status_at", { withTimezone: true }),
  lastBalance: numeric("last_balance", { precision: 20, scale: 2 }),
  lastBalanceAt: timestamp("last_balance_at", { withTimezone: true }),
  /** قیمت دلاری هر ۱ میلیون واحد اعتبار؛ خالی = نامعلوم (هزینه صفر ثبت می‌شود) */
  usdPerMillion: numeric("usd_per_million", { precision: 12, scale: 6 }),
  /** بیشترین موجودی دیده‌شده؛ مخرج نوار پیشرفت موجودی */
  balancePeak: numeric("balance_peak", { precision: 20, scale: 2 }),
  /** سطح استدلال که با هر پرسش فرستاده می‌شود: low | medium | high؛ خالی = پیش‌فرض سرویس */
  reasoningEffort: text("reasoning_effort"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by").references(() => users.id),
}, (t) => [uniqueIndex("ai_providers_one_active_idx").on(t.status).where(sql`${t.status} = 'active'`)]);

export const aiUsage = pgTable("ai_usage", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  purpose: text("purpose").notNull(),
  model: text("model").notNull(),
  promptTokens: integer("prompt_tokens").notNull().default(0),
  completionTokens: integer("completion_tokens").notNull().default(0),
  costUsd: numeric("cost_usd", { precision: 12, scale: 6 }).notNull().default("0"),
  /** نیازی که این مصرف برایش بوده (اگر مصرف به یک نیاز مربوط باشد) */
  requestId: integer("request_id").references(() => barterRequests.id, { onDelete: "set null" }),
  /** کشفی که این مصرف برایش بوده (هزینهٔ واقعی هر کشف) */
  jobId: integer("job_id"),
  /** ارائه‌دهندهٔ سفارشی که این پرسش را جواب داده؛ null یعنی OpenRouter */
  providerId: integer("provider_id").references(() => aiProviders.id, { onDelete: "set null" }),
}, (t) => [index("ai_usage_at_idx").on(t.at), index("ai_usage_job_idx").on(t.jobId)]);

/** معرفی شرکت از روی سایت و وب، به‌ازای دامنه تا برای نیازهای بعدی هم بماند؛ حتی پیش از ساخته‌شدن تأمین‌کننده. */
export const companyProfiles = pgTable("company_profiles", {
  domain: text("domain").primaryKey(),
  /** pending | done | failed */
  status: text("status").notNull().default("pending"),
  name: text("name"),
  summary: text("summary"),
  activity: text("activity"),
  foundedYear: integer("founded_year"),
  phoneSources: jsonb("phone_sources").$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
  phones: jsonb("phones").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  emails: jsonb("emails").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  socials: jsonb("socials").$type<{ platform: string; url: string }[]>().notNull().default(sql`'[]'::jsonb`),
  addresses: jsonb("addresses").$type<{ label: string | null; text: string; source?: string }[]>().notNull().default(sql`'[]'::jsonb`),
  sources: jsonb("sources").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  error: text("error"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** پروفایل امتیازدهی کشف و جست‌وجوی تأمین‌کننده؛ معیارها، وزن‌ها، منابع و فیلترها. */
export const scoringProfiles = pgTable("scoring_profiles", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  config: jsonb("config").$type<ScoringConfig>().notNull(),
  isDefault: boolean("is_default").notNull().default(false),
  archived: boolean("archived").notNull().default(false),
  /** با هر ویرایش بالا می‌رود تا بدانیم هر کشف با کدام نسخه امتیاز گرفته */
  version: integer("version").notNull().default(1),
  createdBy: uuid("created_by").references(() => users.id),
  updatedBy: uuid("updated_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("scoring_profiles_default_uq").on(t.isDefault).where(sql`is_default`)]);

/** مخزن عبارت‌های پیش‌ساخته برای append سریع در آماده‌سازی کشف (یک درخواست AI دسته‌ای). */
export const discoveryPhrasePools = pgTable("discovery_phrase_pools", {
  requestId: integer("request_id").notNull().references(() => barterRequests.id, { onDelete: "cascade" }),
  cacheKey: text("cache_key").notNull(),
  phrases: jsonb("phrases").$type<{ text: string; origin: "ai" | "rule" }[]>().notNull().default(sql`'[]'::jsonb`),
  model: text("model"),
  batchSeq: integer("batch_seq").notNull().default(0),
  refillLockedAt: timestamp("refill_locked_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.requestId, t.cacheKey] }), index("discovery_phrase_pools_request_idx").on(t.requestId)]);

export const discoveryJobs = pgTable("discovery_jobs", {
  id: serial("id").primaryKey(),
  requestId: integer("request_id").notNull().references(() => barterRequests.id, { onDelete: "cascade" }),
  status: discoveryStatusEnum("status").notNull().default("running"),
  query: text("query").notNull(),
  /** آمار هر منبع و پیام‌های خطا برای نمایش به کاربر */
  log: jsonb("log").$type<string[]>().notNull().default([]),
  aiScored: boolean("ai_scored").notNull().default(false),
  /** builtin = اجرای خودکار سرور؛ agent = وظیفه‌ای که ایجنت کاربر از طریق MCP انجام می‌دهد */
  kind: text("kind").notNull().default("builtin"),
  /** پروفایل امتیازدهی این اجرا و نسخهٔ دقیق (با تغییرات همین اجرا) تا نتیجه قابل‌بازتولید باشد */
  profileId: integer("profile_id").references(() => scoringProfiles.id, { onDelete: "set null" }),
  profileSnapshot: jsonb("profile_snapshot").$type<ScoringConfig | null>(),
  startedBy: uuid("started_by").references(() => users.id),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  /** ضربان کارگر؛ کار «در حال اجرا»یی که ضربانش قدیمی شده دوباره به صف برمی‌گردد */
  heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }),
  attempts: integer("attempts").notNull().default(0),
  /** «کار فعال» (در صف/در حال اجرا/منتظر ایجنت)؛ تریگر از روی status پرش می‌کند و ایندکس یکتا روی آن است (مقدار تازهٔ enum را نمی‌شود در همان تراکنشِ مایگریشن در ایندکس آورد) */
  active: boolean("active").notNull().default(true),
  /** لغو از هر نمونهٔ سرور؛ کارگری که کار را دارد آن را می‌خواند */
  cancelRequested: boolean("cancel_requested").notNull().default(false),
  /** نتیجهٔ منبع‌های تمام‌شده، تا بعد از ری‌استارت از همان‌جا ادامه یابد */
  checkpoint: jsonb("checkpoint").$type<Record<string, unknown> | null>(),
  /** برآورد هزینهٔ دلاری که کاربر دید و پذیرفت */
  estimate: jsonb("estimate").$type<Record<string, unknown> | null>(),
  /** هزینهٔ واقعی هوش مصنوعی این کشف */
  costUsd: numeric("cost_usd", { precision: 12, scale: 6 }),
  /** مدل‌هایی که کاربر فقط برای همین اجرا انتخاب کرده: امتیازدهی هوشمند و تحقیق شرکت (خالی = مدل اصلی) */
  runModels: jsonb("run_models").$type<{ scoring?: string; profile?: string } | null>(),
  /** پیشرفت ساختارمند مرحله‌ها و شمارنده‌ها برای «صحنهٔ کشف زنده» */
  progress: jsonb("progress").$type<JobProgress | null>(),
}, (t) => [
  index("discovery_jobs_request_idx").on(t.requestId, t.id),
  uniqueIndex("discovery_jobs_active_uq").on(t.requestId).where(sql`active`),
  index("discovery_jobs_queue_idx").on(t.status, t.id),
]);

/** آمار هر منبع در هر کشف: چه یافت، چقدر طول کشید، چه خطایی داشت و چقدر هزینه شد. */
export const discoverySourceRuns = pgTable("discovery_source_runs", {
  id: serial("id").primaryKey(),
  jobId: integer("job_id").notNull().references(() => discoveryJobs.id, { onDelete: "cascade" }),
  source: text("source").notNull(),
  found: integer("found").notNull().default(0),
  ms: integer("ms").notNull().default(0),
  error: text("error"),
  costUsd: numeric("cost_usd", { precision: 12, scale: 6 }).notNull().default("0"),
}, (t) => [index("discovery_source_runs_job_idx").on(t.jobId)]);

export const discoveryCandidates = pgTable("discovery_candidates", {
  id: serial("id").primaryKey(),
  jobId: integer("job_id").notNull().references(() => discoveryJobs.id, { onDelete: "cascade" }),
  requestId: integer("request_id").notNull().references(() => barterRequests.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  domain: text("domain").notNull(),
  city: text("city"),
  source: text("source").notNull(),
  /** عنوان محصولی که این فروشگاه را آورد */
  evidence: text("evidence"),
  score: integer("score").notNull().default(50),
  aiReason: text("ai_reason"),
  /** ریز محاسبهٔ امتیاز و دادهٔ خام برای «امتیازدهی دوباره» بدون جست‌وجوی مجدد */
  breakdown: jsonb("breakdown").$type<unknown[] | null>(),
  facts: jsonb("facts").$type<Record<string, unknown> | null>(),
  /** چگونگی پیدا شدن (پرسش‌ها، منبع‌ها، گام‌ها، لینک‌های شاهد) برای کاندیدهای ایجنت */
  agentLog: jsonb("agent_log").$type<{ client: string | null; queries: string[]; sourcesVisited: string[]; steps: string[]; evidenceUrls: string[]; reason: string | null } | null>(),
  existingSupplierId: uuid("existing_supplier_id").references(() => suppliers.id, { onDelete: "set null" }),
  /** web | (به‌زودی) instagram | telegram */
  channel: text("channel").notNull().default("web"),
  status: candidateStatusEnum("status").notNull().default("pending"),
  decidedBy: uuid("decided_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("candidates_request_domain_uq").on(t.requestId, t.domain)]);

/** حذف نرم از نتایج کشف یک نیاز؛ جدا از رد تناسب (`rejected`) و بدون دست زدن به سرنخ/تأمین‌کننده. */
export const discoveryResultHides = pgTable("discovery_result_hides", {
  id: serial("id").primaryKey(),
  requestId: integer("request_id").notNull().references(() => barterRequests.id, { onDelete: "cascade" }),
  domain: text("domain").notNull(),
  supplierId: uuid("supplier_id").references(() => suppliers.id, { onDelete: "set null" }),
  candidateId: integer("candidate_id").references(() => discoveryCandidates.id, { onDelete: "set null" }),
  leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
  hiddenAt: timestamp("hidden_at", { withTimezone: true }).notNull().defaultNow(),
  hiddenBy: uuid("hidden_by").references(() => users.id, { onDelete: "set null" }),
}, (t) => [
  uniqueIndex("discovery_result_hides_request_domain_uq").on(t.requestId, t.domain),
  index("discovery_result_hides_request_idx").on(t.requestId),
]);

/** توکن شخصی API/MCP؛ فقط هش ذخیره می‌شود. scope=read فقط درخواست‌های GET را می‌پذیرد. */
export const apiTokens = pgTable("api_tokens", {
  id: serial("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  /** چند نویسهٔ اول توکن برای شناسایی در فهرست */
  prefix: text("prefix").notNull(),
  scope: text("scope").notNull().default("write"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("api_tokens_user_idx").on(t.userId)]);

/** OAuth 2.1 برای کانکتورهای Claude.ai / ChatGPT: ثبت پویای کلاینت (DCR)، کد یک‌بارمصرف با PKCE و توکن‌های چرخشی؛ فقط هش ذخیره می‌شود. */
export const oauthClients = pgTable("oauth_clients", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  redirectUris: jsonb("redirect_uris").$type<string[]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const oauthCodes = pgTable("oauth_codes", {
  codeHash: text("code_hash").primaryKey(),
  clientId: text("client_id").notNull().references(() => oauthClients.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  redirectUri: text("redirect_uri").notNull(),
  codeChallenge: text("code_challenge").notNull(),
  scope: text("scope").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const oauthTokens = pgTable("oauth_tokens", {
  id: serial("id").primaryKey(),
  clientId: text("client_id").notNull().references(() => oauthClients.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  accessHash: text("access_hash").notNull().unique(),
  refreshHash: text("refresh_hash").notNull().unique(),
  scope: text("scope").notNull(),
  accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }).notNull(),
  refreshExpiresAt: timestamp("refresh_expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("oauth_tokens_user_idx").on(t.userId)]);

/** تاریخچهٔ تغییرات هر سرنخ (ساخت، تغییر مرحله، تغییر مالک، توافق) برای پیگیری و گزارش‌ها. */
export const leadEvents = pgTable("lead_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  leadId: uuid("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
  requestId: integer("request_id").notNull().references(() => barterRequests.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  fromStage: text("from_stage"),
  toStage: text("to_stage"),
  fromOwner: uuid("from_owner"),
  toOwner: uuid("to_owner"),
  actorId: uuid("actor_id").references(() => users.id),
  via: text("via").notNull().default("web"),
  note: text("note"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("lead_events_request_idx").on(t.requestId, t.at), index("lead_events_actor_idx").on(t.actorId, t.at)]);

/* ---------- حساب فی‌مابین با طرف‌حساب‌ها ---------- */
export const facilityDirectionEnum = pgEnum("facility_direction", FACILITY_DIRECTIONS);
export const assetKindEnum = pgEnum("asset_kind", ASSET_KINDS);
export const facilityBasisEnum = pgEnum("facility_basis", FACILITY_BASES);
export const facilityStatusEnum = pgEnum("facility_status", FACILITY_STATUSES);
export const accountEntryTypeEnum = pgEnum("account_entry_type", ENTRY_TYPES);
export const ackStateEnum = pgEnum("ack_state", ACK_STATES);

/** تعهد/خط اعتبار بین ما و یک طرف‌حساب؛ جهت received = آن‌ها به ما داده‌اند، given = ما به آن‌ها. */
export const accountFacilities = pgTable("account_facilities", {
  id: uuid("id").primaryKey().defaultRandom(),
  supplierId: uuid("supplier_id").notNull().references(() => suppliers.id),
  orgId: integer("org_id").references(() => organizations.id),
  /** همهٔ شرکت‌های گروه ذی‌نفع؛ orgId همان اولی است (سازگاری) */
  orgIds: integer("org_ids").array().notNull().default(sql`'{}'::integer[]`),
  direction: facilityDirectionEnum("direction").notNull(),
  assetKind: assetKindEnum("asset_kind").notNull().default("goods"),
  title: text("title").notNull(),
  amount: bigint("amount", { mode: "number" }).notNull(),
  basis: facilityBasisEnum("basis").notNull().default("written"),
  evidence: text("evidence"),
  evidenceUrl: text("evidence_url"),
  validFrom: date("valid_from", { mode: "string" }),
  validUntil: date("valid_until", { mode: "string" }),
  status: facilityStatusEnum("status").notNull().default("active"),
  closedReason: text("closed_reason"),
  internalNote: text("internal_note"),
  dealId: uuid("deal_id").references(() => deals.id, { onDelete: "set null" }),
  ownerId: uuid("owner_id").references(() => users.id),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("facilities_supplier_idx").on(t.supplierId)]);

/** ریز حساب؛ حذف نمی‌شود، ابطال می‌شود تا سابقه بماند. */
export const accountEntries = pgTable("account_entries", {
  id: uuid("id").primaryKey().defaultRandom(),
  supplierId: uuid("supplier_id").notNull().references(() => suppliers.id),
  facilityId: uuid("facility_id").references(() => accountFacilities.id),
  type: accountEntryTypeEnum("type").notNull(),
  amount: bigint("amount", { mode: "number" }).notNull(),
  /** فقط برای adjust: مصرف زیاد شود یا کم */
  increases: boolean("increases").notNull().default(true),
  occurredOn: date("occurred_on", { mode: "string" }).notNull(),
  description: text("description"),
  orgId: integer("org_id").references(() => organizations.id),
  orgIds: integer("org_ids").array().notNull().default(sql`'{}'::integer[]`),
  dealId: uuid("deal_id").references(() => deals.id, { onDelete: "set null" }),
  /** برای طرف‌حساب هم دیده شود؟ */
  visible: boolean("visible").notNull().default(true),
  voidedAt: timestamp("voided_at", { withTimezone: true }),
  voidedBy: uuid("voided_by").references(() => users.id),
  voidReason: text("void_reason"),
  ack: ackStateEnum("ack").notNull().default("none"),
  ackNote: text("ack_note"),
  ackAt: timestamp("ack_at", { withTimezone: true }),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("account_entries_supplier_idx").on(t.supplierId, t.occurredOn), index("account_entries_facility_idx").on(t.facilityId)]);

export const accountComments = pgTable("account_comments", {
  id: serial("id").primaryKey(),
  supplierId: uuid("supplier_id").notNull().references(() => suppliers.id),
  facilityId: uuid("facility_id").references(() => accountFacilities.id),
  entryId: uuid("entry_id").references(() => accountEntries.id),
  /** staff یا counterparty (از لینک اشتراک) */
  author: text("author").notNull(),
  userId: uuid("user_id").references(() => users.id),
  authorName: text("author_name").notNull(),
  body: text("body").notNull(),
  /** پاسخ ما که طرف‌حساب هم در پورتال می‌بیند؛ پیش‌فرض داخلی */
  isPublic: boolean("is_public").notNull().default(false),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("account_comments_supplier_idx").on(t.supplierId)]);

/** لینک اشتراک فقط‌خواندنی؛ فقط هش توکن ذخیره می‌شود. */
export const accountShareLinks = pgTable("account_share_links", {
  id: serial("id").primaryKey(),
  supplierId: uuid("supplier_id").notNull().references(() => suppliers.id),
  tokenHash: text("token_hash").notNull().unique(),
  label: text("label").notNull().default(""),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  lastViewedAt: timestamp("last_viewed_at", { withTimezone: true }),
  views: integer("views").notNull().default(0),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const accountAttachments = pgTable("account_attachments", {
  id: serial("id").primaryKey(),
  facilityId: uuid("facility_id").notNull().references(() => accountFacilities.id, { onDelete: "cascade" }),
  filename: text("filename").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  uploadedBy: uuid("uploaded_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("account_attachments_facility_idx").on(t.facilityId)]);

/** کش ماندگار متن سایت فروشگاه‌ها (صفحهٔ اصلی + تماس + درباره) تا کشف‌های بعدی و ری‌استارت دوباره نخوانند. */
export const siteTexts = pgTable("site_texts", {
  domain: text("domain").primaryKey(),
  /** null یعنی خوانده نشد (در دسترس نبود، robots ممنوع کرد، …) */
  text: text("text"),
  pages: integer("pages").notNull().default(0),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});

/** کش ماندگار بررسی بک‌لینک/رپورتاژ هر دامنه؛ facts تهی یعنی بررسی ممکن نبود. */
export const seoChecks = pgTable("seo_checks", {
  domain: text("domain").primaryKey(),
  facts: jsonb("facts").$type<SeoFacts | null>(),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});

/** کش OpenPageScore — مستقل از SeoFacts؛ ۳۰ روز (۷ روز برای not_found) */
export const seoOpenPageScore = pgTable("seo_open_page_score", {
  domain: text("domain").primaryKey(),
  payload: jsonb("payload").notNull().$type<import("@triboon/shared").SeoOpenPageScorePayload>(),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});

/** لاگ اجرای ابزارهای سئو (تست اتصال و کشف) — برای سلامت در مرکز ابزار */
export const seoToolRuns = pgTable("seo_tool_runs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  toolId: text("tool_id").notNull(),
  domain: text("domain"),
  status: text("status").notNull(),
  httpStatus: integer("http_status"),
  errorCode: text("error_code"),
  message: text("message"),
  durationMs: integer("duration_ms"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("seo_tool_runs_tool_at_idx").on(t.toolId, t.at),
]);

/** کش بررسی لینک داخلی خراب (دستی) — ۷ روز */
export const seoBrokenLinkChecks = pgTable("seo_broken_link_checks", {
  domain: text("domain").primaryKey(),
  payload: jsonb("payload").notNull().$type<import("@triboon/shared").SeoBrokenLinkCheckPayload>(),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});

/** رزرو اتمیک بودجهٔ جست‌وجو/AI قبل از تماس خارجی — replay با idempotency_key */
export const budgetReservations = pgTable("budget_reservations", {
  idempotencyKey: text("idempotency_key").primaryKey(),
  scope: text("scope").notNull(),
  jobId: integer("job_id").references(() => discoveryJobs.id, { onDelete: "set null" }),
  candidateId: integer("candidate_id"),
  reservedUsd: numeric("reserved_usd", { precision: 12, scale: 6 }).notNull(),
  spentUsd: numeric("spent_usd", { precision: 12, scale: 6 }).notNull().default("0"),
  credits: integer("credits").notNull().default(0),
  status: text("status").notNull().default("in_progress"),
  leaseToken: uuid("lease_token").notNull().defaultRandom(),
  leaseGeneration: integer("lease_generation").notNull().default(1),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  providerDispatchedAt: timestamp("provider_dispatched_at", { withTimezone: true }),
  resultJson: jsonb("result_json").$type<unknown>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  finalizedAt: timestamp("finalized_at", { withTimezone: true }),
}, (t) => [
  index("budget_reservations_job_idx").on(t.jobId),
  index("budget_reservations_scope_created_idx").on(t.scope, t.createdAt),
]);

/** اجرای مستقل هر بخش enrichment — Claim/lease (v3.2 موج ۳) */
export const enrichmentSectionRuns = pgTable("enrichment_section_runs", {
  id: serial("id").primaryKey(),
  candidateId: integer("candidate_id").notNull().references(() => discoveryCandidates.id, { onDelete: "cascade" }),
  section: text("section").notNull(),
  inputHash: text("input_hash").notNull(),
  status: text("status").notNull().default("queued"),
  owner: text("owner"),
  fenceToken: uuid("fence_token"),
  attempt: integer("attempt").notNull().default(0),
  heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  notBefore: timestamp("not_before", { withTimezone: true }),
  error: text("error"),
  jobId: integer("job_id").references(() => discoveryJobs.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
}, (t) => [
  index("enrichment_section_runs_candidate_idx").on(t.candidateId),
  index("enrichment_section_runs_job_idx").on(t.jobId),
]);

/** فهرست حسابرسی تماس‌های خارجی enrichment؛ کلید پول = budget_reservations.idempotency_key */
export const enrichmentProviderCalls = pgTable("enrichment_provider_calls", {
  id: serial("id").primaryKey(),
  sectionRunId: integer("section_run_id").notNull().references(() => enrichmentSectionRuns.id, { onDelete: "cascade" }),
  candidateId: integer("candidate_id").notNull(),
  section: text("section").notNull(),
  callIndex: integer("call_index").notNull(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  provider: text("provider"),
  model: text("model"),
  reservedUsd: numeric("reserved_usd", { precision: 12, scale: 6 }).notNull(),
  dispatchState: text("dispatch_state").notNull().default("not_started"),
  terminalState: text("terminal_state"),
  dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
  resultJson: jsonb("result_json").$type<unknown>(),
  spentUsd: numeric("spent_usd", { precision: 12, scale: 6 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("enrichment_provider_calls_section_run_idx").on(t.sectionRunId),
]);

/** مصرف یک‌بارهٔ مجوز عملیات پولی تکمیل کاندید */
export const candidateEnrichmentPaidTokens = pgTable("candidate_enrichment_paid_tokens", {
  tokenHash: text("token_hash").primaryKey(),
  jobId: integer("job_id").notNull().references(() => discoveryJobs.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull(),
  requestId: integer("request_id").notNull(),
  candidateId: integer("candidate_id").notNull(),
  planDigest: text("plan_digest").notNull(),
  maxRequests: integer("max_requests").notNull(),
  maxUsd: numeric("max_usd", { precision: 12, scale: 6 }),
  spentRequests: integer("spent_requests").notNull().default(0),
  spentUsd: numeric("spent_usd", { precision: 12, scale: 6 }).notNull().default("0"),
  status: text("status").notNull().default("reserved"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("candidate_enrichment_paid_tokens_job_idx").on(t.jobId)]);

/** کش تحلیل سئوی داخلی/تکنیکال (بدنهٔ HTML) — ۳۰ روز */
export const seoInsightReports = pgTable("seo_insight_reports", {
  domain: text("domain").primaryKey(),
  body: jsonb("body").notNull().$type<{ internal: import("@triboon/shared").SeoAnalysisInternal; technical: import("@triboon/shared").SeoAnalysisTechnical; technologies: import("@triboon/shared").SeoField<import("@triboon/shared").SeoAnalysisTechnology[]> }>(),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});

/** موقعیت مشاهده‌شدهٔ کلمه در SERP — ۲۴ ساعت؛ کلید provider */
export const seoInsightKeywords = pgTable("seo_insight_keywords", {
  domain: text("domain").notNull(),
  keyword: text("keyword").notNull(),
  provider: text("provider").notNull(),
  position: integer("position"),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.domain, t.keyword, t.provider] })]);

/** جست‌وجوی برند+دامنه — ۲۴ ساعت */
export const seoInsightBrands = pgTable("seo_insight_brands", {
  domain: text("domain").notNull(),
  brandKey: text("brand_key").notNull(),
  provider: text("provider").notNull(),
  result: jsonb("result").notNull().$type<{ checked: boolean; note: string; editorialCount: number }>(),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.domain, t.brandKey, t.provider] })]);

/** مصرف جست‌وجوی وب پولی؛ هر فراخوانی یک ردیف (credits ۰ برای شکست). */
export const searchUsage = pgTable("search_usage", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  provider: text("provider").notNull(),
  /** seo | discovery | test */
  purpose: text("purpose").notNull(),
  query: text("query").notNull(),
  credits: integer("credits").notNull().default(0),
  ok: boolean("ok").notNull().default(true),
  errorKind: text("error_kind"),
  httpStatus: integer("http_status"),
  cacheHit: boolean("cache_hit").notNull().default(false),
  requestId: integer("request_id").references(() => barterRequests.id, { onDelete: "set null" }),
  jobId: integer("job_id"),
}, (t) => [index("search_usage_at_idx").on(t.at)]);

/** صف بررسی بک‌لینک/رپورتاژ پس از ذخیرهٔ کاندید در کشف هوشمند */
export const offpageTasks = pgTable("offpage_tasks", {
  candidateId: integer("candidate_id").primaryKey().references(() => discoveryCandidates.id, { onDelete: "cascade" }),
  deep: boolean("deep").notNull().default(false),
  refresh: boolean("refresh").notNull().default(false),
  attempts: integer("attempts").notNull().default(0),
  lease: uuid("lease"),
  readyAt: timestamp("ready_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("offpage_ready").on(t.readyAt, t.candidateId)]);
