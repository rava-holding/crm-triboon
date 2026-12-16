import type { Role } from "./roles";
import type { SettingDef } from "./settings";
import type { RequestDiscoveryProgress } from "./request-progress";

/* ---------- قرارداد داده‌های API ---------- */
export interface OrganizationDto { id: number; code: string; name: string }

export interface UserDto {
  id: string;
  username: string;
  email: string | null;
  name: string;
  role: Role;
  organizationId: number | null;
  isActive: boolean;
  lastLoginAt: string | null;
}

/** پنل توسعه‌دهنده (جعل هویت برای تست در پروداکشن) */
export interface DevPanelStatusDto { enabled: boolean; impersonating: boolean; actorName: string | null }
export interface DevPanelUserDto { id: string; username: string; name: string; role: Role; organizationName: string | null }

/** نقش‌های مدل در ارائه‌دهندهٔ هوش مصنوعی سفارشی؛ نقش خالی به main برمی‌گردد */
export const AI_PROVIDER_ROLES = ["main", "light", "suggest", "search"] as const;
export type AiProviderRole = (typeof AI_PROVIDER_ROLES)[number];
export const AI_PROVIDER_ROLE_LABELS: Record<AiProviderRole, string> = {
  main: "مدل اصلی (امتیازدهی)", light: "مدل کارهای سبک", suggest: "مدل پیشنهاد هوشمند", search: "مدل جست‌وجوی وب",
};
export type AiProviderStatus = "inactive" | "active" | "exhausted";

/** ارائه‌دهندهٔ هوش مصنوعی سفارشی (سازگار با OpenAI)؛ کلید هرگز برنمی‌گردد */
export interface AiProviderDto {
  id: number; name: string; baseUrl: string; isKeySet: boolean;
  models: Partial<Record<AiProviderRole, string>>;
  webSearch: "tools" | "none";
  balancePath: string | null;
  status: AiProviderStatus;
  statusReason: string | null;
  statusAt: string | null;
  lastBalance: number | null;
  lastBalanceAt: string | null;
  /** قیمت دلاری هر ۱ میلیون واحد اعتبار؛ null = نامعلوم */
  usdPerMillion: number | null;
  /** سطح استدلال؛ null = پیش‌فرض سرویس */
  reasoningEffort: "low" | "medium" | "high" | null;
  /** بیشترین موجودی دیده‌شده (مخرج نوار پیشرفت) */
  balancePeak: number | null;
}

export interface SettingDto {
  def: SettingDef;
  /** برای کلیدهای secret همیشه null است. */
  value: string | number | boolean | null;
  /** فقط برای secret: آیا مقداری ذخیره شده است. */
  isSet: boolean;
  /** ciphertext هست ولی با APP_SECRET_KEY فعلی باز نمی‌شود؛ باید دوباره ذخیره شود. */
  secretStale?: boolean;
  updatedAt: string | null;
}

export interface ApiErrorBody { error: string; fields?: Record<string, string> }

/* ---------- تأمین‌کننده و تماس ---------- */
import type { CallOutcome } from "./normalize";
import type { ActiveStageId, MeetingStatus, StageId } from "./stages";

/** سازمانی که با این تأمین‌کننده تهاتر کرده است */
export type BarterOrg = "triboon" | "yektanet";
export const BARTER_ORG_LABELS: Record<BarterOrg, string> = { triboon: "تریبون", yektanet: "یکتانت" };

export interface SupplierListItem {
  id: string;
  name: string;
  domain: string | null;
  city?: string | null;
  doNotContact: boolean;
  isPartner: boolean;
  /** قبلاً با کدام سازمان‌ها تهاتر شده (خالی = سابقه ندارد) */
  barterWith: BarterOrg[];
  calls: number;
  answered: number;
  lastCallAt: string | null;
  products: string[];
  phone: string | null;
  phoneRaw: string | null;
  contacts: number;
  deals: number;
}

export interface SupplierListDto { total: number; page: number; pageSize: number; items: SupplierListItem[] }

export interface ContactListItem {
  id: string; name: string | null; role: string | null; channel: "tel" | "whatsapp" | "meet";
  phone: string | null; phoneDisplay: string | null; phoneRaw: string | null;
  phoneExtension: string | null; phoneExtensionDisplay: string | null; attnName: string | null;
  supplierId: string; supplierName: string; supplierDomain: string | null; doNotContact: boolean;
  calls: number; lastCallAt: string | null;
}
export interface ContactListDto { total: number; limit: number; offset: number; items: ContactListItem[] }

export interface SupplierFiltersDto {
  categories: { id: number; name: string; parentId: number | null }[];
  organizations: { id: number; name: string }[];
  products: { id: number; name: string; categoryId: number | null }[];
}

export interface PartnerInfoDto {
  category: string | null;
  totalToman: number | null;
  netToman: number | null;
  firstCooperation: string | null;
  lastCooperation: string | null;
  requesters: string | null;
}

export type ProductLinkSource = "manual" | "deal" | "import" | "ai";
export interface ProductSuggestionDto { productId: number; name: string; source: "lead" | "ai"; confidence: number | null; reason: string | null }
/** پیشنهادهای در انتظار در کل کاتالوگ (تب کاتالوگ) */
export interface CatalogSuggestionDto extends ProductSuggestionDto { supplierId: string; supplierName: string; categoryId: number | null }

export interface SupplierDetailDto {
  /** معرفی شرکت از روی سایت و وب؛ null یعنی هنوز تحقیق نشده */
  profile: CompanyProfileDto | null;
  id: string;
  name: string;
  domain: string | null;
  city: string | null;
  notes: string | null;
  source: string;
  doNotContact: boolean;
  yektanetAdvertiserId: string | null;
  yektanetBarter: boolean;
  barterWith: BarterOrg[];
  partnerInfo: PartnerInfoDto | null;
  products: string[];
  productItems: { id: number; name: string; categoryId: number | null; source: ProductLinkSource }[];
  /** پیشنهاد برچسب محصول (از سرنخ یا هوش مصنوعی) که منتظر تأیید است */
  productSuggestions: ProductSuggestionDto[];
  contacts: {
    id: string; name: string | null; role: string | null; channel: "tel" | "whatsapp" | "meet";
    phone: string | null; phoneDisplay: string | null; phoneRaw: string | null;
    phoneExtension: string | null; phoneExtensionDisplay: string | null; attnName: string | null;
  }[];
  leads: {
    id: string; stage: StageId; nextFollowUpAt: string | null; loseReason: string | null;
    requestId: number; requestCode: string; requestTitle: string; organization: string | null;
  }[];
  calls: {
    id: number; leadId: string | null; calledAt: string | null; dateUnknown: boolean;
    outcome: CallOutcome; note: string | null; by: string | null; contactName: string | null;
  }[];
}

export interface QueueItemDto {
  leadId: string;
  stage: StageId;
  nextFollowUpAt: string | null;
  supplier: { id: string; name: string; domain: string | null };
  request: { title: string; code: string; organization: string | null };
  contact: { id: string; name: string | null; phone: string | null; phoneDisplay: string | null; channel: string | null } | null;
  calls: number;
  lastCall: { at: string | null; outcome: CallOutcome | null; note: string | null; by: string | null; byOther: boolean } | null;
}
/** due = موعدشان رسیده یا گذشته، later = امروز ولی ساعتی دیرتر (مثلاً «یک ساعت دیگر»)، fresh = سرنخ تازهٔ بدون پیگیری */
export interface QueueDto { due: QueueItemDto[]; later: QueueItemDto[]; fresh: QueueItemDto[] }

export interface CallStatsDto {
  callsToday: { mine: number; everyone: number };
  target: number;
  answerRate30d: number | null;
  calls30d: number;
  dueCount: number;
  stages: Partial<Record<StageId, number>>;
}

export interface LogCallBody {
  leadId: string;
  outcome: CallOutcome;
  note?: string;
  contactId?: string | null;
  /** undefined = پیش‌فرض بر اساس نتیجه، null = بدون پیگیری */
  followUpDays?: number | null;
  stage?: "contacted" | "negotiating" | "draft" | "lost";
  loseReason?: string;
}

/* ---------- توافق، لیست تهاتر، اعتبار ---------- */
export const DEAL_LINE_KINDS = ["list_media", "yektanet_panel", "cash_received", "other"] as const;
export type DealLineKind = (typeof DEAL_LINE_KINDS)[number];
export const DEAL_LINE_LABELS: Record<DealLineKind, string> = {
  list_media: "رسانه از لیست",
  yektanet_panel: "شارژ پنل یکتانت",
  cash_received: "نقد دریافتی",
  other: "سایر",
};
/** انواعی که تأمین‌کننده در ازایشان اعتبار از ما طلب دارد (وارد دفتر اعتبار می‌شوند). */
export const CREDIT_KINDS = ["list_media", "yektanet_panel"] as const;
export type CreditKind = (typeof CREDIT_KINDS)[number];
export const CREDIT_LABELS: Record<CreditKind, string> = { list_media: "اعتبار رسانه از لیست", yektanet_panel: "اعتبار پنل یکتانت" };

export interface DealLineDto {
  id: number; kind: DealLineKind; amount: number; providerOrgId: number | null;
  barterListId: number | null; listKind: "reportage" | "backlink" | null;
}
export interface DealDto {
  id: string; supplierId: string; supplierName: string; leadId: string | null;
  recipientOrgId: number | null; recipientOrg: string | null; recipientOrgIds: number[]; recipientOrgNames: string[]; specialistId: string | null; specialist: string | null;
  dealDate: string; period: string; goods: string | null; note: string | null; isAsset: boolean;
  cashPaidAmount: number; resoldTo: string | null; usage: "unknown" | "used" | "unused";
  source: string; total: number; lines: DealLineDto[];
  /** برای توافق‌های واردشده: verified | name | new؛ دستی = null */
  matchConfidence: string | null; reviewed: boolean;
}
export interface CreditBalanceDto { supplierId: string; supplierName: string; kind: CreditKind; granted: number; consumed: number; balance: number }

/* ---------- نیاز، سرنخ، کاندیدای کشف ---------- */
/** هدف نیاز یک برچسبِ قابل‌مدیریت است (جدول request_purposes)؛ کلید در نیازها ذخیره می‌شود. */
export type Purpose = string;
export const DEFAULT_PURPOSES: { key: string; label: string }[] = [
  { key: "internal_need", label: "نیاز داخلی" }, { key: "revenue", label: "کسب درآمد" },
  { key: "personal", label: "شخصی" }, { key: "unknown", label: "نامشخص" },
];
export interface PurposeDto { key: string; label: string; sortOrder: number; active: boolean; used: number }
export const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABELS: Record<Priority, string> = { low: "کم", medium: "متوسط", high: "بالا", urgent: "فوری" };
export const REQUEST_KINDS = ["goods", "service", "both"] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];
export const REQUEST_KIND_LABELS: Record<RequestKind, string> = { goods: "کالا", service: "خدمت", both: "کالا و خدمت" };
export const LOST_REASONS = [
  "عدم تمایل به تهاتر", "فقط نقدی کار می‌کنند", "نیازی به تبلیغات ندارند", "آمادگی مالی ندارند",
  "موجود نبودن کالا", "پروژهٔ طرف مقابل لغو شد", "عدم پاسخ پس از پیگیری مکرر", "سایر",
] as const;

export const REQUEST_STATUSES = ["open", "in_progress", "done", "cancelled"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = { open: "باز", in_progress: "در جریان", done: "انجام‌شده", cancelled: "لغوشده" };

export interface RequestItemDto {
  assigneeId: string | null; assignee: string | null; assignedAt: string | null; assignedById?: string | null; status: RequestStatus;
  id: number; code: string; title: string; organizationId: number | null; organization: string | null;
  purpose: Purpose; product: string | null; category: string | null; quantity: string | null;
  /** همهٔ محصولات نیاز (product = اولین) و دستهٔ صریح نیاز */
  products: { id: number; name: string }[]; categoryId: number | null;
  estimatedValue: number | null; createdAt: string;
  priority: Priority; kind: RequestKind | null;
  /** زمان آرشیو؛ null = آرشیو نشده */
  archivedAt: string | null;
  /** تاریخ مدنظر برای تحویل‌گرفتن (YYYY-MM-DD میلادی) */
  dueDate: string | null;
  leads: { total: number; active: number; won: number; lost: number };
  /** تعداد سرنخ در هر مرحله (فقط مرحله‌های دارای سرنخ) */
  stages: Partial<Record<StageId, number>>;
  discovery?: RequestDiscoveryProgress;
}
/** فهرست صفحه‌بندی‌شدهٔ نیازها (`GET /requests?paged=1`) */
export interface RequestPageDto { items: RequestItemDto[]; total: number; limit: number; offset: number }
/** نیازهای باز برای نشان منو */
export interface RequestCountsDto { open: number; unassigned: number; mine: number }
export const WIN_PROBABILITIES = [
  { value: 25, label: "کم", color: "#64748b" },
  { value: 50, label: "متوسط", color: "#d97706" },
  { value: 75, label: "زیاد", color: "#0284c7" },
  { value: 90, label: "بسیار زیاد", color: "#007d6b" },
] as const;

export function winProbabilityInfo(v: number | null | undefined) {
  if (v == null) return null;
  const exact = WIN_PROBABILITIES.find((p) => p.value === v);
  if (exact) return exact;
  if (v >= 85) return { value: v, label: "بسیار زیاد", color: "#007d6b" };
  if (v >= 65) return { value: v, label: "زیاد", color: "#0284c7" };
  if (v >= 40) return { value: v, label: "متوسط", color: "#d97706" };
  return { value: v, label: "کم", color: "#64748b" };
}

export interface LeadCardDto {
  id: string; stage: StageId; supplierId: string; supplierName: string; domain: string | null;
  requestId: number; requestCode: string; requestTitle: string; organization: string | null;
  ownerId: string | null; owner: string | null; nextFollowUpAt: string | null;
  calls: number; lastCallAt: string | null; estimatedValue: number | null; loseReason: string | null;
  winProbability?: number | null;
  /** آیا حداقل یک توافق ثبت‌شده برای این سرنخ وجود دارد */
  hasDeal?: boolean;
  /** مبلغ تقریبی توافق در لحظهٔ موفق‌شدن (تومان) */
  wonEstimatedAmount?: number | null;
  /** خلاصهٔ کوتاه توافق در لحظهٔ موفق‌شدن */
  wonNote?: string | null;
  /** جلسهٔ فعال (در انتظار تعیین زمان یا برنامه‌ریزی‌شده) تازه‌ترین؛ برای نشان کارت */
  meeting: { status: MeetingStatus; scheduledAt: string | null } | null;
}
/** سرنخ موفق‌شده که هنوز جزئیات توافقش ثبت نشده است (صف «در انتظار ثبت جزئیات» در بخش توافق‌ها). */
export interface PendingDealDto {
  leadId: string;
  supplierId: string;
  supplierName: string;
  requestId: number;
  requestCode: string;
  requestTitle: string;
  organization: string | null;
  ownerId: string | null;
  owner: string | null;
  wonAt: string | null;
  wonEstimatedAmount: number | null;
  wonNote: string | null;
  estimatedValue: number | null;
}
export interface LeadMeetingDto {
  id: number; status: MeetingStatus; scheduledAt: string | null; notes: string | null; result: string | null;
  createdAt: string; updatedAt: string; createdBy: string | null;
}
export interface CompanyProfileDto {
  siteReviewed?: boolean;
  /** نخستین صفحه‌ای که هر شماره در آن دیده شد. شمارهٔ دستی یا بدون سند لینک ندارد. */
  phoneSources?: Record<string, string>;
  domain: string; status: "pending" | "done" | "failed"; name: string | null; summary: string | null; activity: string | null; foundedYear: number | null;
  phones: string[]; emails: string[]; socials: { platform: string; url: string }[]; addresses: { label: string | null; text: string; source?: string }[]; sources: string[]; error: string | null; updatedAt: string;
}

export interface RequestDetailDto extends RequestItemDto {
  /** برای شرکت‌های گروه null است: فقط آمار می‌بینند، نه تأمین‌کننده‌ها. */
  leadCards: LeadCardDto[] | null;
  description: string | null;
  links: { url: string; title: string | null }[];
  /** عبارت‌های دقیق جست‌وجو برای کشف */
  searchQueries: string[];
  productId: number | null;
  productIds: number[];
  attachments: { id: number; filename: string; mime: string; size: number }[];
  /** کاربر جاری می‌تواند مشخصات و پیوست‌ها را ویرایش کند */
  canEdit: boolean;
}
export interface CandidateDto {
  supplierId: string; name: string; domain: string | null; score: number;
  /** ریز کامل همان لحظهٔ امتیاز (شامل معیارهای حذف‌شده از میانگین) */
  scoreBreakdown?: import("./scoring").BreakdownItem[];
  breakdown: { label: string; value: number; max: number; note?: string; mode?: string; negative?: boolean; pct?: number; share?: number }[];
  calls: number; answered: number; deals: number; inList: boolean; products: string[];
  /** مرحلهٔ سرنخ این تأمین‌کننده در همین نیاز؛ یعنی قبلاً به پایپ‌لاین اضافه شده */
  leadStage?: string;
  /** شناسهٔ همان سرنخ، برای باز کردن کارتش در پایپ‌لاین */
  leadId?: string;
  /** کارشناس مسئول سرنخ همین نیاز */
  leadOwnerName?: string | null;
}

/** یک اجرای کشف در تاریخچهٔ نیاز */
export interface DiscoveryJobHistoryItem {
  startedById?: string | null;
  id: number;
  status: string;
  kind: string;
  startedAt: string;
  finishedAt: string | null;
  startedByName: string | null;
  /** هنوز در صف تأیید */
  pendingCount: number;
  /** تأییدشده / رفته به پایپ‌لاین از همین اجرا */
  pipelineCount: number;
  /** کل نتایج ثبت‌شده در این اجرا (هر وضعیتی) */
  resultCount: number;
  /** برچسب کوتاه حالت کشف (سریع / استاندارد / حرفه‌ای) */
  analysisModeLabel?: string | null;
}

/** یک بار دیده شدن دامنه در کشف وب (نه سطر داخلی CRM) */
export interface DiscoverySupplierRunItem {
  jobId: number;
  requestId: number;
  at: string;
  startedByName: string | null;
  jobStatus: string;
  scope: "this_request" | "other_request";
}

export interface DiscoverySupplierHistorySummary {
  domain: string;
  supplierId: string | null;
  /** تعداد اجراهای کشف وب که این دامنه در آن‌ها آمده */
  webDiscoveryCount: number;
  lastWebDiscoveryAt: string | null;
  lastWebDiscoveryBy: string | null;
  runs: DiscoverySupplierRunItem[];
}

export interface DiscoveryPipelineLeadSummary {
  leadId: string;
  requestId: number;
  requestTitle: string;
  requestCode: string;
  stage: StageId;
  ownerName: string | null;
  lastActionAt: string | null;
  lastActionKind: "call" | "message" | "note" | null;
  lastActionBy: string | null;
  isCurrentRequest: boolean;
}

export interface DiscoverySupplierContextDto {
  historyByDomain: Record<string, DiscoverySupplierHistorySummary>;
  pipelineBySupplier: Record<string, DiscoveryPipelineLeadSummary[]>;
}

export interface DiscoveryActiveOwner {
  id: string;
  name: string;
  leadCount: number;
}
export interface TimelineItemDto {
  at: string; kind: "event" | "call"; text: string; by: string | null; via: string | null; leadId: string | null; supplier: string | null;
  /** false = رویداد جزئی (یادداشت، پیام، ویرایش مشخصات، پیوست…) که پیش‌فرض مخفی است */
  important: boolean;
}

export type LeadTimelineFilter = "all" | "content" | "system" | "team" | "call" | "message" | "note" | "meeting" | "stage";

export interface LeadTimelineCallCardDto {
  outcome: string;
  outcomeLabel: string;
  contactName: string | null;
  answered: boolean;
  note: string | null;
  nextFollowUpAt: string | null;
  stageChange: string | null;
}

export interface LeadThreadSummaryDto {
  count: number;
  lastAt: string | null;
  participants: { id: string; name: string; pick: number | null }[];
}

export interface LeadTimelineItemDto {
  id: string;
  at: string;
  source: "system" | "comment";
  type: string;
  title: string;
  detail: string | null;
  actorId: string | null;
  actorName: string | null;
  actorPick: number | null;
  actorPhoto: boolean;
  fromStage: string | null;
  toStage: string | null;
  edited?: boolean;
  replyTo?: { type: string; id: string; preview: string | null; missing?: boolean };
  callCard?: LeadTimelineCallCardDto;
  reactions: { like: number; dislike: number; mine: "like" | "dislike" | null; users: { id: string; name: string; kind: string }[] };
  thread?: LeadThreadSummaryDto;
}

export interface LeadThreadPageDto {
  anchor: LeadTimelineItemDto;
  replies: LeadTimelineItemDto[];
  nextCursor: string | null;
}
export interface NewRequestBody {
  title: string; purpose?: Purpose; priority?: Priority; kind?: RequestKind | null; dueDate?: string | null; productId?: number | null; productIds?: number[]; categoryId?: number | null; searchQueries?: string[];
  quantity?: string | null; estimatedValue?: number | null; organizationId?: number | null;
  description?: string | null; links?: { url: string; title?: string | null }[]; allowDuplicate?: boolean;
  /** ایجاد دائمی دسته هنگام ثبت نیاز (پس از تأیید کاربر در فرم). */
  newCategory?: { name: string; parentId?: number | null };
}
export interface BoardDto {
  columns: Record<ActiveStageId, { total: number; value: number; cards: LeadCardDto[] }>;
  owners: { id: string; name: string }[];
}

export interface DashboardDto {
  period: string; monthlyTarget: number;
  kpis: { activeLeads: number; inTalk: number; dueNow: number; monthDeals: number; monthDealsValue: number };
  funnel: { label: string; n: number }[];
  followUps: LeadCardDto[];
  requests: RequestItemDto[];
  activity: { kind: "call" | "deal"; at: string | null; text: string; by: string | null }[];
}

/* ---------- گزارش عملکرد ---------- */
export interface PerformanceRow {
  userId: string; name: string; role: string;
  /** کاربر فعال است؛ غیرفعال‌ها فقط به‌خاطر سابقه در گزارش می‌آیند */
  active: boolean;
  calls: number; answered: number; answerRate: number | null; suppliers: number;
  leadsAssigned: number; stageMoves: number; deals: number; dealsValue: number;
  activeLeads: number; overdue: number; assignedRequests: number;
}
export interface PerformanceReportDto {
  range: string; from: string; to: string;
  users: PerformanceRow[];
  totals: Omit<PerformanceRow, "userId" | "name" | "role" | "active">;
  granularity: "day" | "month";
  series: { key: string; calls: number; answered: number; deals: number; dealsValue: number }[];
  funnel: { stage: StageId; n: number }[];
  requests: { open: number; inProgress: number; done: number; cancelled: number; unassigned: number; stale: number };
  targets: { dailyCalls: number; monthlyDeals: number };
}

/** درخت کاتالوگ برای تنظیمات: دستهٔ دوسطحی و محصولات با شمار استفاده */
export interface CatalogCategoryDto { id: number; name: string; parentId: number | null; sortOrder: number; products: number; keywords: string[]; torobRef: string | null; emallsRef: string | null }
export interface CatalogProductDto { id: number; name: string; categoryId: number | null; suppliers: number; requests: number; aliases: string[]; keywords: string[] }
export interface CatalogTreeDto { categories: CatalogCategoryDto[]; products: CatalogProductDto[] }
