import { sql } from "drizzle-orm";
import { faNum, type ScoringConfig } from "@triboon/shared";
import type { AppDeps } from "../context";
import type { NeedContext } from "../scoring/need";
import { buildFacts, rankAll, type RawCandidate } from "../scoring/rank";
import { reqCte } from "../scoring/facts";

/** سقف ایمنی تأمین‌کننده‌های داخلی که وارد یک کشف می‌شوند؛ برابر سقف پرسش هوشمند (`AI_MAX_STORES`). */
export const INTERNAL_MAX = 120;
/** حداقل شباهت متنی برای «نزدیک به نیاز» وقتی تطابق محصول یا دسته ندارد؛ هم‌پوشانی یک کلمهٔ عمومی («کارت» در «کارت هدیه» و «کارت گرافیک») کافی نیست */
const NEAR_TEXT = 0.6;

/**
 * مرحلهٔ اول کشف (آفلاین، بدون هزینه): تأمین‌کننده‌های داخلی که به نیاز نزدیک‌اند، یعنی هم‌محصول، هم‌دسته یا با متن نزدیک.
 * هم سابقه‌دارها (توافق، فایل پارتنر، گزارش یکتانت) و هم بقیهٔ تأمین‌کننده‌های دارای دامنه. فقط «هم‌گروه» بودن تطابق نیست.
 * خروجی کاندید خام است و ذخیره یا پرسش هوشمند همین‌جا انجام نمی‌شود؛ کشف اصلی آن‌ها را مثل نتیجه‌های وب می‌گذراند:
 * خواندن سایت (کش ۳۰ روزه)، امتیاز هوشمند، رپورتاژ (کش ۳۰ روزه) و تحقیق شرکت (۳۰ روز).
 * منبع کاندید «history» (سابقهٔ تهاتر) یا «internal» است.
 */
export async function collectInternalCandidates(deps: AppDeps, opts: { requestId: number; cfg: ScoringConfig; log?: (m: string) => void; /** snapshot نیاز همان اجرای کشف */ need?: NeedContext }): Promise<{ raws: RawCandidate[]; barter: number; considered: number }> {
  const { db } = deps;
  const { requestId, cfg } = opts;
  const rows = await db.execute<{ id: string; name: string; domain: string; city: string | null }>(sql`
    with ${reqCte(requestId)}
    select s.id, s.name, s.domain, s.city from suppliers s
    where s.domain is not null and not s.do_not_contact
      and not exists (select 1 from leads l where l.supplier_id = s.id and l.request_id = ${requestId})
      and not exists (select 1 from discovery_candidates dc where dc.request_id = ${requestId} and dc.domain = s.domain)
    -- سقف ۶۰۰ پیش از امتیازدهی: اول بهترین سطح تطابق، بعد سابقهٔ تهاتر، بعد پرتماس‌تر
    order by
      (case
        when exists (select 1 from supplier_products sp where sp.supplier_id = s.id and sp.product_id in (select product_id from req_products)) then 0
        when exists (select 1 from supplier_products sp join products p on p.id = sp.product_id where sp.supplier_id = s.id and p.category_id in (select id from req_cats)) then 1
        else 2 end),
      (s.partner_info is not null or s.yektanet_advertiser_id is not null or s.yektanet_barter or exists (select 1 from deals d where d.supplier_id = s.id)) desc,
      (select count(*) from call_logs cl where cl.supplier_id = s.id) desc, s.id
    limit 600`);
  if (!rows.length) return { raws: [], barter: 0, considered: 0 };
  const raws: RawCandidate[] = rows.map((r) => ({ name: r.name, domain: r.domain, city: r.city, sources: ["internal"], rank: null, evidence: [], existingSupplierId: r.id }));
  const facts = await buildFacts(deps, requestId, raws, opts.need ? { need: opts.need } : {});
  const pre = rankAll(cfg, raws, facts, { keepExcluded: true });
  const near = pre.filter((t) => {
    const f = t.facts;
    return !t.excluded && (f.exactProduct || f.sameCategory || (f.textMatch ?? 0) >= NEAR_TEXT);
  }).slice(0, INTERNAL_MAX);
  let barter = 0;
  const out = near.map((t) => {
    // سابقهٔ تهاتر (با ما یا یکتانت) با منبع «history» نشان داده می‌شود
    if (t.facts.partner || (t.facts.deals ?? 0) > 0) { t.raw.sources = ["history"]; barter++; }
    return t.raw;
  });
  opts.log?.(`تأمین‌کننده‌های داخلی: ${faNum(rows.length)} مورد بررسی شد، ${faNum(out.length)} مورد به نیاز نزدیک بود${barter ? ` (${faNum(barter)} مورد سابقهٔ تهاتر دارند)` : ""}`);
  return { raws: out, barter, considered: rows.length };
}
