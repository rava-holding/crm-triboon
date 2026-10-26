/* ---------- حساب فی‌مابین با طرف‌حساب‌ها ----------
 * تعهد اعتبار (facility) بین ما و یک طرف‌حساب، با جهت: «received» = آن‌ها به ما اعتبار داده‌اند و ما استفاده می‌کنیم،
 * «given» = ما به آن‌ها اعتبار داده‌ایم و آن‌ها استفاده می‌کنند. همهٔ مبالغ تومان صحیح‌اند. */

export const FACILITY_DIRECTIONS = ["received", "given"] as const;
export type FacilityDirection = (typeof FACILITY_DIRECTIONS)[number];
export const DIRECTION_LABELS: Record<FacilityDirection, string> = { received: "دریافتی (آن‌ها به ما داده‌اند)", given: "اعطایی (ما به آن‌ها داده‌ایم)" };
export const DIRECTION_SHORT: Record<FacilityDirection, string> = { received: "دریافتی", given: "اعطایی" };

export const ASSET_KINDS = ["goods", "service", "media", "panel", "other"] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];
export const ASSET_LABELS: Record<AssetKind, string> = { goods: "کالا", service: "خدمت", media: "رسانه / تبلیغات", panel: "اعتبار پنل", other: "سایر" };

export const FACILITY_BASES = ["verbal", "chat", "written", "contract", "invoice"] as const;
export type FacilityBasis = (typeof FACILITY_BASES)[number];
export const BASIS_LABELS: Record<FacilityBasis, string> = { verbal: "لفظی (تلفنی/حضوری)", chat: "پیام و چت", written: "نوشتهٔ رسمی / ایمیل", contract: "قرارداد", invoice: "پیش‌فاکتور / فاکتور" };

export const FACILITY_STATUSES = ["active", "closed", "cancelled"] as const;
export type FacilityStatus = (typeof FACILITY_STATUSES)[number];
export const FACILITY_STATUS_LABELS: Record<FacilityStatus, string> = { active: "فعال", closed: "بسته‌شده", cancelled: "لغوشده" };

export const ENTRY_TYPES = ["usage", "adjust", "payment_out", "payment_in"] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];
export const ENTRY_LABELS: Record<EntryType, string> = { usage: "استفاده", adjust: "تعدیل", payment_out: "پرداخت نقدی ما", payment_in: "دریافت نقدی از آن‌ها" };

export const ACK_STATES = ["none", "confirmed", "disputed"] as const;
export type AckState = (typeof ACK_STATES)[number];
export const ACK_LABELS: Record<AckState, string> = { none: "بررسی‌نشده", confirmed: "تأییدشده توسط طرف‌حساب", disputed: "مورد اعتراض" };

export interface FacilityDto {
  id: string; supplierId: string; legacy: boolean;
  direction: FacilityDirection; assetKind: AssetKind; title: string; amount: number;
  basis: FacilityBasis; evidence: string | null; evidenceUrl: string | null;
  validFrom: string | null; validUntil: string | null; status: FacilityStatus; closedReason: string | null;
  orgIds: number[]; orgNames: string[]; dealId: string | null; ownerName: string | null;
  /** فقط برای کارکنان */ internalNote: string | null;
  createdAt: string | null;
  used: number; remaining: number; overdrawn: boolean; expired: boolean; expiresInDays: number | null;
  attachments: { id: number; filename: string; mime: string; size: number }[];
}

export interface EntryDto {
  id: string; supplierId: string; facilityId: string | null; facilityTitle: string | null; direction: FacilityDirection | null; legacy: boolean;
  type: EntryType; amount: number; increases: boolean;
  occurredOn: string; description: string | null; orgIds: number[]; orgNames: string[]; dealId: string | null; visible: boolean;
  voided: boolean; voidReason: string | null; ack: AckState; ackNote: string | null; ackAt: string | null;
  createdByName: string | null; createdAt: string | null;
}

export interface CommentDto { id: number; facilityId: string | null; entryId: string | null; author: "staff" | "counterparty"; authorName: string; body: string; createdAt: string; resolved: boolean; public: boolean }

export interface DirectionTotals { committed: number; used: number; remaining: number; overdrawn: number; open: number }
export interface AccountSummaryDto {
  received: DirectionTotals; given: DirectionTotals;
  paymentsOut: number; paymentsIn: number;
  /** مثبت = ما بدهکاریم (آن‌ها بیشتر داده‌اند)، منفی = آن‌ها بدهکارند */
  net: number;
  openDisputes: number; expiringSoon: number; activeFacilities: number;
}

const EMPTY: DirectionTotals = { committed: 0, used: 0, remaining: 0, overdrawn: 0, open: 0 };

/** مصرف‌شدهٔ یک تعهد از روی ریز حساب (ابطال‌شده‌ها حساب نمی‌شوند). */
export function usedOf(entries: Pick<EntryDto, "type" | "amount" | "increases" | "voided" | "facilityId">[], facilityId: string): number {
  let used = 0;
  for (const e of entries) {
    if (e.voided || e.facilityId !== facilityId) continue;
    if (e.type === "usage") used += e.amount;
    else if (e.type === "adjust") used += e.increases ? e.amount : -e.amount;
  }
  return used;
}

/** تعداد روز تا انقضا نسبت به امروز (YYYY-MM-DD)؛ منفی = منقضی شده. */
export function daysUntil(date: string | null, today: string): number | null {
  if (!date) return null;
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** جمع‌بندی حساب: جمع تعهد/مصرف/مانده هر جهت، پرداخت‌های نقدی و تراز. */
export function summarizeAccount(
  facilities: Pick<FacilityDto, "direction" | "amount" | "used" | "status" | "expiresInDays">[],
  entries: Pick<EntryDto, "type" | "amount" | "voided" | "ack" | "facilityId">[],
): AccountSummaryDto {
  const acc = { received: { ...EMPTY }, given: { ...EMPTY } };
  let active = 0, expiring = 0;
  for (const f of facilities) {
    if (f.status === "cancelled") continue;
    const t = acc[f.direction];
    t.committed += f.amount; t.used += f.used;
    const rest = f.amount - f.used;
    if (rest < 0) t.overdrawn += -rest;
    // تعهد بسته‌شده دیگر «باز» نیست حتی اگر مصرف نشده باشد
    else if (f.status === "active") t.open += rest;
    if (f.status === "active") { active++; if (f.expiresInDays !== null && f.expiresInDays >= 0 && f.expiresInDays <= 30 && f.amount - f.used > 0) expiring++; }
  }
  for (const t of [acc.received, acc.given]) t.remaining = t.committed - t.used;
  let out = 0, inn = 0, disputes = 0;
  for (const e of entries) {
    if (e.voided) continue;
    if (e.type === "payment_out") out += e.amount;
    else if (e.type === "payment_in") inn += e.amount;
    if (e.ack === "disputed") disputes++;
  }
  return { ...acc, paymentsOut: out, paymentsIn: inn, net: acc.received.used - acc.given.used - out + inn, openDisputes: disputes, expiringSoon: expiring, activeFacilities: active };
}
