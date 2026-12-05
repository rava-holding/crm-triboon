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
  for (const k of ["title", "name", "label", "filename", "body"]) {
    const v = o[k];
    if (typeof v === "string" && v.trim()) return v.trim().slice(0, 120);
  }
  return null;
};

/** برچسب نوع و شرح کوتاه برای یک ردیف «حذف‌شده». */
export function formatDeletionRow(row: {
  action: string;
  entity: string;
  entityId: string | null;
  before?: unknown;
  after?: unknown;
}): { typeLabel: string; actionLabel: string; detail: string } {
  const b = asObj(row.before);
  const a = asObj(row.after);
  const typeLabel = AUDIT_ENTITY_FA[row.entity] ?? row.entity;
  const actionLabel = AUDIT_DELETION_ACTION_FA[row.action] ?? row.action;

  let detail = pickLabel(b) ?? pickLabel(a) ?? "";
  if (row.action === "merge" && b?.name) detail = String(b.name);
  if (row.action === "delete" && row.entity === "deal" && typeof a?.reason === "string") {
    detail = detail ? `${detail} — ${a.reason}` : a.reason;
  }
  if (row.action === "discovery_hide" && typeof a?.count === "number") {
    detail = `${faNum(a.count)} مورد`;
  }
  if (row.action === "void" && b && typeof b.amount === "number") {
    detail = detail || `${faNum(b.amount)} تومان`;
  }
  if (row.action === "remove_line" && b?.label) detail = String(b.label);
  if (row.action === "revoke" && b?.name) detail = String(b.name);
  if (!detail && row.entityId) detail = row.entityId;

  return { typeLabel, actionLabel, detail };
}