import type { Role } from "./roles";
import type { SettingDef } from "./settings";

/* ---------- قرارداد داده‌های API ---------- */
export interface OrganizationDto { id: number; code: string; name: string }

export interface UserDto {
  id: string;
  username: string;
  name: string;
  role: Role;
  organizationId: number | null;
  isActive: boolean;
  lastLoginAt: string | null;
}

export interface SettingDto {
  def: SettingDef;
  /** برای کلیدهای secret همیشه null است. */
  value: string | number | boolean | null;
  /** فقط برای secret: آیا مقداری ذخیره شده است. */
  isSet: boolean;
  updatedAt: string | null;
}

export interface ApiErrorBody { error: string; fields?: Record<string, string> }

/* ---------- تأمین‌کننده و تماس ---------- */
import type { CallOutcome } from "./normalize";
import type { StageId } from "./stages";

export interface SupplierListItem {
  id: string;
  name: string;
  domain: string | null;
  doNotContact: boolean;
  isPartner: boolean;
  calls: number;
  answered: number;
  lastCallAt: string | null;
  products: string[];
  phone: string | null;
}

export interface SupplierListDto { total: number; page: number; pageSize: number; items: SupplierListItem[] }

export interface SupplierFiltersDto {
  categories: { id: number; name: string }[];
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

export interface SupplierDetailDto {
  id: string;
  name: string;
  domain: string | null;
  city: string | null;
  notes: string | null;
  source: string;
  doNotContact: boolean;
  yektanetAdvertiserId: string | null;
  partnerInfo: PartnerInfoDto | null;
  products: string[];
  contacts: { id: string; name: string | null; role: string | null; channel: "tel" | "whatsapp" | "meet"; phone: string | null; phoneDisplay: string | null; phoneRaw: string | null }[];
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
export interface QueueDto { due: QueueItemDto[]; fresh: QueueItemDto[] }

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
  recipientOrgId: number | null; recipientOrg: string | null; specialistId: string | null; specialist: string | null;
  dealDate: string; period: string; goods: string | null; note: string | null; isAsset: boolean;
  cashPaidAmount: number; resoldTo: string | null; usage: "unknown" | "used" | "unused";
  source: string; total: number; lines: DealLineDto[];
}
export interface CreditBalanceDto { supplierId: string; supplierName: string; kind: CreditKind; granted: number; consumed: number; balance: number }
