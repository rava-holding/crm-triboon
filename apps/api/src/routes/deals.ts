import { leadScope, visibleLead } from "../auth/request-scope";
import { Hono } from "hono";
import { linkDealProducts } from "../catalog/tagging";
import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import {
  CREDIT_KINDS, DEAL_LINE_KINDS, periodOfIso, type DealDto, type DealLineKind, type PendingDealDto,
} from "@triboon/shared";
import { toIso } from "../lib/time";
import type { Db } from "../db/client";
import {
  barterLists, creditLedger, dealLines, deals, leads, organizations, settlements, suppliers, users,
} from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { intParam, isUuid } from "../lib/validate";
import { requireAuth, requirePerm } from "../auth/middleware";
import { reconcileAdjustments, syncDealEntries } from "../commissions/service";
import { recordLeadEvents } from "../lib/lead-events";

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ نامعتبر است").refine((s) => !Number.isNaN(Date.parse(s)), "تاریخ نامعتبر است");
const money = z.number().int("مبلغ باید عدد صحیح تومان باشد").positive("مبلغ باید مثبت باشد").max(1e13);

const LineBody = z.object({
  kind: z.enum(DEAL_LINE_KINDS),
  amount: money,
  providerOrgId: z.number().int().positive().nullable().optional(),
  barterListId: z.number().int().positive().nullable().optional(),
  listKind: z.enum(["reportage", "backlink"]).nullable().optional(),
});

const DealFields = {
  dealDate: isoDay,
  leadId: z.string().refine(isUuid, "شناسهٔ سرنخ نامعتبر است").nullable().optional(),
  recipientOrgIds: z.array(z.number().int().positive()).max(10).optional(),
  goods: z.string().trim().max(500).nullable().optional(),
  note: z.string().trim().max(2000).nullable().optional(),
  isAsset: z.boolean().optional(),
  cashPaidAmount: z.number().int().min(0).max(1e13).optional(),
  resoldTo: z.string().trim().max(200).nullable().optional(),
  usage: z.enum(["unknown", "used", "unused"]).optional(),
  lines: z.array(LineBody).min(1, "حداقل یک ردیف مبلغ لازم است").max(20),
};
const CreateBody = z.object({ supplierId: z.string().refine(isUuid, "شناسهٔ تأمین‌کننده نامعتبر است"), ...DealFields });
const UpdateBody = z.object(Object.fromEntries(Object.entries(DealFields).map(([k, v]) => [k, v.optional()])) as {
  [K in keyof typeof DealFields]: z.ZodOptional<(typeof DealFields)[K]>;
});

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** خطوط توافق را می‌نویسد و اعتبار «از لیست»/«شارژ پنل» را در دفتر ثبت می‌کند. */
async function writeLines(tx: Tx, deal: { id: string; supplierId: string; dealDate: string }, lines: z.infer<typeof LineBody>[], userId: string) {
  // لیست پیش‌فرضِ هر ردیف رسانه: لیست فعال همان نوع
  const active = new Map((await tx.select().from(barterLists).where(eq(barterLists.isActive, true))).map((l) => [l.kind, l.id]));
  await tx.insert(dealLines).values(lines.map((l) => ({
    dealId: deal.id, kind: l.kind, amount: l.amount, providerOrgId: l.providerOrgId ?? null,
    listKind: l.kind === "list_media" ? l.listKind ?? null : null,
    barterListId: l.kind === "list_media" ? l.barterListId ?? (l.listKind ? active.get(l.listKind) ?? null : null) : null,
  })));
  const grants = lines.filter((l) => (CREDIT_KINDS as readonly string[]).includes(l.kind));
  if (grants.length) {
    await tx.insert(creditLedger).values(grants.map((l) => ({
      supplierId: deal.supplierId, kind: l.kind as "list_media" | "yektanet_panel", entryType: "grant" as const,
      amount: l.amount, dealId: deal.id, occurredOn: deal.dealDate, createdBy: userId,
    })));
  }
}

/** شناسهٔ شرکت‌های گیرنده باید واقعی باشند (ستون آرایه کلید خارجی ندارد). */
async function assertOrgs(db: Db, ids: number[] | undefined) {
  const uniq = [...new Set(ids ?? [])];
  if (!uniq.length) return;
  const found = await db.select({ id: organizations.id }).from(organizations).where(inArray(organizations.id, uniq));
  if (found.length !== uniq.length) fail(400, "سازمان نامعتبر است", { recipientOrgIds: "نامعتبر" });
}

export async function loadDeals(db: Db, where: ReturnType<typeof and> | undefined, limit = 50, offset = 0): Promise<DealDto[]> {
  const rows = await db.select({
    d: deals, supplier: suppliers.name, specialist: users.name,
  }).from(deals)
    .innerJoin(suppliers, eq(suppliers.id, deals.supplierId))
    .leftJoin(users, eq(users.id, deals.specialistId))
    .where(where).orderBy(desc(deals.dealDate), desc(deals.createdAt)).limit(limit).offset(offset);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.d.id);
  const lines = await db.select().from(dealLines).where(inArray(dealLines.dealId, ids));
  const orgMap = new Map((await db.select({ id: organizations.id, name: organizations.name }).from(organizations)).map((o) => [o.id, o.name]));
  return rows.map(({ d, supplier, specialist }) => {
    const own = lines.filter((l) => l.dealId === d.id);
    return {
      id: d.id, supplierId: d.supplierId, supplierName: supplier, leadId: d.leadId,
      recipientOrgId: d.recipientOrgId, recipientOrg: d.recipientOrgId ? orgMap.get(d.recipientOrgId) ?? null : null, recipientOrgIds: d.recipientOrgIds, recipientOrgNames: d.recipientOrgIds.map((i) => orgMap.get(i)).filter((x): x is string => !!x), specialistId: d.specialistId, specialist,
      dealDate: d.dealDate, period: d.period, goods: d.goods, note: d.note, isAsset: d.isAsset,
      cashPaidAmount: d.cashPaidAmount, resoldTo: d.resoldTo, usage: d.usage, source: d.source,
      matchConfidence: d.matchConfidence, reviewed: !!d.reviewedAt,
      total: own.reduce((s, l) => s + l.amount, 0),
      lines: own.map((l) => ({ id: l.id, kind: l.kind as DealLineKind, amount: l.amount, providerOrgId: l.providerOrgId, barterListId: l.barterListId, listKind: l.listKind })),
    };
  });
}

export function ownDeals(user: AppEnv["Variables"]["user"]) {
  return user.role === "specialist" ? eq(deals.specialistId, user.id) : undefined;
}

export function dealRoutes(deps: AppDeps) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .use(requireAuth(deps))

    .get("/", requirePerm("deals.view"), async (c) => {
      const period = c.req.query("period");
      const supplierId = c.req.query("supplierId");
      const page = Math.max(1, intParam(c.req.query("page")) ?? 1);
      if (supplierId && !isUuid(supplierId)) fail(400, "شناسهٔ تأمین‌کننده نامعتبر است");
      const specialistId = c.var.user.role === "specialist" ? c.var.user.id : c.req.query("specialistId");
      if (specialistId && !isUuid(specialistId)) fail(400, "شناسهٔ کارشناس نامعتبر است");
      if (period && !/^\d{4}-\d{2}$/.test(period)) fail(400, "دوره باید مثل 1405-05 باشد");
      // جست‌وجو در نام یا دامنهٔ تأمین‌کننده
      const q = c.req.query("q")?.trim().slice(0, 80);
      const like = q ? `%${q.replace(/[%_\\]/g, "\\$&")}%` : null;
      const bySupplier = like ? sql`(select s.id from suppliers s where s.name ilike ${like} or s.domain ilike ${like})` : null;
      const where = and(period ? eq(deals.period, period) : undefined, supplierId ? eq(deals.supplierId, supplierId) : undefined, specialistId ? eq(deals.specialistId, specialistId) : undefined, bySupplier ? sql`${deals.supplierId} in ${bySupplier}` : undefined);
      const [{ n, amount }] = await db.execute<{ n: number; amount: string }>(sql`
        select count(*)::int n, coalesce(sum((select sum(amount) from deal_lines l where l.deal_id = d.id)), 0)::text amount
        from deals d where ${period ? sql`d.period = ${period}` : sql`true`} and ${supplierId ? sql`d.supplier_id = ${supplierId}` : sql`true`} and ${specialistId ? sql`d.specialist_id = ${specialistId}` : sql`true`}
          and ${bySupplier ? sql`d.supplier_id in ${bySupplier}` : sql`true`}`);
      // کارشناس‌هایی که توافق دارند، برای فیلتر صفحه (مالی به فهرست کاربران دسترسی ندارد)
      const specialists = c.var.user.role === "specialist" ? [] : await db.execute<{ id: string; name: string }>(sql`select distinct u.id, u.name from deals d join users u on u.id = d.specialist_id order by u.name`);
      return c.json({ total: n, totalAmount: Number(amount), page, specialists: specialists.map((u) => ({ id: u.id, name: u.name })), items: await loadDeals(db, where, 50, (page - 1) * 50) });
    })

    /** سرنخ‌های موفق‌شده که هنوز جزئیات توافقشان ثبت نشده است (صف «در انتظار ثبت جزئیات»). */
    .get("/pending", requirePerm("deals.view"), async (c) => {
      const rows = await db.execute<{
        lead_id: string; supplier_id: string; supplier_name: string; request_id: number; request_code: string; request_title: string;
        organization: string | null; owner_id: string | null; owner: string | null;
        won_estimated_amount: string | null; won_note: string | null; estimated_value: string | null; won_at: string | null;
      }>(sql`
        select l.id lead_id, l.supplier_id, s.name supplier_name, r.id request_id, r.code request_code, r.title request_title,
               o.name organization, l.owner_id, u.name owner,
               l.won_estimated_amount::text won_estimated_amount, l.won_note, r.estimated_value::text estimated_value,
               coalesce(
                 (select max(e.at) from lead_events e where e.lead_id = l.id and e.to_stage = 'won'),
                 l.created_at
               ) won_at
        from leads l
        join suppliers s on s.id = l.supplier_id
        join barter_requests r on r.id = l.request_id
        left join organizations o on o.id = r.organization_id
        left join users u on u.id = l.owner_id
        where l.stage = 'won' and ${leadScope(c.var.user)} and l.archived_at is null
          and ${c.var.user.role === "specialist" ? sql`l.owner_id = ${c.var.user.id}` : sql`true`}
          and not exists (select 1 from deals d where d.lead_id = l.id)
        order by won_at asc`);
      const out: PendingDealDto[] = rows.map((r) => ({
        leadId: r.lead_id,
        supplierId: r.supplier_id,
        supplierName: r.supplier_name,
        requestId: r.request_id,
        requestCode: r.request_code,
        requestTitle: r.request_title,
        organization: r.organization,
        ownerId: r.owner_id,
        owner: r.owner,
        wonAt: toIso(r.won_at),
        wonEstimatedAmount: r.won_estimated_amount ? Number(r.won_estimated_amount) : null,
        wonNote: r.won_note,
        estimatedValue: r.estimated_value ? Number(r.estimated_value) : null,
      }));
      return c.json(out);
    })

    /** توافق‌های واردشده که نامشان با تأمین‌کننده دقیق تطبیق نخورده و هنوز بازبینی نشده‌اند. */
    .get("/review", requirePerm("deals.view"), async (c) => {
      const where = and(ownDeals(c.var.user), eq(deals.source, "import"), inArray(deals.matchConfidence, ["name", "new"]), isNull(deals.reviewedAt));
      return c.json(await loadDeals(db, where, 200, 0));
    })

    /** تأیید تطبیق، یا انتقال توافق (و اعتبار ثبت‌شده‌اش) به تأمین‌کنندهٔ درست. */
    .post("/:id/review", requirePerm("deals.manage"), async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "توافق پیدا نشد");
      const body = await parseBody(c, z.object({ supplierId: z.string().refine(isUuid, "شناسهٔ تأمین‌کننده نامعتبر است").optional() }));
      const [deal] = await db.select().from(deals).where(and(eq(deals.id, id), ownDeals(c.var.user)));
      if (!deal) fail(404, "توافق پیدا نشد");
      if (body.supplierId) {
        const [s] = await db.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.id, body.supplierId));
        if (!s) fail(400, "تأمین‌کننده پیدا نشد", { supplierId: "نامعتبر" });
      }
      await db.transaction(async (tx) => {
        const moved = body.supplierId && body.supplierId !== deal.supplierId;
        if (moved) {
          await tx.update(deals).set({ supplierId: body.supplierId!, leadId: null }).where(eq(deals.id, id));
          await tx.update(creditLedger).set({ supplierId: body.supplierId! }).where(eq(creditLedger.dealId, id));
        }
        await tx.update(deals).set({ reviewedAt: new Date(), updatedAt: new Date() }).where(eq(deals.id, id));
        // تأمین‌کنندهٔ ساخته‌شده فقط برای همین توافق، بعد از انتقال خالی می‌ماند؛ پاکش می‌کنیم
        if (moved) {
          await tx.execute(sql`delete from suppliers s where s.id = ${deal.supplierId} and s.source = 'import'
            and not exists (select 1 from deals where supplier_id = s.id) and not exists (select 1 from leads where supplier_id = s.id)
            and not exists (select 1 from call_logs where supplier_id = s.id) and not exists (select 1 from contacts where supplier_id = s.id)
            and not exists (select 1 from credit_ledger where supplier_id = s.id) and not exists (select 1 from supplier_products where supplier_id = s.id)`);
        }
        await audit(tx, { actorId: c.var.user.id, action: "review", entity: "deal", entityId: id, before: { supplierId: deal.supplierId }, after: body });
      });
      const [after] = await loadDeals(db, and(eq(deals.id, id), ownDeals(c.var.user)));
      return c.json(after);
    })

    .get("/:id", requirePerm("deals.view"), async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "توافق پیدا نشد");
      const [deal] = await loadDeals(db, and(eq(deals.id, id), ownDeals(c.var.user)));
      if (!deal) fail(404, "توافق پیدا نشد");
      return c.json(deal);
    })

    .post("/", requirePerm("deals.manage"), async (c) => {
      const body = await parseBody(c, CreateBody);
      const me = c.var.user;
      await assertOrgs(db, body.recipientOrgIds);
      const [sup] = await db.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.id, body.supplierId));
      if (!sup) fail(400, "تأمین‌کننده پیدا نشد", { supplierId: "نامعتبر" });
      if (body.leadId) {
        const [lead] = await db.select({ supplierId: leads.supplierId, archivedAt: leads.archivedAt }).from(leads).where(and(eq(leads.id, body.leadId), visibleLead(me, leads.id)));
        if (!lead || lead.supplierId !== body.supplierId) fail(400, "سرنخ متعلق به این تأمین‌کننده نیست", { leadId: "نامعتبر" });
        if (lead.archivedAt) fail(409, "سرنخ از پایپ‌لاین خارج شده است");
      }
      const id = await db.transaction(async (tx) => {
        if (body.leadId) {
          const [lead] = await tx.select({ ownerId: leads.ownerId, stage: leads.stage, requestId: leads.requestId, archivedAt: leads.archivedAt, supplierId: leads.supplierId })
            .from(leads).where(and(eq(leads.id, body.leadId), visibleLead(me, leads.id))).for("update");
          if (!lead || lead.supplierId !== body.supplierId) fail(400, "سرنخ متعلق به این تأمین‌کننده نیست", { leadId: "نامعتبر" });
          if (me.role === "specialist" && lead.stage === "won" && lead.ownerId !== me.id) fail(403, "این سرنخ به کارشناس دیگری واگذار شده است");
          if (lead.archivedAt) fail(409, "سرنخ از پایپ‌لاین خارج شده است");
        }
        const [deal] = await tx.insert(deals).values({
          supplierId: body.supplierId, leadId: body.leadId ?? null, recipientOrgId: body.recipientOrgIds?.[0] ?? null, recipientOrgIds: [...new Set(body.recipientOrgIds ?? [])],
          specialistId: me.id, dealDate: body.dealDate, period: periodOfIso(body.dealDate),
          goods: body.goods ?? null, note: body.note ?? null, isAsset: body.isAsset ?? false,
          cashPaidAmount: body.cashPaidAmount ?? 0, resoldTo: body.resoldTo ?? null, usage: body.usage ?? "unknown",
          source: "manual", createdBy: me.id,
        }).returning({ id: deals.id, supplierId: deals.supplierId, dealDate: deals.dealDate });
        await writeLines(tx, deal, body.lines, me.id);
        await syncDealEntries(tx, deal.id);
        if (body.leadId) {
          const [prev] = await tx.select({ stage: leads.stage, requestId: leads.requestId }).from(leads).where(eq(leads.id, body.leadId));
          await tx.update(leads).set({ stage: "won", nextFollowUpAt: null, loseReason: null, loseNote: null }).where(eq(leads.id, body.leadId));
          if (prev) await recordLeadEvents(tx, [{ leadId: body.leadId, requestId: prev.requestId, type: "deal", fromStage: prev.stage, toStage: "won", actorId: me.id }]);
          // توافق = تأیید قطعی؛ محصولات نیاز خودکار به تأمین‌کننده وصل می‌شود
          if (prev) await linkDealProducts(tx, body.supplierId, prev.requestId);
        }
        await audit(tx, { actorId: me.id, action: "create", entity: "deal", entityId: deal.id, after: body });
        return deal.id;
      });
      const [created] = await loadDeals(db, and(eq(deals.id, id), ownDeals(c.var.user)));
      return c.json(created, 201);
    })

    /** حذف توافق با دلیل؛ فقط وقتی تسویهٔ ماهش بسته نشده. اعتبار ثبت‌شده و کمیسیون‌هایش هم حذف می‌شوند. */
    .delete("/:id", requirePerm("deals.delete"), async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "توافق پیدا نشد");
      const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3, "دلیل حذف را بنویسید").max(300) }));
      const [before] = await loadDeals(db, eq(deals.id, id));
      if (!before) fail(404, "توافق پیدا نشد");
      const [locked] = await db.select({ id: settlements.id }).from(settlements)
        .where(and(eq(settlements.period, before.period), eq(settlements.payeeId, before.specialistId ?? "00000000-0000-0000-0000-000000000000"), ne(settlements.status, "draft")));
      if (locked) fail(409, "تسویهٔ این ماه بسته شده؛ حذف ممکن نیست (برای اصلاح، توافق را ویرایش کنید)");
      const [row] = await db.select({ leadId: deals.leadId, specialistId: deals.specialistId }).from(deals).where(eq(deals.id, id));
      await db.transaction(async (tx) => {
        await tx.delete(creditLedger).where(eq(creditLedger.dealId, id));
        await tx.delete(deals).where(eq(deals.id, id));
        if (row?.leadId) {
          const [lead] = await tx.select({ stage: leads.stage, requestId: leads.requestId }).from(leads).where(eq(leads.id, row.leadId));
          const [other] = await tx.select({ id: deals.id }).from(deals).where(eq(deals.leadId, row.leadId)).limit(1);
          if (lead?.stage === "won" && !other) {
            await tx.update(leads).set({ stage: "negotiating" }).where(eq(leads.id, row.leadId));
            await recordLeadEvents(tx, [{ leadId: row.leadId, requestId: lead.requestId, type: "stage", fromStage: "won", toStage: "negotiating", actorId: c.var.user.id, note: `حذف توافق: ${reason}` }]);
          }
        }
        if (row?.specialistId) await reconcileAdjustments(tx, row.specialistId);
        await audit(tx, { actorId: c.var.user.id, action: "delete", entity: "deal", entityId: id, before, after: { reason } });
      });
      return c.json({ ok: true });
    })

    /** ویرایش توافق؛ تغییر تاریخ، دورهٔ تسویه را هم عوض می‌کند. با ارسال lines، خطوط و اعتبار ثبت‌شده بازنویسی می‌شوند. */
    .patch("/:id", requirePerm("deals.manage"), async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "توافق پیدا نشد");
      const body = await parseBody(c, UpdateBody);
      await assertOrgs(db, body.recipientOrgIds);
      const [before] = await loadDeals(db, and(eq(deals.id, id), ownDeals(c.var.user)));
      if (!before) fail(404, "توافق پیدا نشد");
      await db.transaction(async (tx) => {
        await tx.update(deals).set({
          ...(body.dealDate ? { dealDate: body.dealDate, period: periodOfIso(body.dealDate) } : {}),
          ...(body.recipientOrgIds !== undefined ? { recipientOrgIds: [...new Set(body.recipientOrgIds)], recipientOrgId: body.recipientOrgIds[0] ?? null } : {}),
          ...(body.goods !== undefined ? { goods: body.goods } : {}),
          ...(body.note !== undefined ? { note: body.note } : {}),
          ...(body.isAsset !== undefined ? { isAsset: body.isAsset } : {}),
          ...(body.cashPaidAmount !== undefined ? { cashPaidAmount: body.cashPaidAmount } : {}),
          ...(body.resoldTo !== undefined ? { resoldTo: body.resoldTo } : {}),
          ...(body.usage !== undefined ? { usage: body.usage } : {}),
          updatedAt: new Date(),
        }).where(eq(deals.id, id));
        const date = body.dealDate ?? before.dealDate;
        if (body.lines) {
          await tx.delete(dealLines).where(eq(dealLines.dealId, id));
          await tx.delete(creditLedger).where(and(eq(creditLedger.dealId, id), eq(creditLedger.entryType, "grant")));
          await writeLines(tx, { id, supplierId: before.supplierId, dealDate: date }, body.lines, c.var.user.id);
        } else if (body.dealDate) {
          await tx.update(creditLedger).set({ occurredOn: date }).where(and(eq(creditLedger.dealId, id), eq(creditLedger.entryType, "grant")));
        }
        await syncDealEntries(tx, id);
        await audit(tx, { actorId: c.var.user.id, action: "update", entity: "deal", entityId: id, before, after: body });
      });
      const [after] = await loadDeals(db, and(eq(deals.id, id), ownDeals(c.var.user)));
      return c.json(after);
    });
}

