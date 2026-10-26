import { Hono } from "hono";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { OUTCOME_LABELS, STAGES, can, PURPOSES, REQUEST_STATUSES, type CallOutcome, type CandidateDto, type LeadCardDto, type Purpose, type RequestDetailDto, type RequestItemDto, type RequestStatus, type StageId, type TimelineItemDto } from "@triboon/shared";
import { barterRequests, categories, leads, organizations, products, users } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { recordLeadEvents } from "../lib/lead-events";
import { intParam, isUuid } from "../lib/validate";
import { toIso } from "../lib/time";
import { requireAuth, requirePerm } from "../auth/middleware";

const CreateBody = z.object({
  title: z.string().trim().min(2, "عنوان نیاز را وارد کنید").max(200),
  purpose: z.enum(PURPOSES).optional(),
  productId: z.number().int().positive().nullable().optional(),
  categoryId: z.number().int().positive().nullable().optional(),
  quantity: z.string().trim().max(100).nullable().optional(),
  estimatedValue: z.number().int().positive().max(1e13).nullable().optional(),
  organizationId: z.number().int().positive().nullable().optional(),
});
const AddLeadsBody = z.object({ supplierIds: z.array(z.string().uuid("شناسه نامعتبر است")).min(1, "حداقل یک تأمین‌کننده انتخاب کنید").max(50) });

export type ReqRow = {
  assignee_id: string | null; assignee: string | null; assigned_at: string | null; assigned_by: string | null; status: RequestStatus;
  id: number; code: string; title: string; organization_id: number | null; organization: string | null; purpose: Purpose;
  product: string | null; category: string | null; quantity: string | null; estimated_value: string | null; created_at: string;
  total: number; active: number; won: number; lost: number;
};

export const REQUEST_SELECT = sql`
  select r.assignee_id, ua.name assignee, r.assigned_at, r.assigned_by, r.status, r.id, r.code, r.title, r.organization_id, o.name organization, r.purpose, p.name product,
         coalesce(c.name, pc.name) category, r.quantity, r.estimated_value::text, r.created_at,
         (select count(*)::int from leads l where l.request_id = r.id) total,
         (select count(*)::int from leads l where l.request_id = r.id and l.stage not in ('won','lost')) active,
         (select count(*)::int from leads l where l.request_id = r.id and l.stage = 'won') won,
         (select count(*)::int from leads l where l.request_id = r.id and l.stage = 'lost') lost
  from barter_requests r
  left join organizations o on o.id = r.organization_id
  left join users ua on ua.id = r.assignee_id
  left join products p on p.id = r.product_id
  left join categories c on c.id = r.category_id
  left join categories pc on pc.id = p.category_id`;

export const toRequestItem = (r: ReqRow): RequestItemDto => ({
  assigneeId: r.assignee_id, assignee: r.assignee, assignedAt: toIso(r.assigned_at), assignedById: r.assigned_by, status: r.status,
  id: r.id, code: r.code, title: r.title, organizationId: r.organization_id, organization: r.organization, purpose: r.purpose,
  product: r.product, category: r.category, quantity: r.quantity, estimatedValue: r.estimated_value ? Number(r.estimated_value) : null,
  createdAt: toIso(r.created_at)!, leads: { total: r.total, active: r.active, won: r.won, lost: r.lost },
});

export type LeadRow = {
  id: string; stage: StageId; supplier_id: string; supplier: string; domain: string | null; request_id: number; request_code: string;
  request_title: string; organization: string | null; owner_id: string | null; owner: string | null; next_follow_up_at: string | null;
  calls: number; last_call_at: string | null; estimated_value: string | null; lose_reason: string | null;
};
export const LEAD_SELECT = sql`
  select l.id, l.stage, s.id supplier_id, s.name supplier, s.domain, r.id request_id, r.code request_code, r.title request_title,
         o.name organization, l.owner_id, u.name owner, l.next_follow_up_at, l.lose_reason, r.estimated_value::text,
         (select count(*)::int from call_logs cl where cl.lead_id = l.id) calls,
         (select max(called_at) from call_logs cl where cl.supplier_id = s.id) last_call_at
  from leads l
  join suppliers s on s.id = l.supplier_id
  join barter_requests r on r.id = l.request_id
  left join organizations o on o.id = r.organization_id
  left join users u on u.id = l.owner_id`;
export const toLeadCard = (r: LeadRow): LeadCardDto => ({
  id: r.id, stage: r.stage, supplierId: r.supplier_id, supplierName: r.supplier, domain: r.domain,
  requestId: r.request_id, requestCode: r.request_code, requestTitle: r.request_title, organization: r.organization,
  ownerId: r.owner_id, owner: r.owner, nextFollowUpAt: toIso(r.next_follow_up_at), calls: r.calls, lastCallAt: toIso(r.last_call_at),
  estimatedValue: r.estimated_value ? Number(r.estimated_value) : null, loseReason: r.lose_reason,
});

/** مقصد اساین باید کاربر فعالی با نقش عملیاتی باشد. */
export async function assertAssignable(db: AppDeps["db"], userId: string) {
  const [u] = await db.select({ role: users.role, active: users.isActive }).from(users).where(eq(users.id, userId));
  if (!u || !u.active || !["admin", "manager", "specialist"].includes(u.role)) fail(400, "کارشناس انتخاب‌شده فعال نیست یا نقش عملیاتی ندارد", { assigneeId: "نامعتبر" });
}

export function requestRoutes(deps: AppDeps) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .use(requireAuth(deps), requirePerm("requests.create"))

    /** فهرست نیازها؛ شرکت‌های گروه فقط نیازهای سازمان خودشان را می‌بینند. */
    .get("/", async (c) => {
      const me = c.var.user;
      const seeAll = can(me.role, "pipeline.work");
      const orgFilter = seeAll ? intParam(c.req.query("orgId")) : me.organizationId ?? -1;
      const q = c.req.query("q")?.trim();
      const conds = [orgFilter ? sql`r.organization_id = ${orgFilter}` : sql`true`];
      const assignee = c.req.query("assignee");
      if (assignee === "me") conds.push(sql`r.assignee_id = ${me.id}`);
      else if (assignee === "unassigned") conds.push(sql`r.assignee_id is null and r.status not in ('done','cancelled')`);
      else if (assignee && isUuid(assignee)) conds.push(sql`r.assignee_id = ${assignee}`);
      const status = c.req.query("status");
      if (status && (REQUEST_STATUSES as readonly string[]).includes(status)) conds.push(sql`r.status = ${status}`);
      if (q) conds.push(sql`(r.title ilike ${`%${q.replace(/[%_\\]/g, "\\$&")}%`} or r.code ilike ${`%${q.replace(/[%_\\]/g, "\\$&")}%`})`);
      const rows = await db.execute<ReqRow>(sql`${REQUEST_SELECT} where ${sql.join(conds, sql` and `)} order by r.id desc limit 200`);
      return c.json(rows.map(toRequestItem));
    })

    /** کارشناسانی که می‌توان نیاز یا سرنخ را به آن‌ها اساین کرد. */
    .get("/assignees", requirePerm("pipeline.work"), async (c) => {
      const rows = await db.select({ id: users.id, name: users.name, role: users.role }).from(users)
        .where(and(eq(users.isActive, true), inArray(users.role, ["admin", "manager", "specialist"]))).orderBy(users.name);
      return c.json(rows);
    })

    .get("/:id", async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "نیاز پیدا نشد");
      const me = c.var.user;
      const [row] = await db.execute<ReqRow>(sql`${REQUEST_SELECT} where r.id = ${id}`);
      if (!row || (!can(me.role, "pipeline.work") && row.organization_id !== me.organizationId)) fail(404, "نیاز پیدا نشد");
      let leadCards: LeadCardDto[] | null = null;
      if (can(me.role, "pipeline.work")) {
        const rows = await db.execute<LeadRow>(sql`${LEAD_SELECT} where l.request_id = ${id} order by l.created_at desc`);
        leadCards = rows.map(toLeadCard);
      }
      const detail: RequestDetailDto = { ...toRequestItem(row), leadCards };
      return c.json(detail);
    })

    .post("/", requirePerm("requests.create"), async (c) => {
      const body = await parseBody(c, CreateBody);
      const me = c.var.user;
      // شرکت گروه همیشه برای سازمان خودش ثبت می‌کند
      const organizationId = can(me.role, "pipeline.work") ? body.organizationId ?? null : me.organizationId;
      if (!can(me.role, "pipeline.work") && !organizationId) fail(400, "حساب شما به سازمانی متصل نیست");
      if (organizationId) {
        const [o] = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.id, organizationId));
        if (!o) fail(400, "سازمان نامعتبر است", { organizationId: "نامعتبر" });
      }
      if (body.productId) {
        const [p] = await db.select({ id: products.id }).from(products).where(eq(products.id, body.productId));
        if (!p) fail(400, "محصول نامعتبر است", { productId: "نامعتبر" });
      }
      if (body.categoryId) {
        const [ct] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, body.categoryId));
        if (!ct) fail(400, "دسته نامعتبر است", { categoryId: "نامعتبر" });
      }
      const purpose = body.purpose ?? "unknown";
      if (body.productId) {
        // یک نیاز برای هر (سازمان، هدف، محصول)؛ تکراری را برنگردانیم تا لید دوباره‌کاری نشود
        const [dup] = await db.select({ id: barterRequests.id, code: barterRequests.code }).from(barterRequests).where(sql`
          ${barterRequests.productId} = ${body.productId} and ${barterRequests.purpose} = ${purpose}
          and ${barterRequests.organizationId} is not distinct from ${organizationId}`);
        if (dup) fail(409, `نیاز مشابهی با کد ${dup.code} از قبل ثبت شده است`, { title: String(dup.id) });
      }
      const created = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(7001)`);
        const [{ next }] = await tx.execute<{ next: number }>(sql`select coalesce(max(substring(code from 5)::int), 1000) + 1 as next from barter_requests where code ~ '^BTR-[0-9]+$'`);
        const [row] = await tx.insert(barterRequests).values({
          code: `BTR-${next}`, organizationId, purpose, title: body.title, productId: body.productId ?? null, categoryId: body.categoryId ?? null,
          quantity: body.quantity || null, estimatedValue: body.estimatedValue ?? null, source: "manual", createdBy: me.id,
          // کارشناسی که نیاز را ثبت می‌کند خودش مسئولش است؛ نیاز شرکت‌های گروه و مدیر را مدیر اساین می‌کند
          ...(me.role === "specialist" ? { assigneeId: me.id, assignedBy: me.id, assignedAt: new Date() } : {}),
        }).returning({ id: barterRequests.id });
        await audit(tx, { actorId: me.id, action: "create", entity: "request", entityId: String(row.id), after: body });
        return row;
      });
      const [row] = await db.execute<ReqRow>(sql`${REQUEST_SELECT} where r.id = ${created.id}`);
      return c.json(toRequestItem(row), 201);
    })

    /** تغییر وضعیت یا مسئول نیاز (فقط مدیر). */
    .patch("/:id", requirePerm("requests.assign"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "نیاز پیدا نشد");
      const body = await parseBody(c, z.object({ status: z.enum(REQUEST_STATUSES).optional(), assigneeId: z.string().refine(isUuid, "شناسهٔ کارشناس نامعتبر است").nullable().optional() }));
      const [before] = await db.select().from(barterRequests).where(eq(barterRequests.id, id));
      if (!before) fail(404, "نیاز پیدا نشد");
      if (body.assigneeId) await assertAssignable(db, body.assigneeId);
      const patch: Partial<typeof barterRequests.$inferInsert> = {};
      if (body.status) patch.status = body.status;
      if (body.assigneeId !== undefined && body.assigneeId !== before.assigneeId) Object.assign(patch, { assigneeId: body.assigneeId, assignedBy: c.var.user.id, assignedAt: new Date() });
      if (Object.keys(patch).length) await db.update(barterRequests).set(patch).where(eq(barterRequests.id, id));
      await audit(db, { actorId: c.var.user.id, action: "update", entity: "request", entityId: String(id), before: { status: before.status, assigneeId: before.assigneeId }, after: body });
      return c.json({ ok: true });
    })

    /** اساین نیاز به یک نفر؛ با cascadeLeads سرنخ‌های باز همین نیاز هم به او منتقل می‌شوند. */
    .post("/:id/assign", requirePerm("requests.assign"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "نیاز پیدا نشد");
      const body = await parseBody(c, z.object({ assigneeId: z.string().refine(isUuid, "شناسهٔ کارشناس نامعتبر است"), cascadeLeads: z.boolean().optional() }));
      const [req] = await db.select().from(barterRequests).where(eq(barterRequests.id, id));
      if (!req) fail(404, "نیاز پیدا نشد");
      await assertAssignable(db, body.assigneeId);
      const moved = await db.transaction(async (tx) => {
        await tx.update(barterRequests).set({
          assigneeId: body.assigneeId, assignedBy: c.var.user.id, assignedAt: new Date(), ...(req.status === "open" ? { status: "in_progress" as const } : {}),
        }).where(eq(barterRequests.id, id));
        let n = 0;
        if (body.cascadeLeads) {
          const open = await tx.select({ id: leads.id, ownerId: leads.ownerId }).from(leads)
            .where(and(eq(leads.requestId, id), sql`${leads.stage} not in ('won','lost')`, sql`${leads.ownerId} is distinct from ${body.assigneeId}`));
          if (open.length) {
            await tx.update(leads).set({ ownerId: body.assigneeId }).where(inArray(leads.id, open.map((l) => l.id)));
            await recordLeadEvents(tx, open.map((l) => ({ leadId: l.id, requestId: id, type: "owner" as const, fromOwner: l.ownerId, toOwner: body.assigneeId, actorId: c.var.user.id })));
            n = open.length;
          }
        }
        await audit(tx, { actorId: c.var.user.id, action: "assign", entity: "request", entityId: String(id), before: { assigneeId: req.assigneeId }, after: { ...body, leadsMoved: n } });
        return n;
      });
      return c.json({ ok: true, leadsMoved: moved });
    })

    /** تایم‌لاین نیاز: رویدادهای سرنخ‌ها و تماس‌ها، تازه‌ترین اول. */
    .get("/:id/timeline", requirePerm("pipeline.work"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "نیاز پیدا نشد");
      const rows = await db.execute<{ at: string; kind: "event" | "call"; type: string; from_stage: string | null; to_stage: string | null; from_owner: string | null; to_owner: string | null; outcome: string | null; note: string | null; by: string | null; via: string | null; lead_id: string | null; supplier: string | null }>(sql`
        select * from (
          select e.at, 'event' kind, e.type, e.from_stage, e.to_stage, fo.name from_owner, tu.name to_owner, null::text outcome, e.note, a.name "by", e.via, e.lead_id::text, s.name supplier
          from lead_events e join leads l on l.id = e.lead_id join suppliers s on s.id = l.supplier_id
          left join users a on a.id = e.actor_id left join users fo on fo.id = e.from_owner left join users tu on tu.id = e.to_owner
          where e.request_id = ${id}
          union all
          select cl.called_at, 'call', 'call', null, null, null, null, cl.outcome::text, cl.note, u.name, 'web', cl.lead_id::text, s.name
          from call_logs cl join leads l on l.id = cl.lead_id join suppliers s on s.id = cl.supplier_id left join users u on u.id = cl.user_id
          where l.request_id = ${id} and cl.called_at is not null and cl.source = 'manual'
        ) t order by at desc limit 200`);
      const stageTitle = (s: string | null) => (s ? STAGES.find((x) => x.id === s)?.title ?? s : "—");
      const items: TimelineItemDto[] = rows.map((r) => ({
        at: toIso(r.at)!, kind: r.kind, by: r.by, via: r.via, leadId: r.lead_id, supplier: r.supplier,
        text: r.kind === "call" ? `تماس: ${OUTCOME_LABELS[r.outcome as CallOutcome] ?? r.outcome}${r.note ? ` — ${r.note}` : ""}`
          : r.type === "created" ? `به پایپ‌لاین اضافه شد${r.to_owner ? ` (مسئول: ${r.to_owner})` : ""}`
          : r.type === "stage" ? `مرحله: ${stageTitle(r.from_stage)} ← ${stageTitle(r.to_stage)}${r.note ? ` — ${r.note}` : ""}`
          : r.type === "owner" ? `مسئول: ${r.from_owner ?? "—"} ← ${r.to_owner ?? "—"}`
          : r.type === "deal" ? "توافق ثبت شد" : r.type,
      }));
      return c.json(items);
    })

    /** کاندیدهای کشف: امتیاز از داده‌های واقعی (تطابق محصول ۴۰، نرخ پاسخ ۳۰، سابقهٔ توافق ۲۰، حضور در لیست فعال ۱۰). */
    .get("/:id/candidates", requirePerm("pipeline.work"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "نیاز پیدا نشد");
      const [req] = await db.select().from(barterRequests).where(eq(barterRequests.id, id));
      if (!req) fail(404, "نیاز پیدا نشد");
      const q = c.req.query("q")?.trim();
      const like = q ? `%${q.replace(/[%_\\]/g, "\\$&")}%` : null;
      type Row = { id: string; name: string; domain: string | null; calls: number; answered: number; deals: number; partner: boolean; in_list: boolean; exact: boolean; cat: boolean; products: string[] };
      const rows = await db.execute<Row>(sql`
        with req as (select r.product_id, coalesce(r.category_id, p.category_id) category_id from barter_requests r left join products p on p.id = r.product_id where r.id = ${id}),
        active_items as (select i.domain from barter_list_items i join barter_lists bl on bl.id = i.list_id where bl.is_active)
        select s.id, s.name, s.domain,
          (select count(*)::int from call_logs cl where cl.supplier_id = s.id) calls,
          (select count(*)::int from call_logs cl where cl.supplier_id = s.id and cl.outcome not in ('no_answer','unreachable','unknown')) answered,
          (select count(*)::int from deals d where d.supplier_id = s.id) deals,
          (s.partner_info is not null) partner,
          (s.domain is not null and exists (select 1 from active_items a where a.domain = s.domain)) in_list,
          exists (select 1 from supplier_products sp, req where sp.supplier_id = s.id and sp.product_id = req.product_id) exact,
          exists (select 1 from supplier_products sp join products p on p.id = sp.product_id, req where sp.supplier_id = s.id and p.category_id = req.category_id) cat,
          coalesce((select array_agg(p.name order by p.name) from supplier_products sp join products p on p.id = sp.product_id where sp.supplier_id = s.id), '{}') products
        from suppliers s
        where not s.do_not_contact
          and not exists (select 1 from leads l where l.request_id = ${id} and l.supplier_id = s.id)
          ${like ? sql`and (s.name ilike ${like} or s.domain ilike ${like})` : sql``}
          and ${like ? sql`true` : sql`(exists (select 1 from supplier_products sp, req where sp.supplier_id = s.id and (sp.product_id = req.product_id)) or exists (select 1 from supplier_products sp join products p on p.id = sp.product_id, req where sp.supplier_id = s.id and p.category_id = req.category_id) or (select product_id is null and category_id is null from req))`}
      `);
      const out: CandidateDto[] = rows.map((r) => {
        const match = r.exact ? 40 : r.cat ? 24 : 0;
        const answer = r.calls > 0 ? Math.round((30 * r.answered) / r.calls) : 10;
        const history = r.deals >= 2 ? 20 : r.deals === 1 ? 14 : r.partner ? 10 : 0;
        const list = r.in_list ? 10 : 0;
        return {
          supplierId: r.id, name: r.name, domain: r.domain, calls: r.calls, answered: r.answered, deals: r.deals, inList: r.in_list, products: r.products,
          score: match + answer + history + list,
          breakdown: [
            { label: r.exact ? "تطابق دقیق محصول" : r.cat ? "تطابق هم‌دسته" : "تطابق محصول", value: match, max: 40 },
            { label: r.calls ? `نرخ پاسخ (${r.answered} از ${r.calls} تماس)` : "نرخ پاسخ (تماسی نیست)", value: answer, max: 30 },
            { label: "سابقهٔ توافق", value: history, max: 20 },
            { label: "در لیست تهاتر فعال", value: list, max: 10 },
          ],
        };
      }).sort((a, b) => b.score - a.score || b.calls - a.calls).slice(0, 60);
      return c.json(out);
    })

    /** افزودن تأمین‌کننده‌ها به پایپ‌لاین این نیاز (مرحلهٔ «جدید»، کارشناس = کاربر جاری). */
    .post("/:id/leads", requirePerm("pipeline.work"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "نیاز پیدا نشد");
      const body = await parseBody(c, AddLeadsBody);
      const [req] = await db.select({ id: barterRequests.id }).from(barterRequests).where(eq(barterRequests.id, id));
      if (!req) fail(404, "نیاز پیدا نشد");
      const [reqRow] = await db.select({ assigneeId: barterRequests.assigneeId, status: barterRequests.status }).from(barterRequests).where(eq(barterRequests.id, id));
      // سرنخ تازه به مسئول نیاز می‌رسد؛ اگر نیاز اساین نشده، به کسی که اضافه می‌کند
      const ownerId = reqRow?.assigneeId ?? c.var.user.id;
      const added = await db.insert(leads).values(body.supplierIds.map((supplierId) => ({
        requestId: id, supplierId, ownerId, stage: "new" as const,
      }))).onConflictDoNothing().returning({ id: leads.id });
      await recordLeadEvents(db, added.map((l) => ({ leadId: l.id, requestId: id, type: "created" as const, toStage: "new", toOwner: ownerId, actorId: c.var.user.id })));
      if (added.length && reqRow?.status === "open") await db.update(barterRequests).set({ status: "in_progress" }).where(eq(barterRequests.id, id));
      await audit(db, { actorId: c.var.user.id, action: "add_leads", entity: "request", entityId: String(id), after: { count: added.length } });
      return c.json({ added: added.length, skipped: body.supplierIds.length - added.length }, 201);
    });
}

