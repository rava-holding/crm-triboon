import { sql } from "drizzle-orm";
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

function cleanGenericName(raw: string): string | null {
  const name = raw.replace(/\s+/g, " ").trim().slice(0, 80);
  if (name.length < 2) return null;
  if (/[0-9۰-۹٠-٩]{3,}/.test(name)) return null;
  if (name.split(/\s+/).length > 5) return null;
  return name;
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
  let proposal = s.proposal ?? null;
  const categoryProposal = s.categoryProposal ?? null;

  const needsWrite = Boolean(categoryProposal?.name?.trim() || (!products.length && (proposal?.name?.trim() || cleanGenericName(title))));
  if (needsWrite) {
    await db.transaction(async (tx) => {
      if (categoryProposal?.name?.trim()) {
        const cat = await findOrCreateCategory(tx, { name: categoryProposal.name.trim(), parentId: categoryProposal.parentId });
        if (!categoryId) categoryId = cat.id;
        if (!cat.existing) {
          await audit(tx, { actorId, action: "create", entity: "category", entityId: String(cat.id), after: { name: cat.name, parentId: cat.parentId, via: "suggest" } });
        }
      }

      if (!products.length) {
        const fromTitle = title.split(/\s+/).filter((w) => w.length >= 2 && !/[0-9۰-۹٠-٩]/.test(w)).slice(0, 4).join(" ");
        const productName = proposal?.name?.trim() || cleanGenericName(fromTitle) || cleanGenericName(title.trim());
        const cid = proposal?.categoryId ?? categoryId ?? null;
        if (productName) {
          const prod = await findOrCreateProduct(tx, { name: productName, categoryId: cid });
          products = [{ id: prod.id, name: prod.name, categoryId: prod.categoryId }];
          if (!categoryId && prod.categoryId != null) categoryId = prod.categoryId;
          if (!prod.existing) {
            await audit(tx, { actorId, action: "create", entity: "product", entityId: String(prod.id), after: { name: prod.name, categoryId: prod.categoryId, via: "suggest" } });
          }
          proposal = null;
        }
      }
    });
  }

  const needsPersist = (s.proposal || s.categoryProposal) && (products.length > 0 || categoryId != null);
  const resolved = products.length > 0 || categoryId != null;
  if (!resolved && !needsPersist) return s;

  const cats = await db.execute<CatRow>(sql`select id, name, parent_id from categories order by sort_order, id`);
  const finalCategoryId = products.find((p) => p.categoryId != null)?.categoryId ?? categoryId;
  const reason =
    s.reason && resolved && s.uncertain
      ? s.reason.replace(/اما محصولی از این نوع در فهرست موجود نیست\.?/, "محصول مرتبط در کاتالوگ ثبت شد.")
      : s.reason;

  return {
    products,
    categoryId: finalCategoryId,
    categoryName: categoryDisplayName(cats, finalCategoryId),
    reason: reason ?? (products.length ? "محصول و دسته در کاتالوگ ثبت شد" : null),
    uncertain: undefined,
    proposal: null,
    categoryProposal: null,
  };
}