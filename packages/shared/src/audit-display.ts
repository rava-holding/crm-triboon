import { faNum } from "./format";

/** رویدادهایی که در تنظیمات ← «حذف‌شده‌ها» نمایش داده می‌شوند. */
export const AUDIT_DELETION_ACTIONS = [
  "delete",
  "detach",
  "remove_line",
  "revoke",
  "revoke_link",
  "void",
  "remove_avatar",
  "merge",
  "discovery_hide",
  "archive",
  "archive_stale",
  "unpipeline",
] as const;

export const AUDIT_ENTITY_FA: Record<string, string> = {
  request: "نیاز",
  lead: "سرنخ",
  lead_comment: "پیام سرنخ",
  deal: "توافق",
  supplier: "تأمین‌کننده",
  contact: "مخاطب",
  product: "محصول",
  category: "دسته",
  scoring_profile: "پروفایل امتیازدهی",
  settlement: "تسویه",
  api_token: "توکن MCP",
  account: "حساب",
  account_entry: "ردیف حساب",
  facility: "تعهد",
  ai_provider: "ارائه‌دهندهٔ هوش مصنوعی",
  user: "کاربر",
  discovery: "نتایج کشف",
  organization: "سازمان",
  barter_list: "لیست تهاتر",
  setting: "تنظیم",
};

export const AUDIT_DELETION_ACTION_FA: Record<string, string> = {
  delete: "حذف دائمی",
  detach: "حذف پیوست",
  remove_line: "حذف ردیف تسویه",
  revoke: "لغو توکن",
  revoke_link: "لغو لینک اشتراک",
  void: "ابطال ردیف",
  remove_avatar: "حذف عکس پروفایل",
  merge: "ادغام (حذف تکراری)",
  discovery_hide: "حذف از نتایج کشف",
  archive: "بایگانی",
  archive_stale: "بایگانی خودکار",
  unpipeline: "خارج از پایپ‌لاین",
};

const asObj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

const pickLabel = (o: Record<string, unknown> | null): string | null => {
  if (!o) return null;
  for (const k of ["title", "name", "label", "filename"]) {
    const v = o[k];
    if (typeof v === "string" && v.trim()) return v.trim().slice(0, 120);
  }
  const body = o.body;
  if (typeof body === "string" && body.trim()) return body.trim().slice(0, 80);
  return null;
};

const pickReason = (b: Record<string, unknown> | null, a: Record<string, unknown> | null): string | null => {
  for (const o of [a, b]) {
    if (!o) continue;
    for (const k of ["reason", "note", "voidReason", "overdrawReason"]) {
      const v = o[k];
      if (typeof v === "string" && v.trim()) return v.trim().slice(0, 500);
    }
  }
  return null;
};

/** برچسب نوع، عنوان مورد و توضیح/دلیل (در صورت ثبت) برای یک ردیف «حذف‌شده». */
export function formatDeletionRow(row: {
  action: string;
  entity: string;
  entityId: string | null;
  before?: unknown;
  after?: unknown;
}): { typeLabel: string; actionLabel: string; title: string; reason: string | null } {
  const b = asObj(row.before);
  const a = asObj(row.after);
  const typeLabel = AUDIT_ENTITY_FA[row.entity] ?? row.entity;
  const actionLabel = AUDIT_DELETION_ACTION_FA[row.action] ?? row.action;
  const reason = pickReason(b, a);

  let title = pickLabel(b) ?? pickLabel(a) ?? "";
  if (row.action === "merge" && b?.name) title = String(b.name);
  if (row.action === "discovery_hide" && typeof a?.count === "number") {
    title = `${faNum(a.count)} مورد از نتایج کشف`;
  }
  if (row.action === "void" && typeof b?.amount === "number") {
    title = title || `ردیف ${faNum(b.amount)} تومان`;
  }
  if (row.action === "remove_line" && b?.label) title = String(b.label);
  if (row.action === "revoke" && b?.name) title = String(b.name);
  if (!title && row.entityId) {
    if (row.entity === "request" && /^\d+$/.test(row.entityId)) title = `نیاز ${faNum(row.entityId)}`;
    else if (row.entity === "discovery" && /^\d+$/.test(row.entityId)) title = `کشف نیاز ${faNum(row.entityId)}`;
    else title = row.entityId.length > 20 ? `${row.entityId.slice(0, 8)}…` : row.entityId;
  }

  return { typeLabel, actionLabel, title, reason };
}