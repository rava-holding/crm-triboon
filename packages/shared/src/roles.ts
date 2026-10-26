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
  "dashboard.view": ["admin", "manager", "finance", "specialist"],
  "requests.create": ["admin", "manager", "specialist", "org_member"],
  "pipeline.work": ["admin", "manager", "specialist"],
  /** شمارهٔ تماس و مخاطبان تأمین‌کننده؛ شرکت‌های گروه هرگز نمی‌بینند. */
  "suppliers.contacts.view": ["admin", "manager", "specialist"],
  "deals.view": ["admin", "manager", "finance", "specialist"],
  "deals.manage": ["admin", "manager", "specialist"],
  "settings.view": ["admin", "manager"],
  "settings.manage": ["admin"],
  "users.manage": ["admin"],
} as const satisfies Record<string, readonly Role[]>;
export type Permission = keyof typeof PERMISSIONS;

export const can = (role: Role, perm: Permission) =>
  (PERMISSIONS[perm] as readonly Role[]).includes(role);

export const isRole = (v: unknown): v is Role => typeof v === "string" && (ROLES as readonly string[]).includes(v);
