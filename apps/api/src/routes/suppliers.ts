import { visibleLead } from "../auth/request-scope";
import { Hono } from "hono";
import { and, asc, desc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import {
  formatContactPickerLabel, formatPhone, normalizeDomain, normalizePhone, normalizePhoneExtension, squashKey,
  type BarterOrg, type ProductLinkSource, type ProductSuggestionDto,
} from "@triboon/shared";
import { contactDupKey, contactToDto } from "../lib/contact-dto";
import { decideSuggestion, suggestSupplierProducts } from "../catalog/tagging";
import { barterRequests, callLogs, categories, contacts, leads, organizations, productAliases, products, supplierProductSuggestions, supplierProducts, suppliers, users } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { toIso } from "../lib/time";
import { loadProfiles } from "../discovery/enrich";
import { requireAuth, requirePerm } from "../auth/middleware";
import { deleteSupplier, mergeSuppliers, MergeError } from "../suppliers/merge";
import { recordLeadEvents } from "../lib/lead-events";

const PAGE_SIZE = 40;
const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const intParam = (v: string | undefined) => (v && /^\d+$/.test(v) ? Number(v) : undefined);

/** محصولات تأمین‌کننده: شناسه‌ها، یا نام‌ها (MCP) که با منطق ساخت محصول به شناسه تبدیل می‌شوند. */
const ProductsField = {
  productIds: z.array(z.number().int().positive()).max(30).optional(),
  productNames: z.array(z.string().trim().min(2).max(80)).max(30).optional(),
};

/** سابقهٔ تهاتر: یکتانت = فایل پارتنر، شناسهٔ تبلیغ‌کنندهٔ یکتانت یا گزارش یکتانت؛ تریبون = توافق ثبت‌شده. */
const YEK = sql.raw("(s.partner_info is not null or s.yektanet_advertiser_id is not null or s.yektanet_barter)");
const TRI = sql.raw("exists (select 1 from deals dd where dd.supplier_id = s.id)");
const barterWith = (tri: boolean, yek: boolean): BarterOrg[] => [...(tri ? ["triboon" as const] : []), ...(yek ? ["yektanet" as const] : [])];

const PatchBody = z.object({
  name: z.string().trim().min(2, "نام را وارد کنید").max(200).optional(),
  domain: z.string().trim().max(200).nullable().optional(),
  city: z.string().trim().max(80).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  doNotContact: z.boolean().optional(),
  yektanetBarter: z.boolean().optional(),
  ...ProductsField,
});

const ContactBody = z.object({
  name: z.string().trim().max(80).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  role: z.string().trim().max(60).nullable().optional(),
  phoneExtension: z.string().trim().max(12).nullable().optional(),
  attnName: z.string().trim().max(80).nullable().optional(),
  leadId: z.string().refine(isUuid, "شناسهٔ سرنخ نامعتبر است").optional(),
});

const NewContact = z.object({
  name: z.string().trim().max(80).nullish().transform((v) => v || null),
  role: z.string().trim().max(60).nullish().transform((v) => v || null),
  phone: z.string().trim().max(40).nullish().transform((v) => v || null),
  phoneExtension: z.string().trim().max(12).nullish().transform((v) => v || null),
  attnName: z.string().trim().max(80).nullish().transform((v) => v || null),
  /** کانال ترجیحی؛ وقتی ندهند از نوع شماره (موبایل/ثابت) حدس زده می‌شود */
  channel: z.enum(["tel", "whatsapp", "meet"]).optional(),
});

const contactPhoneExtMatch = (supplierId: string, phone: string, extension: string | null) =>
  and(
    eq(contacts.supplierId, supplierId),
    eq(contacts.phone, phone),
    extension ? eq(contacts.phoneExtension, extension) : isNull(contacts.phoneExtension),
  );

function parseExtensionField(raw: string | null | undefined, field = "phoneExtension") {
  if (raw === undefined) return undefined;
  const p = normalizePhoneExtension(raw);
  if (p.invalid) fail(400, "داخلی نامعتبر است", { [field]: "۱ تا ۶ رقم" });
  return p.extension;
}

const CreateBody = z.object({
  name: z.string().trim().min(2, "نام را وارد کنید").max(200),
  domain: z.string().trim().max(200).optional(),
  city: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(2000).optional(),
  yektanetBarter: z.boolean().optional(),
  /** برای سازگاری با MCP و فرم قدیمی: یک مخاطب */
  contactName: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(40).optional(),
  contacts: z.array(NewContact).max(10).optional(),
  ...ProductsField,
});

type Tx = Parameters<Parameters<AppDeps["db"]["transaction"]>[0]>[0];
/** شناسهٔ محصولات از productIds و productNames؛ شناسهٔ ناموجود ← ۴۰۰، نام ناموجود ساخته می‌شود. */
export async function resolveProductIds(tx: Tx, body: { productIds?: number[]; productNames?: string[] }, actorId: string): Promise<number[] | undefined> {
  if (body.productIds === undefined && body.productNames === undefined) return undefined;
  const ids = new Set(body.productIds ?? []);
  if (ids.size) {
    const found = await tx.select({ id: products.id }).from(products).where(inArray(products.id, [...ids]));
    if (found.length !== ids.size) fail(400, "محصول نامعتبر است", { productIds: "نامعتبر" });
  }
  if (body.productNames?.length) {
    const all = await tx.select({ id: products.id, name: products.name }).from(products);
    const aliases = await tx.select({ key: productAliases.key, productId: productAliases.productId }).from(productAliases);
    for (const name of body.productNames) {
      const key = squashKey(name);
      const hit = all.find((p) => squashKey(p.name) === key)?.id ?? aliases.find((a) => a.key === key)?.productId;
      if (hit) { ids.add(hit); continue; }
      const [row] = await tx.insert(products).values({ name }).returning({ id: products.id, name: products.name });
      all.push(row);
      ids.add(row.id);
      await audit(tx, { actorId, action: "create", entity: "product", entityId: String(row.id), after: { name: row.name } });
    }
  }
  return [...ids];
}
/** فهرست محصولات را جایگزین می‌کند؛ منبع برچسب‌های ماندنی حفظ می‌شود و پیشنهادهای معلق همان محصولات دیگر لازم نیست. */
const setSupplierProducts = async (tx: Tx, supplierId: string, ids: number[]) => {
  const prev = new Map((await tx.select({ id: supplierProducts.productId, source: supplierProducts.source }).from(supplierProducts).where(eq(supplierProducts.supplierId, supplierId))).map((r) => [r.id, r.source]));
  await tx.delete(supplierProducts).where(eq(supplierProducts.supplierId, supplierId));
  if (ids.length) {
    await tx.insert(supplierProducts).values(ids.map((productId) => ({ supplierId, productId, source: prev.get(productId) ?? "manual" })));
    await tx.delete(supplierProductSuggestions).where(and(eq(supplierProductSuggestions.supplierId, supplierId), inArray(supplierProductSuggestions.productId, ids)));
  }
};

/** همهٔ مسیرهای این فایل شمارهٔ تماس را برمی‌گردانند؛ فقط نقش‌های دارای pipeline.work. */
export function supplierRoutes(deps: AppDeps) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .use(requireAuth(deps), requirePerm("pipeline.work"))

    .get("/filters", async (c) => {
      const [cats, orgs, prods] = await Promise.all([
        db.select({ id: categories.id, name: categories.name, parentId: categories.parentId }).from(categories).orderBy(asc(categories.sortOrder)),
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
      else if (categoryId) where.push(sql`exists (select 1 from supplier_products sp join products p on p.id = sp.product_id where sp.supplier_id = s.id and (p.category_id = ${categoryId} or p.category_id in (select id from categories where parent_id = ${categoryId})))`);
      if (orgId) where.push(sql`exists (select 1 from leads l join barter_requests r on r.id = l.request_id where l.supplier_id = s.id and r.organization_id = ${orgId})`);
      if (c.req.query("partner") === "1") where.push(sql`s.partner_info is not null`);
      // تهاتر قبلی: با یکتانت (فایل پارتنر یا گزارش یکتانت)، با تریبون (توافق ثبت‌شده) یا هرکدام
      const barter = c.req.query("barter");
      if (barter === "yektanet") where.push(sql`${YEK}`);
      else if (barter === "triboon") where.push(sql`${TRI}`);
      else if (barter === "any") where.push(sql`(${YEK} or ${TRI})`);
      else if (barter === "both") where.push(sql`(${YEK} and ${TRI})`);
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
        id: string; name: string; domain: string | null; city: string | null; do_not_contact: boolean; is_partner: boolean; yek: boolean; tri: boolean;
        calls: number; answered: number; last_at: string | null; products: string[]; phone: string | null; contacts: number; deals: number;
      }>(sql`
        select s.id, s.name, s.domain, s.city, s.do_not_contact, (s.partner_info is not null) is_partner, ${YEK} yek, ${TRI} tri,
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
          id: r.id, name: r.name, domain: r.domain, city: r.city, doNotContact: r.do_not_contact, isPartner: r.is_partner, barterWith: barterWith(r.tri, r.yek),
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

      const [cts, lds, history, prods, sugg] = await Promise.all([
        db.select().from(contacts).where(eq(contacts.supplierId, id)),
        db.select({
          id: leads.id, stage: leads.stage, nextFollowUpAt: leads.nextFollowUpAt, loseReason: leads.loseReason,
          requestId: barterRequests.id, requestCode: barterRequests.code, requestTitle: barterRequests.title,
          organization: organizations.name,
        }).from(leads)
          .innerJoin(barterRequests, eq(barterRequests.id, leads.requestId))
          .leftJoin(organizations, eq(organizations.id, barterRequests.organizationId))
          .where(and(eq(leads.supplierId, id), visibleLead(c.var.user, leads.id))),
        db.select({
          id: callLogs.id, leadId: callLogs.leadId, calledAt: callLogs.calledAt, dateUnknown: callLogs.dateUnknown,
          outcome: callLogs.outcome, note: callLogs.note, by: users.name, contactName: contacts.name,
        }).from(callLogs)
          .leftJoin(users, eq(users.id, callLogs.userId))
          .leftJoin(contacts, eq(contacts.id, callLogs.contactId))
          .where(and(eq(callLogs.supplierId, id), sql`(${callLogs.leadId} is null or ${visibleLead(c.var.user, callLogs.leadId)})`))
          .orderBy(desc(callLogs.calledAt), desc(callLogs.id)).limit(200),
        db.execute<{ id: number; name: string; category_id: number | null; source: ProductLinkSource }>(sql`select p.id, p.name, p.category_id, sp.source from supplier_products sp join products p on p.id = sp.product_id where sp.supplier_id = ${id} order by p.name`),
        db.execute<{ product_id: number; name: string; source: "lead" | "ai"; confidence: number | null; reason: string | null }>(sql`select sg.product_id, p.name, sg.source, sg.confidence, sg.reason from supplier_product_suggestions sg join products p on p.id = sg.product_id where sg.supplier_id = ${id} and sg.status = 'pending' order by sg.confidence desc nulls last, p.name`),
      ]);

      const [{ deals: dealCount }] = await db.execute<{ deals: number }>(sql`select count(*)::int deals from deals where supplier_id = ${id}`);
      const profile = s.domain ? (await loadProfiles(deps, [s.domain])).get(s.domain) ?? null : null;
      return c.json({
        profile,
        id: s.id, name: s.name, domain: s.domain, city: s.city, notes: s.notes, source: s.source,
        doNotContact: s.doNotContact, yektanetAdvertiserId: s.yektanetAdvertiserId, yektanetBarter: s.yektanetBarter, partnerInfo: s.partnerInfo,
        barterWith: barterWith(dealCount > 0, !!s.partnerInfo || !!s.yektanetAdvertiserId || s.yektanetBarter),
        products: prods.map((p) => p.name),
        productItems: prods.map((p) => ({ id: p.id, name: p.name, categoryId: p.category_id, source: p.source })),
        productSuggestions: sugg.map((x): ProductSuggestionDto => ({ productId: x.product_id, name: x.name, source: x.source, confidence: x.confidence, reason: x.reason })),
        contacts: cts.map((ct) => contactToDto(ct)),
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
      // فرم قدیمی (contactName/phone) و فهرست contacts یکی می‌شوند
      type NewContactRow = z.infer<typeof NewContact>;
      const incoming: NewContactRow[] = [
        ...(body.contacts ?? []),
        ...(body.contactName || body.phone
          ? [{ name: body.contactName ?? null, role: null, phone: body.phone ?? null, phoneExtension: null, attnName: null }]
          : []),
      ];
      const seen = new Set<string>();
      const rows: {
        name: string | null; role: string | null; phone: string | null; phoneRaw: string | null;
        phoneExtension: string | null; attnName: string | null; channel: "tel" | "whatsapp" | "meet";
      }[] = [];
      incoming.forEach((ct, i) => {
        if (!ct.name && !ct.phone && !ct.attnName) return;
        const p = ct.phone ? normalizePhone(ct.phone) : null;
        if (p && !p.phone && !p.raw) fail(400, "شماره نامعتبر است", { [`contacts.${i}.phone`]: "نامعتبر", phone: "نامعتبر" });
        const phoneExtension = parseExtensionField(ct.phoneExtension ?? null, `contacts.${i}.phoneExtension`);
        if (phoneExtension && !p?.phone) fail(400, "داخلی بدون شمارهٔ معتبر نیست", { [`contacts.${i}.phoneExtension`]: "شماره لازم است" });
        if (p?.phone) {
          const key = contactDupKey(p.phone, phoneExtension ?? null);
          if (seen.has(key)) return;
          seen.add(key);
        }
        rows.push({
          name: ct.name, role: ct.role, phone: p?.phone ?? null, phoneRaw: p?.raw ?? null,
          phoneExtension: phoneExtension ?? null, attnName: ct.attnName ?? null,
          channel: ct.channel ?? p?.channel ?? "tel",
        });
      });
      const id = await db.transaction(async (tx) => {
        const productIds = await resolveProductIds(tx, body, c.var.user.id);
        const [s] = await tx.insert(suppliers).values({ name: body.name, nameKey: squashKey(body.name), domain, city: body.city ?? null, notes: body.notes || null, yektanetBarter: body.yektanetBarter ?? false, source: "manual" }).returning({ id: suppliers.id });
        if (rows.length) await tx.insert(contacts).values(rows.map((r) => ({ supplierId: s.id, ...r })));
        if (productIds?.length) await setSupplierProducts(tx, s.id, productIds);
        const { productNames: _pn, ...logged } = body;
        await audit(tx, { actorId: c.var.user.id, action: "create", entity: "supplier", entityId: s.id, after: { ...logged, contacts: rows.length } });
        return s.id;
      });
      return c.json({ id }, 201);
    })

    /** مخاطب تازه برای یک تأمین‌کننده (مثلاً وقتی در تماس با شخص جدیدی صحبت شده)؛ شمارهٔ تکراری همان مخاطب قبلی را برمی‌گرداند. */
    .post("/:id/contacts", async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "تأمین‌کننده پیدا نشد");
      const body = await parseBody(c, ContactBody);
      if (!body.name && !body.phone) fail(400, "نام یا شمارهٔ مخاطب را بنویسید", { name: "نام یا شماره الزامی است" });
      const [s] = await db.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.id, id));
      if (!s) fail(404, "تأمین‌کننده پیدا نشد");
      const phone = body.phone ? normalizePhone(body.phone) : null;
      if (body.phone && phone && !phone.phone && !phone.raw) fail(400, "شماره نامعتبر است", { phone: "نامعتبر" });
      const phoneExtension = body.phoneExtension !== undefined ? parseExtensionField(body.phoneExtension) ?? null : null;
      if (phoneExtension && !phone?.phone) fail(400, "داخلی بدون شمارهٔ معتبر نیست", { phoneExtension: "شماره لازم است" });
      if (phone?.phone) {
        const [dup] = await db.select().from(contacts).where(contactPhoneExtMatch(id, phone.phone, phoneExtension));
        if (dup) return c.json({ ...contactToDto(dup), existing: true });
      }
      const [row] = await db.insert(contacts).values({
        supplierId: id, name: body.name || null, role: body.role || null, attnName: body.attnName || null,
        phone: phone?.phone ?? null, phoneRaw: phone?.raw ?? null, phoneExtension,
        channel: phone?.channel ?? "tel",
      }).returning();
      if (body.leadId) {
        const [lead] = await db.select({ id: leads.id, requestId: leads.requestId, supplierId: leads.supplierId }).from(leads).where(and(eq(leads.id, body.leadId), visibleLead(c.var.user, leads.id)));
        if (lead?.supplierId === id) {
          const label = formatContactPickerLabel(contactToDto(row));
          await recordLeadEvents(db, [{ leadId: lead.id, requestId: lead.requestId, type: "contact", actorId: c.var.user.id, note: label }]);
        }
      }
      await audit(db, { actorId: c.var.user.id, action: "create", entity: "contact", entityId: row.id, after: { supplierId: id, name: row.name, phone: row.phone, phoneExtension: row.phoneExtension } });
      return c.json({ ...contactToDto(row), existing: false }, 201);
    })

    /** ویرایش مخاطب (شمارهٔ اشتباه، نام یا سمت)؛ شمارهٔ تکراری در همین تأمین‌کننده پذیرفته نمی‌شود. */
    .patch("/:id/contacts/:cid", async (c) => {
      const id = c.req.param("id"), cid = c.req.param("cid");
      if (!isUuid(id) || !isUuid(cid)) fail(404, "مخاطب پیدا نشد");
      const body = await parseBody(c, ContactBody);
      const [before] = await db.select().from(contacts).where(and(eq(contacts.id, cid), eq(contacts.supplierId, id)));
      if (!before) fail(404, "مخاطب پیدا نشد");
      const patch: Partial<typeof contacts.$inferInsert> = {};
      if (body.name !== undefined) patch.name = body.name || null;
      if (body.role !== undefined) patch.role = body.role || null;
      if (body.attnName !== undefined) patch.attnName = body.attnName || null;
      if (body.phone !== undefined) {
        const phone = body.phone ? normalizePhone(body.phone) : null;
        if (body.phone && phone && !phone.phone && !phone.raw) fail(400, "شماره نامعتبر است", { phone: "نامعتبر" });
        Object.assign(patch, { phone: phone?.phone ?? null, phoneRaw: phone?.raw ?? null, channel: phone?.channel ?? "tel" });
      }
      const phoneExtension = parseExtensionField(body.phoneExtension);
      if (phoneExtension !== undefined) patch.phoneExtension = phoneExtension;
      const nextPhone = patch.phone !== undefined ? patch.phone : before.phone;
      const nextExt = patch.phoneExtension !== undefined ? patch.phoneExtension : before.phoneExtension;
      if (nextExt && !nextPhone) fail(400, "داخلی بدون شمارهٔ معتبر نیست", { phoneExtension: "شماره لازم است" });
      if (nextPhone) {
        const [dup] = await db.select({ id: contacts.id }).from(contacts).where(contactPhoneExtMatch(id, nextPhone, nextExt));
        if (dup && dup.id !== cid) fail(409, "این شماره و داخلی برای مخاطب دیگری از همین تأمین‌کننده ثبت شده است", { phone: "تکراری" });
      }
      const next = { ...before, ...patch };
      if (!next.name && !next.phone && !next.phoneRaw) fail(400, "نام یا شمارهٔ مخاطب را بنویسید", { name: "نام یا شماره الزامی است" });
      const [row] = await db.update(contacts).set(patch).where(eq(contacts.id, cid)).returning();
      await audit(db, { actorId: c.var.user.id, action: "update", entity: "contact", entityId: cid, before: { name: before.name, role: before.role, phone: before.phone, phoneExtension: before.phoneExtension }, after: { name: row.name, role: row.role, phone: row.phone, phoneExtension: row.phoneExtension } });
      return c.json(contactToDto(row));
    })

    /** حذف مخاطب؛ اگر در تاریخچهٔ تماس یا یادداشت آمده باشد حذف نمی‌شود تا سابقه نشکند (باید ویرایش شود). */
    .delete("/:id/contacts/:cid", async (c) => {
      const id = c.req.param("id"), cid = c.req.param("cid");
      if (!isUuid(id) || !isUuid(cid)) fail(404, "مخاطب پیدا نشد");
      const [before] = await db.select().from(contacts).where(and(eq(contacts.id, cid), eq(contacts.supplierId, id)));
      if (!before) fail(404, "مخاطب پیدا نشد");
      const [used] = await db.execute<{ n: number }>(sql`select (select count(*) from call_logs where contact_id = ${cid}) + (select count(*) from lead_notes where contact_id = ${cid}) as n`);
      if (Number(used?.n ?? 0) > 0) fail(409, "این مخاطب در تاریخچهٔ تماس‌ها آمده و حذف نمی‌شود؛ اگر شماره یا نام اشتباه است، ویرایشش کنید.");
      await db.delete(contacts).where(eq(contacts.id, cid));
      await audit(db, { actorId: c.var.user.id, action: "delete", entity: "contact", entityId: cid, before: { supplierId: id, name: before.name, phone: before.phone } });
      return c.json({ ok: true });
    })

    /** تأیید یا ردِ پیشنهاد برچسب محصول؛ ردشده دوباره پیشنهاد نمی‌شود. */
    .post("/:id/product-suggestions/:productId", async (c) => {
      const id = c.req.param("id"), productId = intParam(c.req.param("productId"));
      if (!isUuid(id) || !productId) fail(404, "پیشنهاد پیدا نشد");
      const { action } = await parseBody(c, z.object({ action: z.enum(["accept", "reject"]) }));
      if (!(await decideSuggestion(db, id, productId, action))) fail(404, "پیشنهاد پیدا نشد");
      await audit(db, { actorId: c.var.user.id, action: action === "accept" ? "accept_product_suggestion" : "reject_product_suggestion", entity: "supplier", entityId: id, after: { productId } });
      return c.json({ ok: true });
    })

    /** اجرای دستیِ پیشنهاد محصول با هوش مصنوعی از روی پروفایل شرکت؛ بدون مدل تنظیم‌شده ۴۰۹. */
    .post("/:id/suggest-products", async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "تأمین‌کننده پیدا نشد");
      let out: Awaited<ReturnType<typeof suggestSupplierProducts>>;
      try { out = await suggestSupplierProducts(deps, id); }
      catch (e) { fail(409, e instanceof Error ? e.message : "پیشنهاد هوش مصنوعی ناموفق بود"); }
      if (out.skipped === "no_ai") fail(409, "مدل هوش مصنوعی در تنظیمات انتخاب نشده است");
      if (out.skipped === "no_supplier") fail(404, "تأمین‌کننده پیدا نشد");
      await audit(db, { actorId: c.var.user.id, action: "suggest_products", entity: "supplier", entityId: id, after: out });
      return c.json(out);
    })

    /** ادغام رکورد تکراری: «:id» (مبدأ) در «intoId» (مقصد) ادغام و حذف می‌شود؛ مقصد را رکوردی بگیرید که تاریخچهٔ بیشتری دارد. */
    .post("/:id/merge", requirePerm("accounts.admin"), async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "تأمین‌کننده پیدا نشد");
      const { intoId } = await parseBody(c, z.object({ intoId: z.string().uuid() }));
      try { return c.json(await mergeSuppliers(db, id, intoId, c.var.user.id)); }
      catch (e) { if (e instanceof MergeError) fail(e.status, e.message); throw e; }
    })

    /** حذف تأمین‌کننده‌ای که هیچ سابقه‌ای ندارد (برگشت‌ناپذیر). */
    .delete("/:id", requirePerm("accounts.admin"), async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "تأمین‌کننده پیدا نشد");
      try { return c.json(await deleteSupplier(db, id, c.var.user.id)); }
      catch (e) { if (e instanceof MergeError) fail(e.status, e.message); throw e; }
    })

    .patch("/:id", async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "تأمین‌کننده پیدا نشد");
      const { domain: domainIn, productIds, productNames, ...body } = await parseBody(c, PatchBody);
      const [before] = await db.select().from(suppliers).where(eq(suppliers.id, id));
      if (!before) fail(404, "تأمین‌کننده پیدا نشد");
      const patch: Partial<typeof suppliers.$inferInsert> = { ...body };
      // کلید جست‌وجو/یکتایی نام همراه خود نام به‌روز می‌شود
      if (body.name) patch.nameKey = squashKey(body.name);
      if (domainIn !== undefined) {
        const domain = domainIn ? normalizeDomain(domainIn) : null;
        if (domainIn && !domain) fail(400, "دامنه نامعتبر است", { domain: "نامعتبر" });
        if (domain && domain !== before.domain) {
          const [dup] = await db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(eq(suppliers.domain, domain));
          if (dup && dup.id !== id) fail(409, `این دامنه قبلاً با نام «${dup.name}» ثبت شده است`, { domain: "تکراری" });
        }
        patch.domain = domain;
      }
      const [after, prodChange] = await db.transaction(async (tx) => {
        const ids = await resolveProductIds(tx, { productIds, productNames }, c.var.user.id);
        const [a] = Object.keys(patch).length ? await tx.update(suppliers).set(patch).where(eq(suppliers.id, id)).returning() : [before];
        let change: { before: number[]; after: number[] } | null = null;
        if (ids) {
          const prev = (await tx.select({ id: supplierProducts.productId }).from(supplierProducts).where(eq(supplierProducts.supplierId, id))).map((r) => r.id).sort((x, y) => x - y);
          await setSupplierProducts(tx, id, ids);
          change = { before: prev, after: [...ids].sort((x, y) => x - y) };
        }
        return [a, change] as const;
      });
      await audit(db, {
        actorId: c.var.user.id, action: "update", entity: "supplier", entityId: id,
        before: { name: before.name, domain: before.domain, city: before.city, notes: before.notes, doNotContact: before.doNotContact, ...(prodChange ? { productIds: prodChange.before } : {}) },
        after: { name: after.name, domain: after.domain, city: after.city, notes: after.notes, doNotContact: after.doNotContact, ...(prodChange ? { productIds: prodChange.after } : {}) },
      });
      return c.json({ ok: true });
    });
}
