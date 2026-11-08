import { eq, inArray, sql } from "drizzle-orm";
import { squashKey } from "@triboon/shared";
import type { Db } from "../db/client";
import {
  barterRequests, callLogs, categories, contacts, leads, organizations, productAliases, products,
  supplierProducts, suppliers, users,
} from "../db/schema";
import { CATEGORY_NAMES } from "./products";
import type { CallImportPlan } from "./calls";

/** نام کارشناس در اکسل → نام کاربری. فقط کسانی که اینجا هستند کاربر (غیرفعال) می‌گیرند. */
export const OWNER_USERNAMES: Record<string, string> = { "هادی": "hadi" };
/** هش نامعتبر: تا مدیر از تنظیمات رمز تعیین نکند ورود ممکن نیست. */
const UNUSABLE_PASSWORD = "!";

const chunk = <T,>(xs: T[], n = 500): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
};

export interface ApplyReport {
  categories: number;
  products: number;
  aliases: number;
  usersCreated: string[];
  suppliers: { created: number; existing: number };
  contacts: number;
  requests: { created: number; existing: number };
  leads: { created: number; existing: number };
  calls: { inserted: number; skippedExisting: number };
}

export async function applyCallImport(db: Db, plan: CallImportPlan): Promise<ApplyReport> {
  return db.transaction(async (tx) => {
    const report: ApplyReport = {
      categories: 0, products: 0, aliases: 0, usersCreated: [],
      suppliers: { created: 0, existing: 0 }, contacts: 0,
      requests: { created: 0, existing: 0 }, leads: { created: 0, existing: 0 },
      calls: { inserted: 0, skippedExisting: 0 },
    };

    /* دسته‌ها و محصولات */
    await tx.insert(categories).values(CATEGORY_NAMES.map((name, i) => ({ name, sortOrder: i }))).onConflictDoNothing();
    const catId = new Map((await tx.select().from(categories)).map((c) => [c.name, c.id]));
    report.categories = catId.size;

    const reqList = [...plan.requests.values()];
    const productNames = new Map(reqList.map((r) => [r.product, r.category]));
    for (const s of plan.suppliers.values()) for (const p of s.products) if (!productNames.has(p)) productNames.set(p, "سایر");
    for (const batch of chunk([...productNames])) {
      await tx.insert(products).values(batch.map(([name, cat]) => ({ name, categoryId: catId.get(cat)! }))).onConflictDoNothing();
    }
    const productId = new Map((await tx.select().from(products)).map((p) => [p.name, p.id]));
    report.products = productId.size;

    const aliasRows = [...plan.aliases].map(([key, a]) => ({ key, alias: a.alias, productId: productId.get(a.product)! }));
    for (const batch of chunk(aliasRows)) await tx.insert(productAliases).values(batch).onConflictDoNothing();
    report.aliases = aliasRows.length;

    /* کارشناس‌ها */
    const ownerUser = new Map<string, string>();
    const [triboon] = await tx.select({ id: organizations.id }).from(organizations).where(eq(organizations.code, "triboon"));
    for (const owner of plan.owners) {
      const username = OWNER_USERNAMES[owner];
      if (!username) continue;
      let [u] = await tx.select({ id: users.id }).from(users).where(eq(users.username, username));
      if (!u) {
        [u] = await tx.insert(users).values({
          username, name: owner, role: "specialist", organizationId: triboon?.id ?? null,
          passwordHash: UNUSABLE_PASSWORD, isActive: false,
        }).returning({ id: users.id });
        report.usersCreated.push(username);
      }
      ownerUser.set(owner, u.id);
    }

    /* تأمین‌کننده‌ها */
    const existingSup = await tx.select({ id: suppliers.id, domain: suppliers.domain, nameKey: suppliers.nameKey }).from(suppliers);
    const supId = new Map<string, string>();
    for (const s of existingSup) supId.set(s.domain ?? `name:${s.nameKey}`, s.id);
    const newSups = [...plan.suppliers.values()].filter((s) => !supId.has(s.key));
    report.suppliers = { created: newSups.length, existing: plan.suppliers.size - newSups.length };
    for (const batch of chunk(newSups)) {
      const rows = await tx.insert(suppliers)
        .values(batch.map((s) => ({ name: s.name, nameKey: s.nameKey, domain: s.domain, source: "import" as const })))
        .returning({ id: suppliers.id, domain: suppliers.domain, nameKey: suppliers.nameKey });
      for (const r of rows) supId.set(r.domain ?? `name:${r.nameKey}`, r.id);
    }

    const links = [...plan.suppliers.values()].flatMap((s) => [...s.products].map((p) => ({ supplierId: supId.get(s.key)!, productId: productId.get(p)!, source: "import" })));
    for (const batch of chunk(links)) await tx.insert(supplierProducts).values(batch).onConflictDoNothing();

    /* مخاطب‌ها (کلید یکتا: تأمین‌کننده + نام + شماره) */
    const allSupIds = [...supId.values()];
    const existingContacts = allSupIds.length
      ? await tx.select().from(contacts).where(inArray(contacts.supplierId, allSupIds))
      : [];
    const contactId = new Map<string, string>(); // `${supplierId}#${planKey}`
    const contactSig = (supplierId: string, name: string | null, phone: string | null, raw: string | null) =>
      `${supplierId}#${squashKey(name ?? "")}|${phone ?? squashKey(raw ?? "")}`;
    const bySig = new Map(existingContacts.map((c) => [contactSig(c.supplierId, c.name, c.phone, c.phoneRaw), c.id]));
    const newContacts: { supplierId: string; planKey: string; name: string | null; phone: string | null; phoneRaw: string | null; channel: "tel" | "whatsapp" | "meet" }[] = [];
    for (const s of plan.suppliers.values()) {
      for (const c of s.contacts.values()) {
        const sid = supId.get(s.key)!;
        const hit = bySig.get(contactSig(sid, c.name, c.phone, c.phoneRaw));
        if (hit) contactId.set(`${sid}#${c.key}`, hit);
        else newContacts.push({ supplierId: sid, planKey: c.key, name: c.name, phone: c.phone, phoneRaw: c.phoneRaw, channel: c.channel });
      }
    }
    for (const batch of chunk(newContacts)) {
      const rows = await tx.insert(contacts)
        .values(batch.map(({ planKey: _k, ...c }) => c))
        .returning({ id: contacts.id });
      rows.forEach((r, i) => contactId.set(`${batch[i].supplierId}#${batch[i].planKey}`, r.id));
    }
    report.contacts = newContacts.length;

    /* نیازها */
    const orgId = new Map((await tx.select().from(organizations)).map((o) => [o.code, o.id]));
    const existingReq = await tx.select().from(barterRequests);
    const reqKeyOf = (org: number | null, purpose: string, pid: number | null) => `${org ?? "-"}|${purpose}|${pid ?? "-"}`;
    const reqId = new Map(existingReq.map((r) => [reqKeyOf(r.organizationId, r.purpose, r.productId), r.id]));
    const maxCode = existingReq.reduce((m, r) => Math.max(m, Number(r.code.replace(/\D/g, "")) || 0), 1000);
    const ordered = reqList
      .map((r) => ({ r, org: r.org ? orgId.get(r.org)! : null, pid: productId.get(r.product)! }))
      .filter((x) => !reqId.has(reqKeyOf(x.org, x.r.purpose, x.pid)))
      .sort((a, b) => (a.r.firstAt?.getTime() ?? 0) - (b.r.firstAt?.getTime() ?? 0));
    report.requests = { created: ordered.length, existing: reqList.length - ordered.length };
    const numbered = ordered.map((x, i) => ({ ...x, code: `BTR-${maxCode + 1 + i}` }));
    for (const batch of chunk(numbered)) {
      const rows = await tx.insert(barterRequests).values(batch.map((x) => ({
        code: x.code, organizationId: x.org, purpose: x.r.purpose, title: x.r.product, productId: x.pid,
        categoryId: catId.get(x.r.category)!, source: "import" as const, createdAt: x.r.firstAt ?? undefined,
      }))).returning({ id: barterRequests.id });
      rows.forEach((r, i) => reqId.set(reqKeyOf(batch[i].org, batch[i].r.purpose, batch[i].pid), r.id));
    }
    const planReqId = new Map<string, number>();
    for (const r of reqList) planReqId.set(r.key, reqId.get(reqKeyOf(r.org ? orgId.get(r.org)! : null, r.purpose, productId.get(r.product)!))!);

    /* سرنخ‌ها */
    const leadList = [...plan.leads.values()];
    const leadId = new Map<string, string>();
    for (const batch of chunk(leadList)) {
      const rows = await tx.insert(leads).values(batch.map((l) => ({
        requestId: planReqId.get(l.requestKey)!, supplierId: supId.get(l.supplierKey)!,
        ownerId: ownerUser.get(l.calls[l.calls.length - 1].owner ?? "") ?? null,
        stage: l.stage, nextFollowUpAt: l.nextFollowUpAt, loseReason: l.loseReason, loseNote: l.loseNote,
        createdAt: l.calls[0].at ?? undefined,
      }))).onConflictDoNothing().returning({ id: leads.id, requestId: leads.requestId, supplierId: leads.supplierId });
      report.leads.created += rows.length;
      for (const r of rows) leadId.set(`${r.requestId}#${r.supplierId}`, r.id);
    }
    report.leads.existing = leadList.length - report.leads.created;
    // سرنخ‌های از قبل موجود
    const missing = leadList.filter((l) => !leadId.has(`${planReqId.get(l.requestKey)}#${supId.get(l.supplierKey)}`));
    if (missing.length) {
      const rows = await tx.select({ id: leads.id, requestId: leads.requestId, supplierId: leads.supplierId }).from(leads)
        .where(inArray(leads.supplierId, [...new Set(missing.map((l) => supId.get(l.supplierKey)!))]));
      for (const r of rows) leadId.set(`${r.requestId}#${r.supplierId}`, r.id);
    }

    /* تماس‌ها */
    const callRows = leadList.flatMap((l) => {
      const sid = supId.get(l.supplierKey)!;
      const lid = leadId.get(`${planReqId.get(l.requestKey)}#${sid}`)!;
      return l.calls.map((c) => ({
        leadId: lid, supplierId: sid,
        contactId: c.contactKey ? contactId.get(`${sid}#${c.contactKey}`) ?? null : null,
        userId: ownerUser.get(c.owner ?? "") ?? null,
        calledAt: c.at, dateUnknown: !c.at, outcome: c.outcome, note: c.note,
        source: "import" as const, importRow: c.row,
      }));
    });
    for (const batch of chunk(callRows)) {
      const rows = await tx.insert(callLogs).values(batch).onConflictDoNothing().returning({ id: callLogs.id });
      report.calls.inserted += rows.length;
    }
    report.calls.skippedExisting = callRows.length - report.calls.inserted;
    return report;
  });
}

export async function importCounts(db: Db) {
  const [r] = await db.execute<{ suppliers: number; contacts: number; requests: number; leads: number; calls: number }>(sql`
    select (select count(*) from suppliers)::int suppliers, (select count(*) from contacts)::int contacts,
           (select count(*) from barter_requests)::int requests, (select count(*) from leads)::int leads,
           (select count(*) from call_logs)::int calls`);
  return r;
}

