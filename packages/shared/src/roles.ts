/* ---------- نقش‌ها و مجوزها (RBAC) — منبع واحد برای API و فرانت ---------- */
export const ROLES = ["admin", "manager", "finance", "specialist", "org_member"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  admin: "مدیر سیستم",
  manager: "مدیر تهاتر",
  finance: "مالی",
  specialist: "کارشناس تهاتر",
  org_member: "شرکت گروه",
};

export const PERMISSIONS = {
  /** کارشناس فعلاً داشبورد ندارد؛ ورود مستقیم به صف تماس. */
  "dashboard.view": ["admin", "manager", "finance"],
  "requests.create": ["admin", "manager", "specialist", "org_member"],
  "pipeline.work": ["admin", "manager", "specialist"],
  /** حذف دائم سرنخ از پایپ‌لاین (کارشناس فقط سرنخ بدون سابقه را می‌تواند حذف کند) */
  "leads.delete": ["admin", "manager"],
  /** شمارهٔ تماس و مخاطبان تأمین‌کننده؛ شرکت‌های گروه هرگز نمی‌بینند. */
  "suppliers.contacts.view": ["admin", "manager", "specialist"],
  /** اساین نیاز/سرنخ به یک نفر و تغییر مسئول */
  "requests.assign": ["admin", "manager"],
  /** ساخت و ویرایش پروفایل‌های امتیازدهی کشف */
  "discovery.configure": ["admin", "manager"],
  /** حساب فی‌مابین با طرف‌حساب‌ها: مشاهده، ثبت تعهد و استفاده، و ابطال/بستن/لینک اشتراک */
  "accounts.view": ["admin", "manager", "finance", "specialist"],
  "accounts.manage": ["admin", "manager", "specialist"],
  "accounts.admin": ["admin", "manager"],
  "reports.view": ["admin", "manager", "finance", "specialist"],
  /** ساخت توکن شخصی API/MCP */
  "mcp.use": ["admin", "manager", "finance", "specialist"],
  "deals.view": ["admin", "manager", "finance", "specialist"],
  /** حذف توافق (با دلیل، فقط در ماه باز) */
  "deals.delete": ["admin"],
  "deals.manage": ["admin", "manager", "specialist"],
  /** کمیسیون و تسویه: کارشناس فقط تسویهٔ خودش را می‌بیند (در API محدود می‌شود). */
  "commissions.view": ["admin", "manager", "finance", "specialist"],
  "commissions.manage": ["admin", "manager", "finance"],
  "commissions.config": ["admin", "manager"],
  "commissions.approve.manager": ["admin", "manager"],
  "commissions.approve.finance": ["admin", "finance"],
  /** مدیریت کاتالوگ: دسته‌ها، محصولات و ادغام */
  "catalog.manage": ["admin", "manager", "specialist"],
  "settings.view": ["admin", "manager"],
  "settings.manage": ["admin"],
  "users.manage": ["admin"],
} as const satisfies Record<string, readonly Role[]>;
export type Permission = keyof typeof PERMISSIONS;

export const can = (role: Role, perm: Permission) =>
  (PERMISSIONS[perm] as readonly Role[]).includes(role);

/** صفحهٔ اصلی پس از ورود یا کلیک روی لوگو. */
export const homePath = (role: Role): string => {
  if (can(role, "dashboard.view")) return "/";
  if (can(role, "pipeline.work")) return "/calls";
  return "/request";
};

export const isRole = (v: unknown): v is Role => typeof v === "string" && (ROLES as readonly string[]).includes(v);
