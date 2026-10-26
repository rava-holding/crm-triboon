import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import ExcelJS from "exceljs";
import { createHash, randomBytes } from "node:crypto";
import {
  ACK_LABELS, ASSET_KINDS, ASSET_LABELS, BASIS_LABELS, DIRECTION_LABELS, ENTRY_LABELS, FACILITY_BASES, FACILITY_DIRECTIONS, FACILITY_STATUS_LABELS, ENTRY_TYPES,
  can, tehranIsoDate, usedOf,
} from "@triboon/shared";
import {
  accountAttachments, accountComments, accountEntries, accountFacilities, accountShareLinks, organizations, suppliers,
} from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { ATTACH_MAX, cleanFilename, fileResponse, sniffMime } from "../lib/files";
import { isUuid, intParam } from "../lib/validate";
import { requireAuth, requirePerm } from "../auth/middleware";
import { accountView, accountsOverview, loadAccounts } from "../accounts/service";
import { readSetting } from "./settings";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ نامعتبر است");
const httpUrl = z.string().trim().max(500).url("لینک نامعتبر است").refine((u) => /^https?:\/\//i.test(u), "فقط لینک http یا https");
const money = (what: string) => z.number().int(`${what} باید عدد صحیح تومان باشد`).positive(`${what} باید مثبت باشد`).max(1e13);

const FacilityBody = z.object({
  direction: z.enum(FACILITY_DIRECTIONS), assetKind: z.enum(ASSET_KINDS).default("goods"),
  title: z.string().trim().min(2, "عنوان تعهد را بنویسید").max(150), amount: money("مبلغ تعهد"),
  basis: z.enum(FACILITY_BASES).default("written"),
  evidence: z.string().trim().max(2000).nullable().optional(), evidenceUrl: httpUrl.nullable().optional(),
  validFrom: date.nullable().optional(), validUntil: date.nullable().optional(),
  orgIds: z.array(z.number().int().positive()).max(10).optional(), dealId: z.string().refine(isUuid, "شناسه نامعتبر است").nullable().optional(),
  internalNote: z.string().trim().max(2000).nullable().optional(),
});
const EntryBody = z.object({
  facilityId: z.string().refine(isUuid, "شناسهٔ تعهد نامعتبر است").nullable().optional(),
  type: z.enum(ENTRY_TYPES), amount: money("مبلغ"), increases: z.boolean().optional(),
  occurredOn: date.optional(), description: z.string().trim().max(500).nullable().optional(),
  orgIds: z.array(z.number().int().positive()).max(10).optional(), dealId: z.string().refine(isUuid, "شناسه نامعتبر است").nullable().optional(),
  visible: z.boolean().optional(),
  /** ثبت مصرف بیش از مانده؛ در تعهد لفظی ممکن است ولی باید دلیل داشته باشد */
  allowOverdraw: z.boolean().optional(), overdrawReason: z.string().trim().max(300).optional(),
});

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

/** حساب فی‌مابین: تعهدهای اعتبار دریافتی/اعطایی، ریز حساب، گفتگو، لینک اشتراک و خروجی. همه‌چیز audit می‌شود. */
export function accountRoutes(deps: AppDeps) {
  const { db } = deps;

  const supplierOr404 = async (id: string) => {
    if (!isUuid(id)) fail(404, "طرف‌حساب پیدا نشد");
    const [s] = await db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(eq(suppliers.id, id));
    if (!s) fail(404, "طرف‌حساب پیدا نشد");
    return s;
  };
  const facilityOr404 = async (id: string) => {
    if (!isUuid(id)) fail(404, "تعهد پیدا نشد");
    const [f] = await db.select().from(accountFacilities).where(eq(accountFacilities.id, id));
    if (!f) fail(404, "تعهد پیدا نشد");
    return f;
  };
  /** شرکت‌های ذی‌نفع: یکتا و معتبر؛ اولی در ستون قدیمی orgId هم نگه داشته می‌شود. */
  const checkOrgs = async (ids: number[] | undefined) => {
    const uniq = [...new Set(ids ?? [])];
    if (uniq.length) {
      const found = await db.select({ id: organizations.id }).from(organizations).where(inArray(organizations.id, uniq));
      if (found.length !== uniq.length) fail(400, "سازمان نامعتبر است", { orgIds: "نامعتبر" });
    }
    return { orgIds: uniq, orgId: uniq[0] ?? null };
  };

  return new Hono<AppEnv>()
    .use(requireAuth(deps))

    /** نمای کلی طرف‌حساب‌ها. */
    .get("/", requirePerm("accounts.view"), async (c) => c.json(await accountsOverview(db)))

    /** مغایرت‌های بازِ اعلام‌شده توسط طرف‌حساب‌ها (برای داشبورد و MCP). */
    .get("/disputes", requirePerm("accounts.view"), async (c) => {
      const rows = await db.execute<{ id: string; supplier_id: string; supplier: string; amount: string; occurred_on: string; description: string | null; ack_note: string | null; ack_at: string | null; facility: string | null }>(sql`
        select e.id, e.supplier_id, s.name supplier, e.amount::text, e.occurred_on::text, e.description, e.ack_note, e.ack_at::text, f.title facility
        from account_entries e join suppliers s on s.id = e.supplier_id left join account_facilities f on f.id = e.facility_id
        where e.ack = 'disputed' and e.voided_at is null order by e.ack_at desc nulls last limit 100`);
      const [{ n }] = await db.execute<{ n: number }>(sql`select count(*)::int n from account_comments where author = 'counterparty' and resolved_at is null`);
      return c.json({ count: rows.length, openMessages: n, items: rows.map((r) => ({ entryId: r.id, supplierId: r.supplier_id, supplier: r.supplier, amount: Number(r.amount), occurredOn: r.occurred_on, description: r.description, note: r.ack_note, at: r.ack_at, facility: r.facility })) });
    })

    .get("/attachments/:aid", requirePerm("accounts.view"), async (c) => {
      const aid = intParam(c.req.param("aid"));
      if (!aid) fail(404, "فایل پیدا نشد");
      const [a] = await db.select().from(accountAttachments).where(eq(accountAttachments.id, aid));
      if (!a) fail(404, "فایل پیدا نشد");
      return fileResponse(a);
    })

    .get("/:supplierId", requirePerm("accounts.view"), async (c) => {
      await supplierOr404(c.req.param("supplierId"));
      return c.json(await accountView(db, c.req.param("supplierId")));
    })

    /** صورت‌حساب Excel: خلاصه، تعهدها و ریز حساب. */
    .get("/:supplierId/export", requirePerm("accounts.view"), async (c) => {
      const s = await supplierOr404(c.req.param("supplierId"));
      const v = (await accountView(db, s.id))!;
      const wb = new ExcelJS.Workbook();
      wb.views = [{ x: 0, y: 0, width: 20000, height: 20000, firstSheet: 0, activeTab: 0, visibility: "visible", rightToLeft: true } as never];
      const sum = wb.addWorksheet("خلاصه", { views: [{ rightToLeft: true }] });
      sum.addRows([
        ["حساب فی‌مابین", s.name], ["تاریخ گزارش", tehranIsoDate(new Date())], [],
        ["", "تعهد", "استفاده‌شده", "مانده"],
        ["دریافتی (آن‌ها به ما)", v.summary.received.committed, v.summary.received.used, v.summary.received.remaining],
        ["اعطایی (ما به آن‌ها)", v.summary.given.committed, v.summary.given.used, v.summary.given.remaining],
        [], ["پرداخت نقدی ما", v.summary.paymentsOut], ["دریافت نقدی از آن‌ها", v.summary.paymentsIn],
        ["تراز (مثبت = ما بدهکاریم)", v.summary.net],
      ]);
      sum.getRow(1).font = { bold: true, size: 14 }; sum.getRow(4).font = { bold: true }; sum.getRow(10).font = { bold: true };
      sum.columns = [{ width: 30 }, { width: 20 }, { width: 20 }, { width: 20 }];
      const fs = wb.addWorksheet("تعهدها", { views: [{ rightToLeft: true }] });
      fs.addRow(["جهت", "عنوان", "نوع", "مبلغ تعهد", "استفاده‌شده", "مانده", "مبنا", "انقضا", "وضعیت", "شرکت گروه"]).font = { bold: true };
      for (const f of v.facilities) fs.addRow([DIRECTION_LABELS[f.direction], f.title, ASSET_LABELS[f.assetKind], f.amount, f.used, f.remaining, BASIS_LABELS[f.basis], f.validUntil ?? "", FACILITY_STATUS_LABELS[f.status], f.orgNames.join("، ")]);
      fs.columns = [{ width: 28 }, { width: 36 }, { width: 14 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 22 }, { width: 14 }, { width: 12 }, { width: 14 }];
      const es = wb.addWorksheet("ریز حساب", { views: [{ rightToLeft: true }] });
      es.addRow(["تاریخ", "نوع", "تعهد", "مبلغ", "شرح", "شرکت گروه", "وضعیت", "تأیید طرف‌حساب"]).font = { bold: true };
      for (const e of v.entries) es.addRow([e.occurredOn, ENTRY_LABELS[e.type], e.facilityTitle ?? "", e.type === "adjust" && !e.increases ? -e.amount : e.amount, e.description ?? "", e.orgNames.join("، "), e.voided ? `ابطال: ${e.voidReason ?? ""}` : "", ACK_LABELS[e.ack]]);
      es.columns = [{ width: 12 }, { width: 18 }, { width: 34 }, { width: 16 }, { width: 40 }, { width: 14 }, { width: 24 }, { width: 24 }];
      await audit(db, { actorId: c.var.user.id, action: "export", entity: "account", entityId: s.id });
      return new Response(Buffer.from(await wb.xlsx.writeBuffer()), { headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": `attachment; filename="account-${tehranIsoDate(new Date())}.xlsx"`,
      } });
    })

    /* ---------- تعهدها ---------- */
    .post("/:supplierId/facilities", requirePerm("accounts.manage"), async (c) => {
      const s = await supplierOr404(c.req.param("supplierId"));
      const body = await parseBody(c, FacilityBody);
      const orgs = await checkOrgs(body.orgIds);
      if (body.validFrom && body.validUntil && body.validUntil < body.validFrom) fail(400, "انقضا قبل از شروع است", { validUntil: "قبل از شروع است" });
      const [row] = await db.insert(accountFacilities).values({ ...body, ...orgs, supplierId: s.id, dealId: body.dealId ?? null, ownerId: c.var.user.id, createdBy: c.var.user.id }).returning();
      await audit(db, { actorId: c.var.user.id, action: "create", entity: "facility", entityId: row.id, after: { ...body, supplier: s.name } });
      return c.json({ id: row.id }, 201);
    })

    .put("/facilities/:id", requirePerm("accounts.manage"), async (c) => {
      const f = await facilityOr404(c.req.param("id"));
      const body = await parseBody(c, FacilityBody.pick({ assetKind: true, title: true, basis: true, evidence: true, evidenceUrl: true, validFrom: true, validUntil: true, orgIds: true, internalNote: true }).partial());
      const orgs = body.orgIds ? await checkOrgs(body.orgIds) : {};
      const from = body.validFrom !== undefined ? body.validFrom : f.validFrom, until = body.validUntil !== undefined ? body.validUntil : f.validUntil;
      if (from && until && until < from) fail(400, "انقضا قبل از شروع است", { validUntil: "قبل از شروع است" });
      await db.update(accountFacilities).set({ ...body, ...orgs, updatedAt: new Date() }).where(eq(accountFacilities.id, f.id));
      await audit(db, { actorId: c.var.user.id, action: "update", entity: "facility", entityId: f.id, before: { title: f.title, basis: f.basis, validUntil: f.validUntil }, after: body });
      return c.json({ ok: true });
    })

    /** تغییر مبلغ تعهد (مثلاً وعدهٔ لفظی ۵۰۰ بود و ۷۰۰ شد)؛ با دلیل، و نه کمتر از مصرف‌شده. */
    .post("/facilities/:id/amount", requirePerm("accounts.admin"), async (c) => {
      const f = await facilityOr404(c.req.param("id"));
      const body = await parseBody(c, z.object({ amount: money("مبلغ تعهد"), reason: z.string().trim().min(3, "دلیل تغییر را بنویسید").max(300) }));
      if (f.status !== "active") fail(409, "فقط تعهد فعال را می‌شود تغییر داد");
      const { entries } = await loadAccounts(db, [f.supplierId]);
      const used = usedOf(entries, f.id);
      if (body.amount < used) fail(409, `مبلغ نمی‌تواند از مصرف‌شده (${used.toLocaleString("en-US")} تومان) کمتر باشد`, { amount: "کمتر از مصرف‌شده" });
      await db.update(accountFacilities).set({ amount: body.amount, updatedAt: new Date() }).where(eq(accountFacilities.id, f.id));
      await audit(db, { actorId: c.var.user.id, action: "change_amount", entity: "facility", entityId: f.id, before: { amount: f.amount }, after: { amount: body.amount, reason: body.reason } });
      return c.json({ ok: true });
    })

    .post("/facilities/:id/close", requirePerm("accounts.admin"), async (c) => {
      const f = await facilityOr404(c.req.param("id"));
      const body = await parseBody(c, z.object({ reason: z.string().trim().min(3, "دلیل را بنویسید").max(300) }));
      if (f.status !== "active") fail(409, "این تعهد فعال نیست");
      await db.update(accountFacilities).set({ status: "closed", closedReason: body.reason, updatedAt: new Date() }).where(eq(accountFacilities.id, f.id));
      await audit(db, { actorId: c.var.user.id, action: "close", entity: "facility", entityId: f.id, after: body });
      return c.json({ ok: true });
    })

    /** لغو فقط وقتی هیچ ریز فعالی ندارد؛ وگرنه باید بسته شود. */
    .post("/facilities/:id/cancel", requirePerm("accounts.admin"), async (c) => {
      const f = await facilityOr404(c.req.param("id"));
      const body = await parseBody(c, z.object({ reason: z.string().trim().min(3, "دلیل را بنویسید").max(300) }));
      const [{ n }] = await db.execute<{ n: number }>(sql`select count(*)::int n from account_entries where facility_id = ${f.id} and voided_at is null`);
      if (n > 0) fail(409, "این تعهد ریز حساب دارد؛ به‌جای لغو آن را ببندید یا ردیف‌ها را باطل کنید");
      await db.update(accountFacilities).set({ status: "cancelled", closedReason: body.reason, updatedAt: new Date() }).where(eq(accountFacilities.id, f.id));
      await audit(db, { actorId: c.var.user.id, action: "cancel", entity: "facility", entityId: f.id, after: body });
      return c.json({ ok: true });
    })

    .post("/facilities/:id/reopen", requirePerm("accounts.admin"), async (c) => {
      const f = await facilityOr404(c.req.param("id"));
      if (f.status !== "closed") fail(409, "فقط تعهد بسته‌شده را می‌شود دوباره باز کرد");
      await db.update(accountFacilities).set({ status: "active", closedReason: null, updatedAt: new Date() }).where(eq(accountFacilities.id, f.id));
      await audit(db, { actorId: c.var.user.id, action: "reopen", entity: "facility", entityId: f.id });
      return c.json({ ok: true });
    })

    .post("/facilities/:id/attachments", requirePerm("accounts.manage"), bodyLimit({ maxSize: ATTACH_MAX + 200_000, onError: (c) => c.json({ error: "حجم فایل بیش از ۵ مگابایت است" }, 413) }), async (c) => {
      const f = await facilityOr404(c.req.param("id"));
      const form = await c.req.parseBody().catch(() => fail(400, "فایل نامعتبر است"));
      const file = form["file"];
      if (!(file instanceof File)) fail(400, "فایلی ارسال نشد");
      if (file.size > ATTACH_MAX) fail(400, "حجم فایل بیش از ۵ مگابایت است");
      const buf = Buffer.from(await file.arrayBuffer());
      const type = sniffMime(buf);
      if (!type) fail(400, "فقط عکس (PNG، JPG، WebP، GIF) یا PDF مجاز است");
      const [{ n }] = await db.execute<{ n: number }>(sql`select count(*)::int n from account_attachments where facility_id = ${f.id}`);
      if (n >= 10) fail(400, "حداکثر ۱۰ پیوست برای هر تعهد");
      const name = cleanFilename(file.name, type[1].ext);
      const [row] = await db.insert(accountAttachments).values({ facilityId: f.id, filename: name, mime: type[0], size: buf.length, data: buf, uploadedBy: c.var.user.id }).returning({ id: accountAttachments.id });
      await audit(db, { actorId: c.var.user.id, action: "attach", entity: "facility", entityId: f.id, after: { filename: name } });
      return c.json({ id: row.id, filename: name, mime: type[0], size: buf.length }, 201);
    })

    .delete("/facilities/:id/attachments/:aid", requirePerm("accounts.admin"), async (c) => {
      const f = await facilityOr404(c.req.param("id"));
      const aid = intParam(c.req.param("aid"));
      if (!aid) fail(404, "فایل پیدا نشد");
      const gone = await db.delete(accountAttachments).where(and(eq(accountAttachments.id, aid), eq(accountAttachments.facilityId, f.id))).returning({ id: accountAttachments.id });
      if (!gone.length) fail(404, "فایل پیدا نشد");
      await audit(db, { actorId: c.var.user.id, action: "detach", entity: "facility", entityId: f.id, after: { attachmentId: aid } });
      return c.json({ ok: true });
    })

    /* ---------- ریز حساب ---------- */
    .post("/:supplierId/entries", requirePerm("accounts.manage"), async (c) => {
      const s = await supplierOr404(c.req.param("supplierId"));
      const body = await parseBody(c, EntryBody);
      const me = c.var.user;
      const orgs = await checkOrgs(body.orgIds);
      const isPayment = body.type === "payment_in" || body.type === "payment_out";
      if (isPayment && body.facilityId) fail(400, "پرداخت نقدی به تعهد خاصی وصل نمی‌شود", { facilityId: "نامعتبر" });
      if (!isPayment && !body.facilityId) fail(400, "تعهد را انتخاب کنید", { facilityId: "الزامی است" });
      if (body.type === "adjust" && !can(me.role, "accounts.admin")) fail(403, "تعدیل فقط برای مدیر است");
      if (body.type !== "payment_in" && body.type !== "payment_out" && body.type !== "usage" && body.type !== "adjust") fail(400, "نوع نامعتبر است");
      const occurredOn = body.occurredOn ?? tehranIsoDate(new Date());
      const out = await db.transaction(async (tx) => {
        let note = body.description ?? null;
        if (body.facilityId) {
          // قفل تعهد تا دو مصرف هم‌زمان از مانده نگذرد
          await tx.execute(sql`select id from account_facilities where id = ${body.facilityId} for update`);
          const [f] = await tx.select().from(accountFacilities).where(eq(accountFacilities.id, body.facilityId));
          if (!f || f.supplierId !== s.id) fail(404, "تعهد پیدا نشد");
          if (f.status !== "active") fail(409, "این تعهد فعال نیست؛ ابتدا دوباره بازش کنید");
          const [{ used }] = await tx.execute<{ used: string }>(sql`
            select coalesce(sum(case when type = 'usage' then amount when type = 'adjust' and increases then amount when type = 'adjust' then -amount else 0 end), 0)::text used
            from account_entries where facility_id = ${f.id} and voided_at is null`);
          const remaining = f.amount - Number(used);
          const adds = body.type === "usage" || (body.type === "adjust" && (body.increases ?? true));
          if (!adds && body.type === "adjust" && body.amount > Number(used)) fail(409, "تعدیل کاهنده از مصرف‌شده بیشتر است", { amount: "بیشتر از مصرف‌شده" });
          if (adds && body.amount > remaining) {
            if (!body.allowOverdraw) fail(409, `مبلغ از مانده تعهد (${remaining.toLocaleString("en-US")} تومان) بیشتر است`, { amount: "بیشتر از مانده" });
            if (!body.overdrawReason || body.overdrawReason.length < 3) fail(400, "برای مصرف بیش از تعهد دلیل بنویسید", { overdrawReason: "الزامی است" });
            note = `${note ?? ""}${note ? " — " : ""}[بیش از تعهد: ${body.overdrawReason}]`;
          }
        }
        const [row] = await tx.insert(accountEntries).values({
          supplierId: s.id, facilityId: body.facilityId ?? null, type: body.type, amount: body.amount, increases: body.type === "adjust" ? body.increases ?? true : true,
          occurredOn, description: note, ...orgs, dealId: body.dealId ?? null, visible: body.visible ?? true, createdBy: me.id,
        }).returning({ id: accountEntries.id });
        await audit(tx, { actorId: me.id, action: body.type, entity: "account_entry", entityId: row.id, after: { ...body, supplier: s.name } });
        return row.id;
      });
      return c.json({ id: out }, 201);
    })

    /** ابطال ردیف (حذف نمی‌شود)؛ با دلیل. */
    .post("/entries/:id/void", requirePerm("accounts.admin"), async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "ردیف پیدا نشد");
      const body = await parseBody(c, z.object({ reason: z.string().trim().min(3, "دلیل ابطال را بنویسید").max(300) }));
      const [e] = await db.select().from(accountEntries).where(eq(accountEntries.id, id));
      if (!e) fail(404, "ردیف پیدا نشد");
      if (e.voidedAt) fail(409, "این ردیف قبلاً باطل شده است");
      await db.update(accountEntries).set({ voidedAt: new Date(), voidedBy: c.var.user.id, voidReason: body.reason }).where(eq(accountEntries.id, id));
      await audit(db, { actorId: c.var.user.id, action: "void", entity: "account_entry", entityId: id, before: { amount: e.amount, type: e.type }, after: body });
      return c.json({ ok: true });
    })

    /* ---------- گفتگو ---------- */
    .get("/:supplierId/comments", requirePerm("accounts.view"), async (c) => {
      const s = await supplierOr404(c.req.param("supplierId"));
      const { loadComments } = await import("../accounts/service");
      return c.json(await loadComments(db, s.id));
    })

    .post("/:supplierId/comments", requirePerm("accounts.manage"), async (c) => {
      const s = await supplierOr404(c.req.param("supplierId"));
      const body = await parseBody(c, z.object({ body: z.string().trim().min(1, "متن را بنویسید").max(1000), facilityId: z.string().refine(isUuid).nullable().optional(), entryId: z.string().refine(isUuid).nullable().optional(), isPublic: z.boolean().optional() }));
      const [row] = await db.insert(accountComments).values({ supplierId: s.id, facilityId: body.facilityId ?? null, entryId: body.entryId ?? null, author: "staff", userId: c.var.user.id, authorName: c.var.user.name, body: body.body, isPublic: body.isPublic ?? false }).returning({ id: accountComments.id });
      await audit(db, { actorId: c.var.user.id, action: "comment", entity: "account", entityId: s.id, after: { public: body.isPublic ?? false } });
      return c.json({ id: row.id }, 201);
    })

    .post("/comments/:id/resolve", requirePerm("accounts.manage"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "پیام پیدا نشد");
      const r = await db.update(accountComments).set({ resolvedAt: new Date() }).where(eq(accountComments.id, id)).returning({ id: accountComments.id });
      if (!r.length) fail(404, "پیام پیدا نشد");
      return c.json({ ok: true });
    })

    /* ---------- لینک اشتراک ---------- */
    .get("/:supplierId/links", requirePerm("accounts.admin"), async (c) => {
      const s = await supplierOr404(c.req.param("supplierId"));
      const rows = await db.select().from(accountShareLinks).where(eq(accountShareLinks.supplierId, s.id)).orderBy(desc(accountShareLinks.createdAt));
      return c.json(rows.map((l) => ({ id: l.id, label: l.label, expiresAt: l.expiresAt?.toISOString() ?? null, revoked: !!l.revokedAt, lastViewedAt: l.lastViewedAt?.toISOString() ?? null, views: l.views, createdAt: l.createdAt.toISOString() })));
    })

    .post("/:supplierId/links", requirePerm("accounts.admin"), async (c) => {
      const s = await supplierOr404(c.req.param("supplierId"));
      const body = await parseBody(c, z.object({ label: z.string().trim().max(60).optional(), expiresInDays: z.number().int().min(1).max(365).nullable().optional() }));
      const token = randomBytes(24).toString("base64url");
      const days = body.expiresInDays === undefined ? 30 : body.expiresInDays;
      const [row] = await db.insert(accountShareLinks).values({
        supplierId: s.id, tokenHash: hashToken(token), label: body.label ?? "", expiresAt: days ? new Date(Date.now() + days * 86_400_000) : null, createdBy: c.var.user.id,
      }).returning({ id: accountShareLinks.id });
      await audit(db, { actorId: c.var.user.id, action: "create_link", entity: "account", entityId: s.id, after: { linkId: row.id, label: body.label, days } });
      const base = String(await readSetting(db, "app.publicUrl") ?? "").replace(/\/+$/, "");
      // توکن فقط همین یک بار نمایش داده می‌شود
      return c.json({ id: row.id, token, path: `/p/${token}`, url: base ? `${base}/p/${token}` : null }, 201);
    })

    .delete("/links/:id", requirePerm("accounts.admin"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "لینک پیدا نشد");
      const r = await db.update(accountShareLinks).set({ revokedAt: new Date() }).where(eq(accountShareLinks.id, id)).returning({ id: accountShareLinks.id });
      if (!r.length) fail(404, "لینک پیدا نشد");
      await audit(db, { actorId: c.var.user.id, action: "revoke_link", entity: "account", entityId: String(id) });
      return c.json({ ok: true });
    });
}

export { hashToken };
