import { Hono } from "hono";
import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { formatPhone, normalizeDomain, normalizePhone, squashKey } from "@triboon/shared";
import { barterRequests, callLogs, categories, contacts, leads, organizations, products, suppliers, users } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { toIso } from "../lib/time";
import { requireAuth, requirePerm } from "../auth/middleware";

const PAGE_SIZE = 40;
const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const intParam = (v: string | undefined) => (v && /^\d+$/.test(v) ? Number(v) : undefined);

const PatchBody = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  city: z.string().trim().max(80).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  doNotContact: z.boolean().optional(),
});

const CreateBody = z.object({
  name: z.string().trim().min(2, "نام را وارد کنید").max(200),
  domain: z.string().trim().max(200).optional(),
  city: z.string().trim().max(80).optional(),
  contactName: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(40).optional(),
});

/** همهٔ مسیرهای این فایل شمارهٔ تماس را برمی‌گردانند؛ فقط نقش‌های دارای pipeline.work. */
export function supplierRoutes(deps: AppDeps) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .use(requireAuth(deps), requirePerm("pipeline.work"))

    .get("/filters", async (c) => {
      const [cats, orgs, prods] = await Promise.all([
        db.select({ id: categories.id, name: categories.name }).from(categories).orderBy(asc(categories.sortOrder)),
        db.select({ id: organizations.id, name: organizations.name }).from(organizations).orderBy(asc(organizations.id)),
        db.select({ id: products.id, name: products.name, categoryId: products.categoryId }).from(products).orderBy(asc(products.name)),
      ]);
      return c.json({ categories: cats, organizations: orgs, products: prods });
    })

    .get("/", async (c) => {
      const q = c.req.query("q")?.trim();
      const categoryId = intParam(c.req.query("categoryId"));
      const productId = intParam(c.req.query("productId"));
      const orgId = intParam(c.req.query("orgId"));
      const page = Math.max(1, intParam(c.req.query("page")) ?? 1);

      const where: SQL[] = [];
      if (q) {
        const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
        where.push(sql`(s.name ilike ${like} or s.domain ilike ${like} or exists (
          select 1 from contacts ct where ct.supplier_id = s.id and (ct.name ilike ${like} or ct.phone like ${like})))`);
      }
      if (productId) where.push(sql`exists (select 1 from supplier_products sp where sp.supplier_id = s.id and sp.product_id = ${productId})`);
      else if (categoryId) where.push(sql`exists (select 1 from supplier_products sp join products p on p.id = sp.product_id where sp.supplier_id = s.id and p.category_id = ${categoryId})`);
      if (orgId) where.push(sql`exists (select 1 from leads l join barter_requests r on r.id = l.request_id where l.supplier_id = s.id and r.organization_id = ${orgId})`);
      if (c.req.query("partner") === "1") where.push(sql`s.partner_info is not null`);
      if (c.req.query("dnc") === "1") where.push(sql`s.do_not_contact`);
      // فیلتر وضعیت تماس: هرگز تماس نگرفته‌ایم / بیش از ۳۰ روز از آخرین تماس گذشته / با شمارهٔ معتبر
      const contact = c.req.query("contact");
      if (contact === "never") where.push(sql`not exists (select 1 from call_logs cl where cl.supplier_id = s.id)`);
      else if (contact === "stale") where.push(sql`exists (select 1 from call_logs cl where cl.supplier_id = s.id) and not exists (select 1 from call_logs cl where cl.supplier_id = s.id and cl.called_at > now() - interval '30 days')`);
      if (c.req.query("hasPhone") === "1") where.push(sql`exists (select 1 from contacts ct where ct.supplier_id = s.id and ct.phone is not null)`);
      const sortKey = c.req.query("sort");
      const order = sortKey === "name" ? sql`s.name` : sortKey === "calls" ? sql`k.calls desc, s.name` : sortKey === "answer" ? sql`(k.answered::float / nullif(k.calls, 0)) desc nulls last, k.calls desc` : sortKey === "new" ? sql`s.created_at desc` : sql`k.last_at desc nulls last, s.name`;
      const cond = where.length ? sql`where ${sql.join(where, sql` and `)}` : sql``;

      const [{ total }] = await db.execute<{ total: number }>(sql`select count(*)::int total from suppliers s ${cond}`);
      const rows = await db.execute<{
        id: string; name: string; domain: string | null; do_not_contact: boolean; is_partner: boolean;
        calls: number; answered: number; last_at: string | null; products: string[]; phone: string | null; contacts: number; deals: number;
      }>(sql`
        select s.id, s.name, s.domain, s.do_not_contact, (s.partner_info is not null) is_partner,
               coalesce(k.calls, 0) calls, coalesce(k.answered, 0) answered, k.last_at,
               array(select p.name from supplier_products sp join products p on p.id = sp.product_id
                     where sp.supplier_id = s.id order by p.name limit 3) products,
               (select ct.phone from contacts ct where ct.supplier_id = s.id and ct.phone is not null limit 1) phone,
               (select count(*)::int from contacts ct where ct.supplier_id = s.id) contacts,
               (select count(*)::int from deals d where d.supplier_id = s.id) deals
        from suppliers s
        left join lateral (
          select count(*)::int calls, max(called_at) last_at,
                 count(*) filter (where outcome not in ('no_answer','unreachable','unknown'))::int answered
          from call_logs where supplier_id = s.id) k on true
        ${cond}
        order by ${order}
        limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`);

      return c.json({
        total, page, pageSize: PAGE_SIZE,
        items: rows.map((r) => ({
          id: r.id, name: r.name, domain: r.domain, doNotContact: r.do_not_contact, isPartner: r.is_partner,
          calls: r.calls, answered: r.answered, lastCallAt: toIso(r.last_at),
          products: r.products, phone: r.phone ? formatPhone(r.phone) : null, phoneRaw: r.phone, contacts: r.contacts, deals: r.deals,
        })),
      });
    })

    .get("/:id", async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "تأمین‌کننده پیدا نشد");
      const [s] = await db.select().from(suppliers).where(eq(suppliers.id, id));
      if (!s) fail(404, "تأمین‌کننده پیدا نشد");

      const [cts, lds, history, prods] = await Promise.all([
        db.select().from(contacts).where(eq(contacts.supplierId, id)),
        db.select({
          id: leads.id, stage: leads.stage, nextFollowUpAt: leads.nextFollowUpAt, loseReason: leads.loseReason,
          requestId: barterRequests.id, requestCode: barterRequests.code, requestTitle: barterRequests.title,
          organization: organizations.name,
        }).from(leads)
          .innerJoin(barterRequests, eq(barterRequests.id, leads.requestId))
          .leftJoin(organizations, eq(organizations.id, barterRequests.organizationId))
          .where(eq(leads.supplierId, id)),
        db.select({
          id: callLogs.id, leadId: callLogs.leadId, calledAt: callLogs.calledAt, dateUnknown: callLogs.dateUnknown,
          outcome: callLogs.outcome, note: callLogs.note, by: users.name, contactName: contacts.name,
        }).from(callLogs)
          .leftJoin(users, eq(users.id, callLogs.userId))
          .leftJoin(contacts, eq(contacts.id, callLogs.contactId))
          .where(eq(callLogs.supplierId, id))
          .orderBy(desc(callLogs.calledAt), desc(callLogs.id)).limit(200),
        db.execute<{ name: string }>(sql`select p.name from supplier_products sp join products p on p.id = sp.product_id where sp.supplier_id = ${id} order by p.name`),
      ]);

      return c.json({
        id: s.id, name: s.name, domain: s.domain, city: s.city, notes: s.notes, source: s.source,
        doNotContact: s.doNotContact, yektanetAdvertiserId: s.yektanetAdvertiserId, partnerInfo: s.partnerInfo,
        products: prods.map((p) => p.name),
        contacts: cts.map((ct) => ({
          id: ct.id, name: ct.name, role: ct.role, channel: ct.channel,
          phone: ct.phone, phoneDisplay: ct.phone ? formatPhone(ct.phone) : null, phoneRaw: ct.phoneRaw,
        })),
        leads: lds.map((l) => ({ ...l, nextFollowUpAt: l.nextFollowUpAt?.toISOString() ?? null })),
        calls: history.map((h) => ({ ...h, calledAt: h.calledAt?.toISOString() ?? null })),
      });
    })

    /** افزودن دستی تأمین‌کننده؛ دامنهٔ تکراری ساخته نمی‌شود و شناسهٔ موجود برگردانده می‌شود. */
    .post("/", async (c) => {
      const body = await parseBody(c, CreateBody);
      const domain = body.domain ? normalizeDomain(body.domain) : null;
      if (body.domain && !domain) fail(400, "دامنه نامعتبر است", { domain: "نامعتبر" });
      if (domain) {
        const [dup] = await db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(eq(suppliers.domain, domain));
        if (dup) fail(409, `این دامنه قبلاً با نام «${dup.name}» ثبت شده است`, { domain: dup.id });
      }
      const phone = body.phone ? normalizePhone(body.phone) : null;
      if (phone && !phone.phone && !phone.raw) fail(400, "شماره نامعتبر است", { phone: "نامعتبر" });
      const id = await db.transaction(async (tx) => {
        const [s] = await tx.insert(suppliers).values({ name: body.name, nameKey: squashKey(body.name), domain, city: body.city ?? null, source: "manual" }).returning({ id: suppliers.id });
        if (phone || body.contactName) {
          await tx.insert(contacts).values({ supplierId: s.id, name: body.contactName ?? null, phone: phone?.phone ?? null, phoneRaw: phone?.raw ?? null, channel: phone?.channel ?? "tel" });
        }
        await audit(tx, { actorId: c.var.user.id, action: "create", entity: "supplier", entityId: s.id, after: body });
        return s.id;
      });
      return c.json({ id }, 201);
    })

    /** مخاطب تازه برای یک تأمین‌کننده (مثلاً وقتی در تماس با شخص جدیدی صحبت شده)؛ شمارهٔ تکراری همان مخاطب قبلی را برمی‌گرداند. */
    .post("/:id/contacts", async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "تأمین‌کننده پیدا نشد");
      const body = await parseBody(c, z.object({ name: z.string().trim().max(80).nullable().optional(), phone: z.string().trim().max(40).nullable().optional(), role: z.string().trim().max(60).nullable().optional() }));
      if (!body.name && !body.phone) fail(400, "نام یا شمارهٔ مخاطب را بنویسید", { name: "نام یا شماره الزامی است" });
      const [s] = await db.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.id, id));
      if (!s) fail(404, "تأمین‌کننده پیدا نشد");
      const phone = body.phone ? normalizePhone(body.phone) : null;
      if (body.phone && phone && !phone.phone && !phone.raw) fail(400, "شماره نامعتبر است", { phone: "نامعتبر" });
      if (phone?.phone) {
        const [dup] = await db.select().from(contacts).where(and(eq(contacts.supplierId, id), eq(contacts.phone, phone.phone)));
        if (dup) return c.json({ id: dup.id, name: dup.name, phone: dup.phone, phoneDisplay: formatPhone(dup.phone!), existing: true });
      }
      const [row] = await db.insert(contacts).values({ supplierId: id, name: body.name || null, role: body.role || null, phone: phone?.phone ?? null, phoneRaw: phone?.raw ?? null, channel: phone?.channel ?? "tel" }).returning();
      await audit(db, { actorId: c.var.user.id, action: "create", entity: "contact", entityId: row.id, after: { supplierId: id, name: row.name, phone: row.phone } });
      return c.json({ id: row.id, name: row.name, phone: row.phone, phoneDisplay: row.phone ? formatPhone(row.phone) : null, existing: false }, 201);
    })

    .patch("/:id", async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "تأمین‌کننده پیدا نشد");
      const body = await parseBody(c, PatchBody);
      const [before] = await db.select().from(suppliers).where(eq(suppliers.id, id));
      if (!before) fail(404, "تأمین‌کننده پیدا نشد");
      const [after] = await db.update(suppliers).set(body).where(eq(suppliers.id, id)).returning();
      await audit(db, {
        actorId: c.var.user.id, action: "update", entity: "supplier", entityId: id,
        before: { name: before.name, city: before.city, notes: before.notes, doNotContact: before.doNotContact },
        after: { name: after.name, city: after.city, notes: after.notes, doNotContact: after.doNotContact },
      });
      return c.json({ ok: true });
    });
}
