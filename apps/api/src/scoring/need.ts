import { sql } from "drizzle-orm";
import type { RequestKind } from "@triboon/shared";
import type { Db } from "../db/client";

/** یک سوال روشن‌ساز و پاسخ انتخاب‌شده یا نوشته‌شدهٔ کاربر */
export interface BriefAnswer { question: string; answer: string }
export interface NeedProduct { id: number; name: string; keywords: string[] }
export interface NeedCategory { id: number; name: string; path: string; keywords: string[]; torobRef: string | null; emallsRef: string | null }

export interface NeedReferenceLink { title: string | null; host: string }

/** آنچه از یک نیاز برای شباهت متنی، عبارت‌های کشف و پرسش هوشمند لازم است. */
export interface NeedContext {
  title: string;
  description: string | null;
  /** پاسخ درخواست‌دهنده به سوال‌های روشن‌ساز پیش از کشف (می‌تواند خالی باشد) */
  brief: BriefAnswer[];
  products: NeedProduct[];
  category: NeedCategory | null;
  /** true وقتی کاربر در فرم نیاز دسته را خودش انتخاب کرده (نه فقط از محصول) */
  categoryExplicit: boolean;
  searchQueries: string[];
  kind: RequestKind | null;
  purposeKey: string;
  purposeLabel: string | null;
  quantity: string | null;
  /** مبلغ به ریال در دیتابیس */
  estimatedValueRial: number | null;
  dueDate: string | null;
  referenceLinks: NeedReferenceLink[];
  attachmentCount: number;
  /** گروه‌های شباهت متنی محصول‌محور (عنوان، محصول، عبارت جست‌وجو — بدون نام دسته) */
  productGroups: string[][];
  /** همان productGroups؛ برای سازگاری با کد قدیمی */
  groups: string[][];
}

type Row = {
  title: string;
  description: string | null;
  product_id: number | null;
  category_id: number | null;
  brief: { answers?: BriefAnswer[] } | null;
  queries: string[] | null;
  kind: string | null;
  purpose: string;
  quantity: string | null;
  estimated_value: string | null;
  due_date: string | null;
  links: { url: string; title: string | null }[] | null;
  purpose_label: string | null;
};

function linkHost(url: string): string | null {
  try {
    const h = new URL(url).hostname.replace(/^www\./i, "");
    return h.slice(0, 80) || null;
  } catch {
    return null;
  }
}

/** نیاز را با همهٔ محصولات (request_products؛ اولین = محصول اصلی) و دستهٔ صریح یا دستهٔ محصول اصلی می‌خواند. */
export async function loadNeed(db: Db, requestId: number): Promise<NeedContext> {
  const [r] = await db.execute<Row>(sql`
    select r.title, r.description, r.product_id, r.category_id, r.discovery_brief brief, r.search_queries queries,
      r.kind, r.purpose, r.quantity, r.estimated_value::text, r.due_date::text, r.links,
      (select p.label from request_purposes p where p.key = r.purpose limit 1) purpose_label
    from barter_requests r where r.id = ${requestId}`);
  if (!r) {
    return buildNeed("", null, [], null, false, [], [], {
      kind: null, purposeKey: "unknown", purposeLabel: null, quantity: null, estimatedValueRial: null,
      dueDate: null, referenceLinks: [], attachmentCount: 0,
    });
  }

  const [att] = await db.execute<{ n: number }>(sql`select count(*)::int n from request_attachments where request_id = ${requestId}`);

  const linked = await db.execute<{ product_id: number }>(sql`select product_id from request_products where request_id = ${requestId}`);
  const ids = [...new Set([...(r.product_id ? [r.product_id] : []), ...linked.map((l) => l.product_id)])];
  const prods = ids.length ? await db.execute<{ id: number; name: string; keywords: string[]; category_id: number | null }>(sql`
    select p.id, p.name, p.keywords, p.category_id from products p where p.id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})
    order by (p.id = ${r.product_id ?? -1}) desc, p.name`) : [];

  const categoryExplicit = r.category_id != null;
  const catId = r.category_id ?? prods[0]?.category_id ?? null;
  let category: NeedCategory | null = null;
  if (catId) {
    const [c] = await db.execute<{ id: number; name: string; keywords: string[]; torob_ref: string | null; emalls_ref: string | null; parent_name: string | null; parent_torob: string | null; parent_emalls: string | null }>(sql`
      select c.id, c.name, c.keywords, c.torob_ref, c.emalls_ref, pc.name parent_name, pc.torob_ref parent_torob, pc.emalls_ref parent_emalls
      from categories c left join categories pc on pc.id = c.parent_id where c.id = ${catId}`);
    if (c) {
      category = {
        id: c.id, name: c.name, keywords: c.keywords, path: c.parent_name ? `${c.parent_name} › ${c.name}` : c.name,
        torobRef: c.torob_ref ?? c.parent_torob, emallsRef: c.emalls_ref ?? c.parent_emalls,
      };
    }
  }

  const links = Array.isArray(r.links) ? r.links : [];
  const referenceLinks: NeedReferenceLink[] = [];
  for (const l of links.slice(0, 5)) {
    const host = linkHost(l.url);
    if (host) referenceLinks.push({ title: l.title?.trim().slice(0, 80) ?? null, host });
  }

  const kind = r.kind === "goods" || r.kind === "service" || r.kind === "both" ? r.kind : null;

  return buildNeed(
    r.title,
    r.description,
    prods.map((p) => ({ id: p.id, name: p.name, keywords: p.keywords })),
    category,
    categoryExplicit,
    r.brief?.answers ?? [],
    r.queries ?? [],
    {
      kind,
      purposeKey: r.purpose ?? "unknown",
      purposeLabel: r.purpose_label,
      quantity: r.quantity,
      estimatedValueRial: r.estimated_value ? Number(r.estimated_value) : null,
      dueDate: r.due_date,
      referenceLinks,
      attachmentCount: att?.n ?? 0,
    },
  );
}

export interface NeedMeta {
  kind: RequestKind | null;
  purposeKey: string;
  purposeLabel: string | null;
  quantity: string | null;
  estimatedValueRial: number | null;
  dueDate: string | null;
  referenceLinks: NeedReferenceLink[];
  attachmentCount: number;
}

export function buildNeed(
  title: string,
  description: string | null,
  products: NeedProduct[],
  category: NeedCategory | null,
  categoryExplicit: boolean,
  brief: BriefAnswer[] = [],
  searchQueries: string[] = [],
  meta: NeedMeta = {
    kind: null, purposeKey: "unknown", purposeLabel: null, quantity: null, estimatedValueRial: null,
    dueDate: null, referenceLinks: [], attachmentCount: 0,
  },
): NeedContext {
  const productGroups: string[][] = [];
  if (title.trim()) productGroups.push([title]);
  for (const p of products) productGroups.push([p.name, ...p.keywords]);
  for (const q of searchQueries.slice(0, 6)) if (q.trim()) productGroups.push([q]);

  return {
    title,
    description,
    brief,
    products,
    category,
    categoryExplicit,
    searchQueries,
    productGroups,
    groups: productGroups,
    ...meta,
  };
}

export { packNeedForAi, packNeedForAppendOne, needForAi } from "./need-pack";