import { eq } from "drizzle-orm";
import { requireEnv } from "../env";
import { hashPassword, MIN_PASSWORD_LENGTH } from "../lib/password";
import { createDb, type Db } from "./client";
import { organizations, users } from "./schema";
import { ensureDefaultRules } from "../commissions/defaults";

export const ORGANIZATIONS = [
  { code: "triboon", name: "تریبون" },
  { code: "avisheh", name: "آویشه" },
  { code: "imaj", name: "ایماژ" },
  { code: "yektanet", name: "یکتانت" },
  { code: "kousha", name: "کوشا (شخصی)" },
];

/** idempotent: سازمان‌ها را اضافه می‌کند و اگر مدیر وجود نداشته باشد می‌سازد (رمز موجود را تغییر نمی‌دهد). */
export async function seed(db: Db, admin: { username: string; password: string; name: string }) {
  await db.insert(organizations).values(ORGANIZATIONS).onConflictDoNothing({ target: organizations.code });
  await ensureDefaultRules(db);

  const username = admin.username.trim().toLowerCase();
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.username, username));
  if (existing) return { adminCreated: false };
  if (admin.password.length < MIN_PASSWORD_LENGTH) throw new Error(`ADMIN_PASSWORD حداقل ${MIN_PASSWORD_LENGTH} کاراکتر`);
  const [tri] = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.code, "triboon"));
  await db.insert(users).values({
    username, name: admin.name, role: "admin", organizationId: tri.id,
    passwordHash: await hashPassword(admin.password),
  });
  return { adminCreated: true };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { db, close } = createDb(requireEnv("DATABASE_URL"));
  const res = await seed(db, {
    username: process.env.ADMIN_USERNAME ?? "admin",
    password: requireEnv("ADMIN_PASSWORD"),
    name: process.env.ADMIN_NAME ?? "مدیر سیستم",
  });
  await close();
  console.log(res.adminCreated ? "seed done (admin created)" : "seed done (admin already existed)");
}
