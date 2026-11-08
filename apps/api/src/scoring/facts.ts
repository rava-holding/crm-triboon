import { sql } from "drizzle-orm";
import { textMatchScore, type CandidateFacts } from "@triboon/shared";
import type { Db } from "../db/client";

/** داده‌های داخلی تأمین‌کننده‌ها نسبت به یک نیاز: تطابق محصول، تماس‌ها، توافق‌ها، لیست فعال، آخرین تماس و شماره. */
export async function supplierFacts(db: Db, requestId: number, supplierIds: string[]): Promise<Map<string, CandidateFacts>> {
  const out = new Map<string, CandidateFacts>();
  if (!supplierIds.length) return out;
  const rows = await db.execute<{
    id: string; name: string; domain: string | null; calls: number; answered: number; deals: number; partner: boolean; in_list: boolean;
    exact: boolean; cat: boolean; grp: boolean; products: string[]; last_days: number | null; has_phone: boolean;
  }>(sql`
    with req as (select r.product_id, coalesce(r.category_id, p.category_id) category_id, (select coalesce(c.parent_id, c.id) from categories c where c.id = coalesce(r.category_id, p.category_id)) group_id from barter_requests r left join products p on p.id = r.product_id where r.id = ${requestId}),
    active_items as (select i.domain from barter_list_items i join barter_lists bl on bl.id = i.list_id where bl.is_active)
    select s.id, s.name, s.domain,
      (select count(*)::int from call_logs cl where cl.supplier_id = s.id) calls,
      (select count(*)::int from call_logs cl where cl.supplier_id = s.id and cl.outcome not in ('no_answer','unreachable','unknown')) answered,
      (select count(*)::int from deals d where d.supplier_id = s.id) deals,
      (s.partner_info is not null) partner,
      (s.domain is not null and exists (select 1 from active_items a where a.domain = s.domain)) in_list,
      exists (select 1 from supplier_products sp, req where sp.supplier_id = s.id and sp.product_id = req.product_id) exact,
      exists (select 1 from supplier_products sp join products p on p.id = sp.product_id, req where sp.supplier_id = s.id and p.category_id = req.category_id) cat,
      exists (select 1 from supplier_products sp join products p on p.id = sp.product_id join categories pc on pc.id = p.category_id, req where sp.supplier_id = s.id and coalesce(pc.parent_id, pc.id) = req.group_id) grp,
      coalesce((select array_agg(p.name order by p.name) from supplier_products sp join products p on p.id = sp.product_id where sp.supplier_id = s.id), '{}') products,
      (select floor(extract(epoch from (now() - max(called_at))) / 86400)::int from call_logs cl where cl.supplier_id = s.id and cl.called_at is not null) last_days,
      exists (select 1 from contacts ct where ct.supplier_id = s.id and ct.phone is not null) has_phone
    from suppliers s where s.id in (${sql.join(supplierIds.map((i) => sql`${i}::uuid`), sql`, `)})`);
  for (const r of rows) {
    out.set(r.id, {
      name: r.name, domain: r.domain, evidence: r.products,
      exactProduct: r.exact, sameCategory: r.cat, sameGroup: r.grp, calls: r.calls, answered: r.answered, deals: r.deals, partner: r.partner,
      inActiveList: r.in_list, daysSinceLastCall: r.last_days ?? null, hasPhone: r.has_phone,
    });
  }
  return out;
}

/** اگر نیاز محصول ندارد، تطابق از روی شباهت متن عنوان نیاز و محصولات تأمین‌کننده سنجیده می‌شود. */
export const withTextMatch = (f: CandidateFacts, need: string): CandidateFacts => ({ ...f, textMatch: textMatchScore(need, f.name, f.domain, ...(f.evidence ?? [])) });
