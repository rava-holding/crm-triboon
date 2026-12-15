import { eq, sql } from "drizzle-orm";
import { productAliases, products } from "../db/schema";
import { catalogKey as squashKey } from "@triboon/shared";
import { fail, type AppDeps } from "../context";
import { categories } from "../db/schema";

type DbConn = AppDeps["db"] | Parameters<Parameters<AppDeps["db"]["transaction"]>[0]>[0];

/** محصول را با نام نرمال‌شده پیدا می‌کند یا می‌سازد (همان قواعد POST /catalog/products). */
export async function findOrCreateProduct(db: DbConn, input: { name: string; categoryId?: number | null }) {
  const name = input.name.replace(/\s+/g, " ").trim().slice(0, 80);
  if (name.length < 2) fail(400, "نام محصول را وارد کنید", { name: "کوتاه" });
  const key = squashKey(name);
  const all = await db.select({ id: products.id, name: products.name, categoryId: products.categoryId }).from(products);
  const hit = all.find((p) => squashKey(p.name) === key);
  if (hit) return { ...hit, existing: true as const };
  const [alias] = await db.select({ productId: productAliases.productId }).from(productAliases).where(eq(productAliases.key, key));
  if (alias) {
    const p = all.find((x) => x.id === alias.productId);
    if (p) return { ...p, existing: true as const };
  }
  const categoryId = input.categoryId ?? null;
  if (categoryId != null) {
    const [ct] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, categoryId));
    if (!ct) fail(400, "دسته نامعتبر است", { categoryId: "نامعتبر" });
  }
  await db.execute(sql`select pg_advisory_xact_lock(7003)`);
  const again = await db.select({ id: products.id, name: products.name, categoryId: products.categoryId }).from(products);
  const dup = again.find((p) => squashKey(p.name) === key);
  if (dup) return { ...dup, existing: true as const };
  const [row] = await db.insert(products).values({ name, categoryId }).returning({
    id: products.id,
    name: products.name,
    categoryId: products.categoryId,
  });
  return { ...row, existing: false as const };
}