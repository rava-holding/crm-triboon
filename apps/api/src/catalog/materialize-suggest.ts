import { squashKey } from "@triboon/shared";
import { products as catalogProducts } from "../db/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { AppDeps } from "../context";
import { audit } from "../lib/audit";
import { findOrCreateCategory } from "./category-resolve";
import { findOrCreateProduct } from "./product-resolve";
import type { CatalogSuggestion } from "./suggest";

type CatRow = { id: number; name: string; parent_id: number | null };

function categoryDisplayName(cats: CatRow[], id: number | null): string | null {
  if (id == null) return null;
  const c = cats.find((x) => x.id === id);
  if (!c) return null;
  if (c.parent_id != null) {
    const p = cats.find((x) => x.id === c.parent_id);
    return p ? `${p.name} › ${c.name}` : c.name;
  }
  return c.name;
}

/**
 * پیشنهاد بدون محصول/دستهٔ موجود را در کاتالوگ ثبت می‌کند تا فرم نیاز خطای «در فهرست نیست» ندهد.
 */
export async function materializeCatalogSuggestion(
  deps: AppDeps,
  s: CatalogSuggestion,
  title: string,
  actorId: string,
): Promise<CatalogSuggestion> {
  const { db } = deps;
  let categoryId = s.categoryId;
  let products = [...s.products];
  const { proposal, categoryProposal } = s;
  if (s.uncertain || (!products.length && !proposal)) return s;
  if (products.length && products.every((p) => p.categoryId != null)) return s;

  await db.transaction(async (tx) => {
    if (!categoryId && categoryProposal) {
      const cat = await findOrCreateCategory(tx, categoryProposal);
      categoryId = cat.id;
      if (!cat.existing) {
        await audit(tx, { actorId, action: "create", entity: "category", entityId: String(cat.id), after: { name: cat.name, parentId: cat.parentId, via: "suggest" } });
      }
    }
    if (!products.length && proposal) {
      const prod = await findOrCreateProduct(tx, { name: proposal.name, categoryId });
      products = [{ id: prod.id, name: prod.name, categoryId: prod.categoryId }];
      if (!prod.existing) {
        await audit(tx, { actorId, action: "create", entity: "product", entityId: String(prod.id), after: { name: prod.name, categoryId: prod.categoryId, via: "suggest" } });
      }
    }
    // Never reclassify a related product, or overwrite a concurrent manual edit.
    const [item] = products;
    if (categoryId && products.length === 1 && item.categoryId == null && squashKey(item.name) === squashKey(proposal?.name ?? title)) {
      const [updated] = await tx.update(catalogProducts).set({ categoryId })
        .where(and(eq(catalogProducts.id, item.id), isNull(catalogProducts.categoryId))).returning();
      if (updated) {
        await audit(tx, { actorId, action: "update", entity: "product", entityId: String(item.id), after: { categoryId, via: "suggest" } });
      }
      const current = updated ?? (await tx.select().from(catalogProducts).where(eq(catalogProducts.id, item.id)))[0];
      if (current) products = [{ ...item, categoryId: current.categoryId }];
    }
  });

  // Preserve manual catalog edits, but keep the digital need out of physical gifts.
  const finalCategoryId = categoryProposal?.name === "گیفت کارت دیجیتال" && categoryId
    ? categoryId : products.find((p) => p.categoryId != null)?.categoryId ?? categoryId;
  const cats = await db.execute<CatRow>(sql`select id, name, parent_id from categories order by sort_order, id`);
  return {
    products,
    categoryId: finalCategoryId,
    categoryName: categoryDisplayName(cats, finalCategoryId),
    reason: s.reason,
  };
}
