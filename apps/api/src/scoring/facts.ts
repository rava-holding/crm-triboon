import { sql } from "drizzle-orm";
import { bestTextMatch, computeProductNameMatch, normalizeFa, type CallOutcome, type CandidateFacts } from "@triboon/shared";
import type { Db } from "../db/client";
import type { NeedContext } from "./need";

export interface BuildFactsOptions {
  /** فاز ۴: فقط اگر کلیدواژهٔ نیاز در متن سایت دیده شود در textMatch می‌آید */
  includeRelevantSiteInTextMatch?: boolean;
  /** snapshot نیاز همان اجرای کشف؛ بدون آن از DB خوانده می‌شود */
  need?: NeedContext;
}

const norm = (s: string) => normalizeFa(s).toLowerCase();

const matchGroups = (need: NeedContext) => need.productGroups ?? need.groups;

function needTerms(need: NeedContext): string[] {
  const terms = new Set<string>();
  for (const g of matchGroups(need)) for (const t of g) {
    const w = norm(t).trim();
    if (w.length >= 2) terms.add(w);
    for (const p of w.split(/\s+/).filter((x) => x.length >= 3)) terms.add(p);
  }
  return [...terms];
}

function keywordHitsIn(h: string, terms: string[]): boolean {
  const n = norm(h);
  return terms.some((t) => n.includes(t));
}

/** متن سایت فقط وقتی در textMatch می‌آید که حداقل یک کلیدواژهٔ نیاز در آن دیده شود (جلوگیری از امتیاز کاذب با متن عمومی). */
export function siteTextForTextMatch(siteText: string | null | undefined, need: NeedContext): string | null {
  if (!siteText || siteText.length < 40) return null;
  const terms = needTerms(need);
  if (!terms.length) return null;
  return keywordHitsIn(siteText, terms) ? siteText : null;
}

/**
 * محصول‌ها، دسته‌ها و گروه‌های (دستهٔ سطح‌اول) یک نیاز:
 * دقیق = محصولات نیاز؛ هم‌دسته = دستهٔ صریح نیاز + دستهٔ محصولات (و زیردسته‌های دسته‌ای که سطح‌اول است)؛ هم‌گروه = دستهٔ سطح‌اول مشترک.
 */
export const reqCte = (requestId: number) => sql`
    req_products as (
      select product_id from request_products where request_id = ${requestId}
      union select product_id from barter_requests where id = ${requestId} and product_id is not null),
    -- نیازی که محصول مشخص دارد فقط با دستهٔ همان محصول‌ها سنجیده می‌شود؛ دستهٔ خود نیاز اغلب سطح‌اول و درشت است
    -- («تجهیزات صنعتی») و همهٔ زیردسته‌ها، از طلا تا ابزار، را هم‌دسته نشان می‌داد.
    req_base as (
      select p.category_id id from products p join req_products rp on rp.product_id = p.id where p.category_id is not null
      union select category_id from barter_requests where id = ${requestId} and category_id is not null and not exists (select 1 from req_products)),
    req_cats as (select c.id from categories c where c.id in (select id from req_base) or c.parent_id in (select id from req_base)),
    req_groups as (select distinct coalesce(c.parent_id, c.id) id from categories c where c.id in (select id from req_base))`;

/** داده‌های داخلی تأمین‌کننده‌ها نسبت به یک نیاز: تطابق محصول، تماس‌ها، توافق‌ها، لیست فعال، آخرین تماس و شماره. */
export async function supplierFacts(db: Db, requestId: number, supplierIds: string[]): Promise<Map<string, CandidateFacts>> {
  const out = new Map<string, CandidateFacts>();
  if (!supplierIds.length) return out;
  const rows = await db.execute<{
    id: string; name: string; domain: string | null; calls: number; answered: number; call_history: { d: number | null; o: CallOutcome }[] | null; deal_ages: (number | null)[] | null; deals: number; partner: boolean; in_list: boolean;
    exact: boolean; cat: boolean; grp: boolean; context: string | null; products: string[]; last_days: number | null; has_phone: boolean;
  }>(sql`
    with ${reqCte(requestId)},
    active_items as (select i.domain from barter_list_items i join barter_lists bl on bl.id = i.list_id where bl.is_active)
    select s.id, s.name, s.domain,
      (select count(*)::int from call_logs cl where cl.supplier_id = s.id) calls,
      (select count(*)::int from call_logs cl where cl.supplier_id = s.id and cl.outcome not in ('no_answer','unreachable','unknown')) answered,
      (select jsonb_agg(jsonb_build_object('d', h.d, 'o', h.o)) from (
        select floor(extract(epoch from (now() - cl.called_at)) / 86400)::int d, cl.outcome o from call_logs cl
        where cl.supplier_id = s.id order by cl.called_at desc nulls last limit 50) h) call_history,
      (select jsonb_agg(floor(extract(epoch from (now() - dl.deal_date::timestamptz)) / 86400)::int) from deals dl where dl.supplier_id = s.id) deal_ages,
      (select count(*)::int from deals d where d.supplier_id = s.id) deals,
      (s.partner_info is not null or s.yektanet_advertiser_id is not null or s.yektanet_barter) partner,
      (s.domain is not null and exists (select 1 from active_items a where a.domain = s.domain)) in_list,
      exists (select 1 from supplier_products sp where sp.supplier_id = s.id and sp.product_id in (select product_id from req_products)) exact,
      exists (select 1 from supplier_products sp join products p on p.id = sp.product_id where sp.supplier_id = s.id and p.category_id in (select id from req_cats)) cat,
      exists (select 1 from supplier_products sp join products p on p.id = sp.product_id join categories pc on pc.id = p.category_id where sp.supplier_id = s.id and coalesce(pc.parent_id, pc.id) in (select id from req_groups)) grp,
      concat_ws(' ', (select string_agg(array_to_string(p.keywords, ' '), ' ') from supplier_products sp join products p on p.id = sp.product_id where sp.supplier_id = s.id),
        (select concat_ws(' ', cp.activity, cp.summary) from company_profiles cp where cp.domain = s.domain)) context,
      coalesce((select array_agg(p.name order by p.name) from supplier_products sp join products p on p.id = sp.product_id where sp.supplier_id = s.id), '{}') products,
      (select floor(extract(epoch from (now() - max(called_at))) / 86400)::int from call_logs cl where cl.supplier_id = s.id and cl.called_at is not null) last_days,
      exists (select 1 from contacts ct where ct.supplier_id = s.id and ct.phone is not null) has_phone
    from suppliers s where s.id in (${sql.join(supplierIds.map((i) => sql`${i}::uuid`), sql`, `)})`);
  for (const r of rows) {
    out.set(r.id, {
      name: r.name, domain: r.domain, evidence: r.products, contextText: r.context?.trim() || null,
      exactProduct: r.exact, sameCategory: r.cat, sameGroup: r.grp, calls: r.calls, answered: r.answered, callHistory: r.call_history ?? [], dealAges: r.deal_ages ?? [], deals: r.deals, partner: r.partner,
      inActiveList: r.in_list, daysSinceLastCall: r.last_days ?? null, hasPhone: r.has_phone,
    });
  }
  return out;
}

/** شباهت متنی نیاز (عنوان، محصولات و دستهٔ نیاز با کلیدواژه‌هایشان) با نام، شواهد، محصولات و توضیح فعالیت کاندید. */
export const withTextMatch = (f: CandidateFacts, need: NeedContext, includeRelevantSite = false): CandidateFacts => {
  const site = includeRelevantSite ? siteTextForTextMatch(f.siteText, need) : null;
  const groups = matchGroups(need);
  const evidence = f.evidence ?? [];
  return {
    ...f,
    textMatch: bestTextMatch(groups, f.name, f.domain, ...evidence, f.contextText, site),
    evidenceTextMatch: bestTextMatch(groups, ...evidence),
    productNameMatch: computeProductNameMatch(groups, evidence),
  };
};
