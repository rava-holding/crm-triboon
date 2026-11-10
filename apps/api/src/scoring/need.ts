import { sql } from "drizzle-orm";
import type { Db } from "../db/client";

/** یک سوال روشن‌ساز و پاسخ انتخاب‌شده یا نوشته‌شدهٔ کاربر */
export interface BriefAnswer { question: string; answer: string }
export interface NeedProduct { id: number; name: string; keywords: string[] }
export interface NeedCategory { id: number; name: string; path: string; keywords: string[]; torobRef: string | null; emallsRef: string | null }
/** آنچه از یک نیاز برای شباهت متنی، عبارت‌های کشف و پرسش هوشمند لازم است. */
export interface NeedContext {
  title: string; description: string | null;
  /** پاسخ درخواست‌دهنده به سوال‌های روشن‌ساز پیش از کشف (می‌تواند خالی باشد) */
  brief: BriefAnswer[];
  products: NeedProduct[]; category: NeedCategory | null;
  /** عبارت‌های جست‌وجوی خود کاربر برای این نیاز (کلمه‌های دقیق‌تر از عنوان کلی) */
  searchQueries: string[];
  /** گروه‌های شباهت متنی: هر گروه یک عبارت اصلی با مترادف‌هایش (عنوان، هر محصول، دسته) */
  groups: string[][];
}

type Row = {
  title: string; description: string | null; product_id: number | null; category_id: number | null; brief: { answers?: BriefAnswer[] } | null; queries: string[] | null;
};

/** نیاز را با همهٔ محصولات (request_products؛ اولین = محصول اصلی) و دستهٔ صریح یا دستهٔ محصول اصلی می‌خواند. */
export async function loadNeed(db: Db, requestId: number): Promise<NeedContext> {
  const [r] = await db.execute<Row>(sql`select title, description, product_id, category_id, discovery_brief brief, search_queries queries from barter_requests where id = ${requestId}`);
  if (!r) return buildNeed("", null, [], null);
  const linked = await db.execute<{ product_id: number }>(sql`select product_id from request_products where request_id = ${requestId}`);
  const ids = [...new Set([...(r.product_id ? [r.product_id] : []), ...linked.map((l) => l.product_id)])];
  const prods = ids.length ? await db.execute<{ id: number; name: string; keywords: string[]; category_id: number | null }>(sql`
    select p.id, p.name, p.keywords, p.category_id from products p where p.id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})
    order by (p.id = ${r.product_id ?? -1}) desc, p.name`) : [];
  const catId = r.category_id ?? prods[0]?.category_id ?? null;
  let category: NeedCategory | null = null;
  if (catId) {
    const [c] = await db.execute<{ id: number; name: string; keywords: string[]; torob_ref: string | null; emalls_ref: string | null; parent_name: string | null; parent_torob: string | null; parent_emalls: string | null }>(sql`
      select c.id, c.name, c.keywords, c.torob_ref, c.emalls_ref, pc.name parent_name, pc.torob_ref parent_torob, pc.emalls_ref parent_emalls
      from categories c left join categories pc on pc.id = c.parent_id where c.id = ${catId}`);
    if (c) category = {
      id: c.id, name: c.name, keywords: c.keywords, path: c.parent_name ? `${c.parent_name} › ${c.name}` : c.name,
      torobRef: c.torob_ref ?? c.parent_torob, emallsRef: c.emalls_ref ?? c.parent_emalls,
    };
  }
  return buildNeed(r.title, r.description, prods.map((p) => ({ id: p.id, name: p.name, keywords: p.keywords })), category, r.brief?.answers ?? [], r.queries ?? []);
}

export function buildNeed(title: string, description: string | null, products: NeedProduct[], category: NeedCategory | null, brief: BriefAnswer[] = [], searchQueries: string[] = []): NeedContext {
  const groups: string[][] = [];
  if (title.trim()) groups.push([title]);
  for (const p of products) groups.push([p.name, ...p.keywords]);
  if (category) groups.push([category.name, ...category.keywords]);
  // هر عبارت جست‌وجو هم یک گروه است: فروشگاهی که با «مداد» یا «خودکار» پیدا شده نباید فقط چون «لوازم تحریر» در متنش نیست صفر شود
  for (const q of searchQueries.slice(0, 6)) if (q.trim()) groups.push([q]);
  return { title, description, brief, products, category, searchQueries, groups };
}

/** نمایش فشردهٔ نیاز برای مدل زبانی. */
export const needForAi = (n: NeedContext) => ({
  title: n.title,
  description: n.description?.slice(0, 300) || undefined,
  brief: n.brief.length ? n.brief.map((b) => ({ question: b.question.slice(0, 200), answer: b.answer.slice(0, 200) })) : undefined,
  products: n.products.map((p) => ({ name: p.name, keywords: p.keywords.slice(0, 8) })),
  category: n.category ? { path: n.category.path, keywords: n.category.keywords.slice(0, 8) } : undefined,
  searchPhrases: n.searchQueries.length ? n.searchQueries.slice(0, 6) : undefined,
});
