import { eq, sql } from "drizzle-orm";
import { categories } from "../db/schema";
import { catalogKey as squashKey } from "@triboon/shared";
import { fail, type AppDeps } from "../context";

type DbConn = AppDeps["db"] | Parameters<Parameters<AppDeps["db"]["transaction"]>[0]>[0];

/**
 * مترادف‌های رایج فقط برای جلوگیری از ساخت دستهٔ تکراری (نه ادغام یا جابه‌جایی خودکار).
 * هر گروه باید کوتاه و هم‌معنا باشد؛ دسته‌های واقعاً متفاوت اضافه نشوند.
 */
const CATEGORY_SYNONYM_GROUPS: readonly string[][] = [
  ["تجهیزات صدا", "لوازم صوتی"],
  ["لوازم تحریر", "نوشت‌افزار", "نوشت افزار"],
  ["کولر گازی", "سرمایش"],
];

const synonymKeysForName = (name: string): Set<string> => {
  const k = squashKey(name);
  const keys = new Set<string>([k]);
  for (const group of CATEGORY_SYNONYM_GROUPS) {
    const normalized = group.map((g) => squashKey(g));
    if (normalized.includes(k)) for (const x of normalized) keys.add(x);
  }
  return keys;
};

/** نام دستهٔ قابل ثبت: بدون برند/مدل و بدون عدد طولانی. */
export function cleanCategoryName(raw: string): string | null {
  const name = raw.replace(/\s+/g, " ").trim().slice(0, 60);
  if (name.length < 2) return null;
  if (/[0-9۰-۹٠-٩]{3,}/.test(name)) return null;
  if (name.split(/\s+/).length > 5) return null;
  return name;
}

/** تطابق نام دسته با squashKey، کلیدواژه و مترادف‌های محدود. */
export async function findCategoryByNormalizedName(db: DbConn, name: string) {
  const keys = synonymKeysForName(name);
  const rows = await db.select({ id: categories.id, name: categories.name, parentId: categories.parentId, keywords: categories.keywords }).from(categories);
  return rows.find((c) => keys.has(squashKey(c.name)) || (c.keywords ?? []).some((kw) => keys.has(squashKey(kw)))) ?? null;
}

async function assertTopLevelParent(db: DbConn, parentId: number) {
  const [p] = await db.select({ id: categories.id, parentId: categories.parentId }).from(categories).where(eq(categories.id, parentId));
  if (!p) fail(400, "دستهٔ والد نامعتبر است", { parentId: "نامعتبر" });
  if (p.parentId !== null) fail(400, "دسته‌بندی فقط دو سطح دارد؛ زیردسته نمی‌تواند والد باشد", { parentId: "سطح سوم مجاز نیست" });
}

/** اعتبارسنجی newCategory قبل از INSERT (ثبت یا ویرایش نیاز). */
export async function validateNewCategoryInput(db: DbConn, input: { name: string; parentId?: number | null }) {
  const name = cleanCategoryName(input.name);
  if (!name) fail(400, "نام دسته نامعتبر است", { name: "نامعتبر" });
  const dup = await findCategoryByNormalizedName(db, name);
  if (dup) return { name: dup.name, parentId: dup.parentId, existingId: dup.id as number | null };
  const parentId = input.parentId ?? null;
  if (parentId != null) {
    if (!Number.isInteger(parentId) || parentId <= 0) fail(400, "دستهٔ والد نامعتبر است", { parentId: "نامعتبر" });
    await assertTopLevelParent(db, parentId);
  }
  return { name, parentId, existingId: null as number | null };
}

/**
 * دسته را با نام نرمال‌شده پیدا می‌کند یا می‌سازد؛ برای ثبت نیاز (نه حین تایپ).
 * SAVEPOINT از abort کل تراکنش پس از 23505 جلوگیری می‌کند.
 */
export async function findOrCreateCategory(db: DbConn, input: { name: string; parentId?: number | null }) {
  const validated = await validateNewCategoryInput(db, input);
  if (validated.existingId != null) {
    const hit = await db.select({ id: categories.id, name: categories.name, parentId: categories.parentId }).from(categories).where(eq(categories.id, validated.existingId));
    return { ...hit[0], existing: true };
  }
  const { name, parentId } = validated;
  await db.execute(sql`select pg_advisory_xact_lock(7002)`);
  const again = await findCategoryByNormalizedName(db, name);
  if (again) return { ...again, existing: true };
  const [{ next }] = await db.execute<{ next: number }>(sql`select coalesce(max(sort_order), 0) + 1 next from categories`);
  await db.execute(sql`SAVEPOINT triboon_cat_create`);
  try {
    const [row] = await db.insert(categories).values({ name, parentId, sortOrder: next }).returning({
      id: categories.id, name: categories.name, parentId: categories.parentId,
    });
    await db.execute(sql`RELEASE SAVEPOINT triboon_cat_create`);
    return { ...row, existing: false };
  } catch (e) {
    await db.execute(sql`ROLLBACK TO SAVEPOINT triboon_cat_create`);
    const code = (e as { code?: string }).code;
    if (code === "23505") {
      const hit = await findCategoryByNormalizedName(db, name);
      if (hit) return { ...hit, existing: true };
    }
    throw e;
  }
}