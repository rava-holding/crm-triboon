import { sql } from "drizzle-orm";
import { squashKey } from "@triboon/shared";
import type { Db } from "../db/client";
import { audit } from "../lib/audit";

export class MergeError extends Error {
  constructor(public status: 400 | 404 | 409, message: string) { super(message); }
}

type Row = { id: string; name: string; domain: string | null; city: string | null; notes: string | null; do_not_contact: boolean; yektanet_advertiser_id: string | null; yektanet_barter: boolean; crm_external_id: string | null; has_partner: boolean };

/** نام فقط یک دامنه است (مثل asletabriz.com)؛ نام برند فارسی ارزشمندتر است. */
const looksLikeDomain = (name: string, domain: string | null) => (domain && name.trim().toLowerCase() === domain) || /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(name.trim());

/**
 * ادغام دو رکورد یک تأمین‌کننده: همه‌چیز مبدأ (مخاطب، سرنخ، تماس، توافق، حساب، محصول، سابقهٔ پارتنر و پرچم‌ها) به مقصد می‌رود و مبدأ حذف می‌شود.
 * اگر هر دو برای یک نیاز سرنخ دارند ادغام انجام نمی‌شود (۴۰۹)؛ باید دستی یکی از آن دو سرنخ بسته شود.
 * همه‌چیز در یک تراکنش است.
 */
export async function mergeSuppliers(db: Db, sourceId: string, targetId: string, actorId: string) {
  if (sourceId === targetId) throw new MergeError(400, "تأمین‌کننده را نمی‌توان در خودش ادغام کرد");
  return db.transaction(async (tx) => {
    const rows = await tx.execute<Row>(sql`select id, name, domain, city, notes, do_not_contact, yektanet_advertiser_id, yektanet_barter, crm_external_id, (partner_info is not null) has_partner
      from suppliers where id in (${sourceId}::uuid, ${targetId}::uuid) for update`);
    const src = rows.find((r) => r.id === sourceId), dst = rows.find((r) => r.id === targetId);
    if (!src || !dst) throw new MergeError(404, "تأمین‌کننده پیدا نشد");

    const clash = await tx.execute<{ code: string }>(sql`select r.code from leads a join leads b on b.request_id = a.request_id and b.supplier_id = ${targetId}::uuid
      join barter_requests r on r.id = a.request_id where a.supplier_id = ${sourceId}::uuid`);
    if (clash.length) throw new MergeError(409, `هر دو برای این نیازها سرنخ دارند: ${clash.map((c) => c.code).join("، ")}؛ اول یکی از دو سرنخ را ببندید یا حذف کنید`);

    // مخاطب: شمارهٔ تکراری ← تماس‌های مخاطب مبدأ به مخاطب مقصد می‌روند
    await tx.execute(sql`update call_logs cl set contact_id = d.id from contacts s join contacts d on d.supplier_id = ${targetId}::uuid and d.phone is not null and d.phone = s.phone
      where s.supplier_id = ${sourceId}::uuid and cl.contact_id = s.id`);
    await tx.execute(sql`delete from contacts s using contacts d where s.supplier_id = ${sourceId}::uuid and d.supplier_id = ${targetId}::uuid and s.phone is not null and d.phone = s.phone`);
    await tx.execute(sql`update contacts set supplier_id = ${targetId}::uuid where supplier_id = ${sourceId}::uuid`);

    // محصول و پیشنهاد محصول (کلید ترکیبی)
    await tx.execute(sql`insert into supplier_products (supplier_id, product_id, source) select ${targetId}::uuid, product_id, source from supplier_products where supplier_id = ${sourceId}::uuid on conflict do nothing`);
    await tx.execute(sql`delete from supplier_products where supplier_id = ${sourceId}::uuid`);
    await tx.execute(sql`insert into supplier_product_suggestions (supplier_id, product_id, source, confidence, reason, status, created_at)
      select ${targetId}::uuid, product_id, source, confidence, reason, status, created_at from supplier_product_suggestions where supplier_id = ${sourceId}::uuid
        and product_id not in (select product_id from supplier_products where supplier_id = ${targetId}::uuid) on conflict do nothing`);
    await tx.execute(sql`delete from supplier_product_suggestions where supplier_id = ${sourceId}::uuid`);

    // هر جدول دیگری که به تأمین‌کننده اشاره می‌کند (سرنخ، تماس، توافق، اعتبار، حساب، کاندید کشف…) از روی خود پایگاه داده پیدا می‌شود
    const fks = await tx.execute<{ tbl: string; col: string }>(sql`select c.conrelid::regclass::text tbl, a.attname col from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey) where c.contype = 'f' and c.confrelid = 'suppliers'::regclass`);
    let moved = 0;
    for (const fk of fks) {
      if (["contacts", "supplier_products", "supplier_product_suggestions"].includes(fk.tbl.replace(/"/g, ""))) continue;
      const res = await tx.execute(sql`update ${sql.raw(fk.tbl)} set ${sql.identifier(fk.col)} = ${targetId}::uuid where ${sql.identifier(fk.col)} = ${sourceId}::uuid`);
      moved += (res as unknown as { count?: number }).count ?? 0;
    }

    // فیلدهای خود تأمین‌کننده: مقصد چیزی را که دارد نگه می‌دارد و خالی‌هایش را از مبدأ می‌گیرد
    const notes = [dst.notes, src.notes].filter(Boolean).filter((n, i, a) => a.indexOf(n) === i).join("\n");
    const name = looksLikeDomain(dst.name, dst.domain) && !looksLikeDomain(src.name, src.domain) ? src.name : dst.name;
    const srcDomain = src.domain;
    const [{ pi }] = await tx.execute<{ pi: unknown }>(sql`select partner_info pi from suppliers where id = ${sourceId}::uuid`);
    await tx.execute(sql`delete from suppliers where id = ${sourceId}::uuid`); // دامنهٔ مبدأ آزاد می‌شود
    await tx.execute(sql`update suppliers t set
        partner_info = coalesce(t.partner_info, ${pi == null ? null : JSON.stringify(pi)}::jsonb),
        name = ${name}, name_key = ${squashKey(name)},
        domain = coalesce(t.domain, ${srcDomain}),
        city = coalesce(t.city, ${src.city}),
        notes = ${notes || null},
        do_not_contact = t.do_not_contact or ${src.do_not_contact},
        yektanet_barter = t.yektanet_barter or ${src.yektanet_barter},
        yektanet_advertiser_id = coalesce(t.yektanet_advertiser_id, ${src.yektanet_advertiser_id}),
        crm_external_id = coalesce(t.crm_external_id, ${src.crm_external_id})
      where t.id = ${targetId}::uuid`);
    await audit(tx, { actorId, action: "merge", entity: "supplier", entityId: targetId, before: { mergedFrom: sourceId, sourceName: src.name, sourceDomain: srcDomain }, after: { name, moved } });
    return { id: targetId, name, moved };
  });
}

const REF_LABELS: Record<string, string> = {
  leads: "سرنخ", call_logs: "تماس", lead_notes: "یادداشت", deals: "توافق", credit_ledger: "ردیف اعتبار", account_facilities: "تعهد حساب",
  account_entries: "ردیف حساب", account_comments: "پیام حساب", account_share_links: "لینک اشتراک حساب",
};

/**
 * حذف تأمین‌کننده فقط وقتی مجاز است که هیچ سابقه‌ای (سرنخ، تماس، توافق، حساب…) نداشته باشد؛
 * مخاطب‌ها، برچسب محصول و پیشنهادها همراهش حذف می‌شوند و پروفایل شرکت (بر اساس دامنه) می‌ماند.
 */
export async function deleteSupplier(db: Db, id: string, actorId: string) {
  return db.transaction(async (tx) => {
    const [s] = await tx.execute<{ id: string; name: string; domain: string | null }>(sql`select id, name, domain from suppliers where id = ${id}::uuid for update`);
    if (!s) throw new MergeError(404, "تأمین‌کننده پیدا نشد");
    const fks = await tx.execute<{ tbl: string; col: string }>(sql`select c.conrelid::regclass::text tbl, a.attname col from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey) where c.contype = 'f' and c.confrelid = 'suppliers'::regclass`);
    const used: string[] = [];
    for (const fk of fks) {
      const tbl = fk.tbl.replace(/"/g, "");
      if (["contacts", "supplier_products", "supplier_product_suggestions", "discovery_candidates"].includes(tbl)) continue;
      const [{ n }] = await tx.execute<{ n: number }>(sql`select count(*)::int n from ${sql.raw(fk.tbl)} where ${sql.identifier(fk.col)} = ${id}::uuid`);
      if (n > 0) used.push(`${n} ${REF_LABELS[tbl] ?? tbl}`);
    }
    if (used.length) throw new MergeError(409, `«${s.name}» سابقه دارد (${used.join("، ")}) و حذف نمی‌شود؛ اگر تکراری است در رکورد دیگر ادغامش کنید`);
    await tx.execute(sql`delete from suppliers where id = ${id}::uuid`);
    await audit(tx, { actorId, action: "delete", entity: "supplier", entityId: id, before: { name: s.name, domain: s.domain } });
    return { id, name: s.name };
  });
}
