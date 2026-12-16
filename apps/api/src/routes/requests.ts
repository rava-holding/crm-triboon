import { guardRequest, requestScope, leadScope } from "../auth/request-scope";
import { Hono } from "hono";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { OUTCOME_LABELS, REQUEST_STATUS_LABELS, stageById, can, PRIORITIES, REQUEST_KINDS, REQUEST_STATUSES, type CallOutcome, type CandidateDto, type LeadCardDto, type MeetingStatus, type Priority, type Purpose, type RequestDetailDto, type RequestItemDto, type RequestKind, type RequestStatus, type StageId, type TimelineItemDto } from "@triboon/shared";
import { HTTPException } from "hono/http-exception";
import { bodyLimit } from "hono/body-limit";
import { auditLog, barterRequests, categories, leads, organizations, requestAttachments, requestProducts, requestPurposes, suppliers, users } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { recordLeadEvents } from "../lib/lead-events";
import { ensureActiveLead } from "../lib/lead-pipeline";
import { intParam, isUuid } from "../lib/validate";
import { toIso } from "../lib/time";
import { requireAuth, requirePerm } from "../auth/middleware";
import { ATTACH_MAX, cleanFilename, fileResponse, sniffMime } from "../lib/files";
import { sanitizeConfig, scoreCandidate, type ScoringConfig } from "@triboon/shared";
import { loadProfile } from "../scoring/profiles";
import { reqCte, supplierFacts, withTextMatch } from "../scoring/facts";
import { loadNeed } from "../scoring/need";
import { suggestFromLeads } from "../catalog/tagging";
import { resolveProductIds } from "./suppliers";
import { MAX_QUERIES, cleanQueries } from "../discovery/queries";
import { findOrCreateCategory, validateNewCategoryInput } from "../catalog/category-resolve";

/** فقط http/https؛ از javascript: و data: جلوگیری می‌شود. */
const LinkItem = z.object({
  url: z.string().trim().max(500).url("لینک نامعتبر است").refine((u) => /^https?:\/\//i.test(u), "فقط لینک http یا https"),
  title: z.string().trim().max(100).nullable().optional(),
});
const Extras = {
  priority: z.enum(PRIORITIES).optional(),
  kind: z.enum(REQUEST_KINDS).nullable().optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "تاریخ نامعتبر است").refine((d) => !Number.isNaN(Date.parse(d)), "تاریخ نامعتبر است").nullable().optional(),
};
/** محصولات نیاز: productIds (تا ۱۰ مورد)؛ productId قدیمی (فرم و MCP قدیم) هم پذیرفته و به اولین محصول تبدیل می‌شود. */
const ProductFields = {
  productId: z.number().int().positive().nullable().optional(),
  productIds: z.array(z.number().int().positive()).max(10, "حداکثر ۱۰ محصول").optional(),
  /** نام محصول (MCP)؛ نامِ ناموجود محصول تازه می‌سازد */
  productNames: z.array(z.string().trim().min(2).max(80)).max(10).optional(),
};
/** undefined = دست‌نخورده؛ [] = پاک‌شدن. اولین شناسه = محصول اصلی. */
async function wantedProducts(db: AppDeps["db"], b: { productId?: number | null; productIds?: number[]; productNames?: string[] }, actorId: string): Promise<number[] | undefined> {
  if (b.productIds === undefined && b.productId === undefined && b.productNames === undefined) return undefined;
  const ids = b.productIds ?? (b.productId ? [b.productId] : []);
  const out = await db.transaction((tx) => resolveProductIds(tx, { productIds: ids, productNames: b.productNames }, actorId));
  if ((out?.length ?? 0) > 10) fail(400, "حداکثر ۱۰ محصول", { productIds: "حداکثر ۱۰" });
  return out ?? [];
}
type DbConn = AppDeps["db"] | Parameters<Parameters<AppDeps["db"]["transaction"]>[0]>[0];
/** محصولات نیاز را جایگزین می‌کند و product_id (محصول اصلی) را اولین می‌گذارد. */
async function setRequestProducts(db: DbConn, requestId: number, ids: number[]) {
  await db.delete(requestProducts).where(eq(requestProducts.requestId, requestId));
  if (ids.length) await db.insert(requestProducts).values(ids.map((productId) => ({ requestId, productId })));
  await db.update(barterRequests).set({ productId: ids[0] ?? null }).where(eq(barterRequests.id, requestId));
}

const DetailsBody = z.object({
  ...Extras,
  title: z.string().trim().min(2, "عنوان نیاز را وارد کنید").max(200).optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  links: z.array(LinkItem).max(10).optional(),
  ...ProductFields,
  categoryId: z.number().int().positive().nullable().optional(),
  quantity: z.string().trim().max(100).nullable().optional(),
  estimatedValue: z.number().int().positive().max(1e13).nullable().optional(),
  organizationId: z.number().int().positive().nullable().optional(),
  searchQueries: z.array(z.string().trim().max(120)).max(MAX_QUERIES).optional(),
  newCategory: z.object({
    name: z.string().trim().min(2, "نام دسته را وارد کنید").max(60),
    parentId: z.number().int().positive().nullable().optional(),
  }).optional(),
});
const CreateBody = z.object({
  ...Extras,
  title: z.string().trim().min(2, "عنوان نیاز را وارد کنید").max(200),
  purpose: z.string().trim().min(1).max(40).optional(),
  ...ProductFields,
  categoryId: z.number().int().positive().nullable().optional(),
  quantity: z.string().trim().max(100).nullable().optional(),
  estimatedValue: z.number().int().positive().max(1e13).nullable().optional(),
  organizationId: z.number().int().positive().nullable().optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  links: z.array(LinkItem).max(10).optional(),
  searchQueries: z.array(z.string().trim().max(120)).max(MAX_QUERIES).optional(),
  /** با وجود نیاز مشابه، باز هم ثبت شود */
  allowDuplicate: z.boolean().optional(),
  /** دستهٔ تازه فقط هنگام ثبت نیاز ساخته می‌شود (نه در پیشنهاد خودکار). */
  newCategory: z.object({
    name: z.string().trim().min(2, "نام دسته را وارد کنید").max(60),
    parentId: z.number().int().positive().nullable().optional(),
  }).optional(),
});
const AddLeadStage = z.enum(["queued", "contacted", "negotiating", "meeting", "draft"]);
const AddLeadsBody = z.object({
  supplierIds: z.array(z.string().uuid("شناسه نامعتبر است")).min(1, "حداقل یک تأمین‌کننده انتخاب کنید").max(50),
  stage: AddLeadStage.optional(),
});

export const ARCHIVED_MSG = "این نیاز آرشیو شده است؛ ابتدا از آرشیو درش بیاورید";

export type ReqRow = {
  assignee_id: string | null; assignee: string | null; assigned_at: string | null; assigned_by: string | null; status: RequestStatus; archived_at: string | null;
  id: number; code: string; title: string; organization_id: number | null; organization: string | null; purpose: Purpose;
  product: string | null; category: string | null; category_id: number | null; products: { id: number; name: string }[] | null; quantity: string | null; estimated_value: string | null; created_at: string;
  priority: Priority; kind: RequestKind | null; due_date: string | null;
  total: number; active: number; won: number; lost: number;
  stages: Partial<Record<StageId, number>> | null;
  pending_candidates: number; discovery_running: number; discovery_completed: number;
};

export const REQUEST_SELECT = sql`
  select r.assignee_id, ua.name assignee, r.assigned_at, r.assigned_by, r.status, r.archived_at, r.id, r.code, r.title, r.organization_id, o.name organization, r.purpose, p.name product,
         (select case when cc.parent_id is null then cc.name else (select name from categories where id = cc.parent_id) || ' › ' || cc.name end from categories cc where cc.id = coalesce(r.category_id, p.category_id)) category, r.category_id,
         (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) order by (x.id = r.product_id) desc, x.name), '[]'::jsonb) from products x
            where x.id in (select rp.product_id from request_products rp where rp.request_id = r.id union select r.product_id where r.product_id is not null)) products,
         r.quantity, r.estimated_value::text, r.created_at, r.priority, r.kind, r.due_date::text,
         (select count(*)::int from leads l where l.request_id = r.id and l.archived_at is null) total,
         (select count(*)::int from leads l where l.request_id = r.id and l.stage not in ('won','lost') and l.archived_at is null) active,
         (select count(*)::int from leads l where l.request_id = r.id and l.stage = 'won' and l.archived_at is null) won,
         (select count(*)::int from leads l where l.request_id = r.id and l.stage = 'lost' and l.archived_at is null) lost,
         (select jsonb_object_agg(x.stage, x.n) from (select l.stage, count(*)::int n from leads l where l.request_id = r.id and l.archived_at is null group by l.stage) x) stages,
         (select count(*)::int from discovery_candidates dc where dc.request_id = r.id and dc.status = 'pending') pending_candidates,
         (select count(*)::int from discovery_jobs dj where dj.request_id = r.id and dj.status in ('queued','running','waiting_agent')) discovery_running,
         (select count(*)::int from discovery_jobs dj where dj.request_id = r.id and dj.status = 'done') discovery_completed
  from barter_requests r
  left join organizations o on o.id = r.organization_id
  left join users ua on ua.id = r.assignee_id
  left join products p on p.id = r.product_id`;

export const toRequestItem = (r: ReqRow): RequestItemDto => ({
  assigneeId: r.assignee_id, assignee: r.assignee, assignedAt: toIso(r.assigned_at), assignedById: r.assigned_by, status: r.status, archivedAt: toIso(r.archived_at),
  id: r.id, code: r.code, title: r.title, organizationId: r.organization_id, organization: r.organization, purpose: r.purpose,
  product: r.product, category: r.category, products: r.products ?? [], categoryId: r.category_id, quantity: r.quantity, estimatedValue: r.estimated_value ? Number(r.estimated_value) : null,
  createdAt: toIso(r.created_at)!, priority: r.priority, kind: r.kind, dueDate: r.due_date, leads: { total: r.total, active: r.active, won: r.won, lost: r.lost },
  stages: r.stages ?? {},
  discovery: {
    pendingCandidates: r.pending_candidates ?? 0,
    discoveryRunning: (r.discovery_running ?? 0) > 0,
    discoveryCompleted: (r.discovery_completed ?? 0) > 0,
  },
});

export type LeadRow = {
  id: string; stage: StageId; supplier_id: string; supplier: string; domain: string | null; request_id: number; request_code: string;
  request_title: string; organization: string | null; owner_id: string | null; owner: string | null; next_follow_up_at: string | null;
  calls: number; last_call_at: string | null; estimated_value: string | null; lose_reason: string | null; win_probability: number | null;
  has_deal: boolean; won_estimated_amount: string | null; won_note: string | null;
  meeting: { status: MeetingStatus; at: string | null } | null;
};
export const LEAD_SELECT = sql`
  select l.id, l.stage, s.id supplier_id, s.name supplier, s.domain, r.id request_id, r.code request_code, r.title request_title,
         o.name organization, l.owner_id, u.name owner, l.next_follow_up_at, l.lose_reason, l.win_probability,
         l.won_estimated_amount::text won_estimated_amount, l.won_note,
         exists (select 1 from deals d where d.lead_id = l.id) has_deal,
         r.estimated_value::text,
         (select count(*)::int from call_logs cl where cl.lead_id = l.id) calls,
         (select max(called_at) from call_logs cl where cl.supplier_id = s.id) last_call_at,
         (select jsonb_build_object('status', m.status, 'at', m.scheduled_at) from lead_meetings m
            where m.lead_id = l.id and m.status in ('pending_schedule','scheduled') order by m.created_at desc limit 1) meeting
  from leads l
  join suppliers s on s.id = l.supplier_id
  join barter_requests r on r.id = l.request_id
  left join organizations o on o.id = r.organization_id
  left join users u on u.id = l.owner_id`;
export const toLeadCard = (r: LeadRow): LeadCardDto => ({
  id: r.id, stage: r.stage, supplierId: r.supplier_id, supplierName: r.supplier, domain: r.domain,
  requestId: r.request_id, requestCode: r.request_code, requestTitle: r.request_title, organization: r.organization,
  ownerId: r.owner_id, owner: r.owner, nextFollowUpAt: toIso(r.next_follow_up_at), calls: r.calls, lastCallAt: toIso(r.last_call_at),
  estimatedValue: r.estimated_value ? Number(r.estimated_value) : null, loseReason: r.lose_reason, winProbability: r.win_probability ?? null,
  hasDeal: !!r.has_deal,
  wonEstimatedAmount: r.won_estimated_amount ? Number(r.won_estimated_amount) : null,
  wonNote: r.won_note ?? null,
  meeting: r.meeting ? { status: r.meeting.status, scheduledAt: toIso(r.meeting.at) } : null,
});

/** مدیر همیشه؛ کارشناس اگر مسئول یا ثبت‌کننده باشد؛ شرکت گروه فقط نیاز ثبت‌کردهٔ خودش در سازمان خودش. */
export function canEditRequest(me: { id: string; role: string; organizationId: number | null }, r: { assigneeId: string | null; createdBy: string | null; organizationId: number | null }) {
  if (can(me.role as never, "requests.assign")) return true;
  if (can(me.role as never, "pipeline.work")) return r.assigneeId === me.id || (r.assigneeId === null && r.createdBy === me.id);
  return r.createdBy === me.id && r.organizationId === me.organizationId;
}

/** مقصد اساین باید کاربر فعالی با نقش عملیاتی باشد. */
export async function assertAssignable(db: AppDeps["db"], userId: string) {
  const [u] = await db.select({ role: users.role, active: users.isActive }).from(users).where(eq(users.id, userId));
  if (!u || !u.active || !["admin", "manager", "specialist"].includes(u.role)) fail(400, "کارشناس انتخاب‌شده فعال نیست یا نقش عملیاتی ندارد", { assigneeId: "نامعتبر" });
}

/** تأمین‌کننده‌های داخلی مرتبط با یک نیاز، امتیازدار با یک پیکربندی (پروفایل ذخیره‌شده یا پیش‌نمایش). */
export async function internalCandidates(deps: AppDeps, id: number, cfg: ScoringConfig, q?: string, withPipeline = false): Promise<CandidateDto[]> {
  const { db } = deps;
  const like = q ? `%${q.replace(/[%_\\\\]/g, "\\$&")}%` : null;
  const ids = await db.execute<{ id: string }>(sql`
    with ${reqCte(id)}
    select s.id from suppliers s
    where not s.do_not_contact
      ${withPipeline ? sql`` : sql`and not exists (select 1 from leads l where l.request_id = ${id} and l.supplier_id = s.id and l.archived_at is null)`}
      ${like ? sql`and (s.name ilike ${like} or s.domain ilike ${like})` : sql``}
      -- جست‌وجو فقط روی همین مجموعهٔ هم‌محصول/هم‌دسته می‌گردد، نه کل تأمین‌کننده‌ها
      and (exists (select 1 from supplier_products sp where sp.supplier_id = s.id and sp.product_id in (select product_id from req_products))
        or exists (select 1 from supplier_products sp join products p on p.id = sp.product_id where sp.supplier_id = s.id and p.category_id in (select id from req_cats))
        or exists (select 1 from supplier_products sp join products p on p.id = sp.product_id join categories pc on pc.id = p.category_id where sp.supplier_id = s.id and coalesce(pc.parent_id, pc.id) in (select id from req_groups))
        or (not exists (select 1 from req_products) and not exists (select 1 from req_cats)))
    -- سقف ۶۰۰ پیش از امتیازدهی: اول بهترین سطح تطابق (دقیق، هم‌دسته، هم‌گروه، بقیه)، بعد پرتماس‌تر، بعد شناسه برای ترتیب پایدار
    order by
      (case
        when exists (select 1 from supplier_products sp where sp.supplier_id = s.id and sp.product_id in (select product_id from req_products)) then 0
        when exists (select 1 from supplier_products sp join products p on p.id = sp.product_id where sp.supplier_id = s.id and p.category_id in (select id from req_cats)) then 1
        when exists (select 1 from supplier_products sp join products p on p.id = sp.product_id join categories pc on pc.id = p.category_id where sp.supplier_id = s.id and coalesce(pc.parent_id, pc.id) in (select id from req_groups)) then 2
        else 3 end),
      (select count(*) from call_logs cl where cl.supplier_id = s.id) desc, s.id
    limit 600`);
  const facts = await supplierFacts(db, id, ids.map((r) => r.id));
  // سرنخ همین نیاز: «در پایپ‌لاین» بودنِ تأمین‌کننده با مرحله‌اش (فقط وقتی withPipeline روشن است چیزی برمی‌گردد)
  const leadStage = new Map<string, { id: string; stage: string; ownerName: string | null }>();
  if (ids.length) {
    for (const l of await db.execute<{ id: string; supplier_id: string; stage: string; owner_name: string | null }>(sql`
      select l.id, l.supplier_id, l.stage, u.name owner_name
      from leads l left join users u on u.id = l.owner_id
      where l.request_id = ${id} and l.archived_at is null and l.stage not in ('won', 'lost')`)) {
      leadStage.set(l.supplier_id, { id: l.id, stage: l.stage, ownerName: l.owner_name });
    }
  }
  const need = await loadNeed(db, id);
  const list = [...facts.entries()].map(([supplierId, f]) => ({ supplierId, f: withTextMatch(f, need) }));
  const scored = list.map(({ supplierId, f }) => ({ supplierId, f, r: scoreCandidate(cfg, f) }))
    .filter((x) => !x.r.excluded && x.r.score >= cfg.minScore)
    .sort((a, b) => b.r.score - a.r.score || (b.f.calls ?? 0) - (a.f.calls ?? 0) || a.supplierId.localeCompare(b.supplierId)).slice(0, cfg.maxResults);
  return scored.map(({ supplierId, f, r }) => {
    // سهم هر معیار از ۱۰۰ فقط بین معیارهایی که برای همین تأمین‌کننده قابل‌اجرا بودند
    const used = r.breakdown.filter((b) => b.mode === "bonus" && !b.skipped);
    const totalW = used.reduce((n, b) => n + b.weight, 0);
    const shareOf = (b: { weight: number }) => (totalW ? (b.weight / totalW) * 100 : 0);
    return {
    supplierId, name: f.name, domain: f.domain, score: r.score, ...(leadStage.has(supplierId) ? {
      leadStage: leadStage.get(supplierId)!.stage,
      leadId: leadStage.get(supplierId)!.id,
      leadOwnerName: leadStage.get(supplierId)!.ownerName,
    } : {}), calls: f.calls ?? 0, answered: f.answered ?? 0, deals: f.deals ?? 0, inList: !!f.inActiveList, products: f.evidence ?? [],
    scoreBreakdown: r.breakdown,
    breakdown: r.breakdown.filter((b) => !b.skipped).map((b) => ({ label: b.label, value: Math.round(Math.abs(b.points)), max: b.mode === "bonus" ? Math.round(shareOf(b)) : Math.round(b.weight), note: b.note, mode: b.mode, negative: b.mode === "penalty" && b.points < 0,
      // نمرهٔ خود معیار روی ۰ تا ۱۰۰ و وزنش؛ «۴۴ از ۴۴» سهم از ۱۰۰ است نه نمرهٔ معیار
      ...(b.mode === "bonus" ? { pct: Math.round(b.value != null ? b.value * 100 : shareOf(b) ? (b.points / shareOf(b)) * 100 : 0), share: Math.round(shareOf(b)) } : {}) })),
  };
  });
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
      const conds = [requestScope(me, sql`r.id`), orgFilter ? sql`r.organization_id = ${orgFilter}` : sql`true`];
      const status = c.req.query("status");
      // آرشیو‌شده‌ها فقط با status=archived دیده می‌شوند
      conds.push(status === "archived" ? sql`r.archived_at is not null` : sql`r.archived_at is null`);
      const assignee = c.req.query("assignee");
      if (assignee === "me") conds.push(sql`r.assignee_id = ${me.id}`);
      else if (assignee === "unassigned") conds.push(sql`r.assignee_id is null and r.status not in ('done','cancelled')`);
      else if (assignee && isUuid(assignee)) conds.push(sql`r.assignee_id = ${assignee}`);
      // «درگیر» = مسئول نیاز یا صاحب دست‌کم یک سرنخ آن؛ برای نمای نیازهای پایپ‌لاین
      const involving = c.req.query("involving");
      if (involving && isUuid(involving)) conds.push(sql`(r.assignee_id = ${involving} or exists (select 1 from leads l where l.request_id = r.id and l.owner_id = ${involving}))`);
      if (status === "active") conds.push(sql`r.status in ('open','in_progress')`);
      else if (status && (REQUEST_STATUSES as readonly string[]).includes(status)) conds.push(sql`r.status = ${status}`);
      const priority = c.req.query("priority");
      if (priority && (PRIORITIES as readonly string[]).includes(priority)) conds.push(sql`r.priority = ${priority}`);
      if (q) conds.push(sql`(r.title ilike ${`%${q.replace(/[%_\\]/g, "\\$&")}%`} or r.code ilike ${`%${q.replace(/[%_\\]/g, "\\$&")}%`})`);
      const where = sql.join(conds, sql` and `);
      // paged=1 → { items, total } برای صفحه‌بندی فهرست؛ بدون آن همان آرایهٔ قبلی (جست‌وجوی سراسری، MCP)
      const paged = c.req.query("paged") === "1";
      const limit = Math.min(paged ? 100 : 500, intParam(c.req.query("limit")) || (paged ? 30 : 200));
      const offset = intParam(c.req.query("offset")) ?? 0;
      // مرتب‌سازی فقط از فهرست سفید؛ همیشه با r.id برای ترتیب پایدار بین صفحه‌ها
      const dir = c.req.query("dir") === "asc" ? sql`asc` : sql`desc`;
      const sortCol = ({
        title: sql`r.title`,
        status: sql`(case r.status when 'open' then 1 when 'in_progress' then 2 when 'done' then 3 else 4 end)`,
        progress: sql`(
          (select count(*) from discovery_candidates dc where dc.request_id = r.id and dc.status = 'pending') * 100000
          + case when exists (select 1 from discovery_jobs dj where dj.request_id = r.id and dj.status in ('queued','running','waiting_agent')) then 50000 else 0 end
          + (select count(*) from leads l where l.request_id = r.id and l.stage = 'won' and l.archived_at is null) * 1000
          + (select count(*) from leads l where l.request_id = r.id and l.stage not in ('won','lost') and l.archived_at is null))`,
        assignee: sql`ua.name`,
      } as Record<string, ReturnType<typeof sql>>)[c.req.query("sort") ?? ""];
      const order = sortCol ? sql`${sortCol} ${dir} nulls last, r.id desc` : sql`r.id desc`;
      const rows = await db.execute<ReqRow>(sql`${REQUEST_SELECT} where ${where} order by ${order} limit ${limit} offset ${offset}`);
      if (!paged) return c.json(rows.map(toRequestItem));
      const [{ n }] = await db.execute<{ n: number }>(sql`select count(*)::int n from barter_requests r where ${where}`);
      return c.json({ items: rows.map(toRequestItem), total: n, limit, offset });
    })

    /** شمار نیازهای باز برای نشان منو: بدون مسئول و اساین‌شده به من. */
    .get("/counts", async (c) => {
      const me = c.var.user;
      const scope = can(me.role, "pipeline.work") ? requestScope(me, sql`r.id`) : sql`r.organization_id = ${me.organizationId ?? -1}`;
      const [row] = await db.execute<{ open: number; unassigned: number; mine: number }>(sql`
        select count(*)::int open,
               count(*) filter (where r.assignee_id is null)::int unassigned,
               count(*) filter (where r.assignee_id = ${me.id})::int mine
        from barter_requests r where r.status not in ('done','cancelled') and r.archived_at is null and ${scope}`);
      return c.json(row);
    })

    /** کارشناسانی که می‌توان نیاز یا سرنخ را به آن‌ها اساین کرد. */
    .get("/assignees", requirePerm("pipeline.work"), async (c) => {
      const rows = await db.select({ id: users.id, name: users.name, role: users.role }).from(users)
        .where(and(eq(users.isActive, true), inArray(users.role, ["admin", "manager", "specialist"]))).orderBy(users.name);
      return c.json(rows);
    })

    .get("/:id", guardRequest(db), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "نیاز پیدا نشد");
      const me = c.var.user;
      const [row] = await db.execute<ReqRow>(sql`${REQUEST_SELECT} where r.id = ${id}`);
      if (!row || (!can(me.role, "pipeline.work") && row.organization_id !== me.organizationId)) fail(404, "نیاز پیدا نشد");
      let leadCards: LeadCardDto[] | null = null;
      if (can(me.role, "pipeline.work")) {
        const rows = await db.execute<LeadRow>(sql`${LEAD_SELECT} where l.request_id = ${id} and ${leadScope(me)} order by l.created_at desc`);
        leadCards = rows.map(toLeadCard);
      }
      const [extra] = await db.select({ description: barterRequests.description, links: barterRequests.links, searchQueries: barterRequests.searchQueries, productId: barterRequests.productId, createdBy: barterRequests.createdBy })
        .from(barterRequests).where(eq(barterRequests.id, id));
      const attachments = await db.select({ id: requestAttachments.id, filename: requestAttachments.filename, mime: requestAttachments.mime, size: requestAttachments.size })
        .from(requestAttachments).where(eq(requestAttachments.requestId, id)).orderBy(requestAttachments.id);
      const detail: RequestDetailDto = {
        ...toRequestItem(row), leadCards, description: extra?.description ?? null, links: extra?.links ?? [], searchQueries: extra?.searchQueries ?? [], productId: extra?.productId ?? null, productIds: row.products?.map((p) => p.id) ?? [],
        attachments, canEdit: canEditRequest(me, { assigneeId: row.assignee_id, createdBy: extra?.createdBy ?? null, organizationId: row.organization_id }),
      };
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
      const productIds = (await wantedProducts(db, body, me.id)) ?? [];
      const mainProduct = productIds[0] ?? null;
      let categoryId = body.categoryId ?? null;
      if (categoryId && body.newCategory) fail(400, "همزمان categoryId و newCategory مجاز نیست", { newCategory: "تکراری" });
      if (categoryId) {
        const [ct] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, categoryId));
        if (!ct) fail(400, "دسته نامعتبر است", { categoryId: "نامعتبر" });
      }
      const purpose = body.purpose ?? "unknown";
      const [pRow] = await db.select({ active: requestPurposes.active }).from(requestPurposes).where(eq(requestPurposes.key, purpose));
      if (!pRow || !pRow.active) fail(400, "هدف نامعتبر است", { purpose: "نامعتبر" });
      if (mainProduct && !body.allowDuplicate) {
        // نیاز مشابه (همان سازمان، هدف و محصول) هنوز باز است؟ اول هشدار می‌دهیم، کاربر می‌تواند بازهم ثبت کند
        const [dup] = await db.select({ id: barterRequests.id, code: barterRequests.code, title: barterRequests.title }).from(barterRequests).where(sql`
          ${requestScope(me, barterRequests.id)} and ${barterRequests.productId} = ${mainProduct} and ${barterRequests.purpose} = ${body.purpose ?? "unknown"}
          and ${barterRequests.organizationId} is not distinct from ${organizationId} and ${barterRequests.status} in ('open','in_progress') and ${barterRequests.archivedAt} is null`);
        if (dup) throw new HTTPException(409, { res: Response.json({ error: `نیاز بازِ مشابهی با کد ${dup.code} وجود دارد`, duplicate: dup }, { status: 409 }) });
      }
      const created = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(7001)`);
        if (!categoryId && body.newCategory) {
          const pre = await validateNewCategoryInput(tx, body.newCategory);
          categoryId = pre.existingId ?? (await findOrCreateCategory(tx, { name: pre.name, parentId: pre.parentId })).id;
        }
        const [{ next }] = await tx.execute<{ next: number }>(sql`select coalesce(max(substring(code from 5)::int), 1000) + 1 as next from barter_requests where code ~ '^BTR-[0-9]+$'`);
        const [row] = await tx.insert(barterRequests).values({
          code: `BTR-${next}`, organizationId, purpose, priority: body.priority ?? "medium", kind: body.kind ?? null, dueDate: body.dueDate ?? null, title: body.title, productId: mainProduct, categoryId,
          quantity: body.quantity || null, estimatedValue: body.estimatedValue ?? null, source: "manual", createdBy: me.id,
          description: body.description || null, links: (body.links ?? []).map((l) => ({ url: l.url, title: l.title || null })), searchQueries: cleanQueries(body.searchQueries ?? []),
          // کارشناسی که نیاز را ثبت می‌کند خودش مسئولش است؛ نیاز شرکت‌های گروه و مدیر را مدیر اساین می‌کند
          ...(me.role === "specialist" ? { assigneeId: me.id, assignedBy: me.id, assignedAt: new Date() } : {}),
        }).returning({ id: barterRequests.id });
        if (productIds.length) await tx.insert(requestProducts).values(productIds.map((productId) => ({ requestId: row.id, productId })));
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
      const body = await parseBody(c, z.object({ status: z.enum(REQUEST_STATUSES).optional(), assigneeId: z.string().refine(isUuid, "شناسهٔ کارشناس نامعتبر است").nullable().optional(), archived: z.boolean().optional() }));
      const [before] = await db.select().from(barterRequests).where(eq(barterRequests.id, id));
      if (!before) fail(404, "نیاز پیدا نشد");
      if (body.assigneeId) await assertAssignable(db, body.assigneeId);
      const patch: Partial<typeof barterRequests.$inferInsert> = {};
      if (body.status) patch.status = body.status;
      const archiveChange = body.archived !== undefined && body.archived !== !!before.archivedAt;
      if (archiveChange) Object.assign(patch, body.archived ? { archivedAt: new Date(), archivedBy: c.var.user.id } : { archivedAt: null, archivedBy: null });
      if (body.assigneeId !== undefined && body.assigneeId !== before.assigneeId) Object.assign(patch, { assigneeId: body.assigneeId, assignedBy: c.var.user.id, assignedAt: new Date() });
      if (Object.keys(patch).length) await db.update(barterRequests).set(patch).where(eq(barterRequests.id, id));
      const { archived: _a, ...rest } = body;
      if (Object.keys(rest).length) await audit(db, { actorId: c.var.user.id, action: "update", entity: "request", entityId: String(id), before: { status: before.status, assigneeId: before.assigneeId }, after: rest });
      if (archiveChange) await audit(db, {
        actorId: c.var.user.id, action: body.archived ? "archive" : "unarchive", entity: "request", entityId: String(id),
        before: { title: before.title, code: before.code }, after: { archived: body.archived },
      });
      return c.json({ ok: true });
    })

    /**
     * حذف کامل نیاز (فقط مدیر). سرنخ‌ها، کاندیداها، پیوست‌ها و رویدادهای نیاز هم پاک می‌شوند.
     * اگر برای نیاز توافق ثبت شده باشد حذف رد می‌شود (سابقهٔ مالی/کمیسیون)؛ در آن حالت «لغوشده» کافی است.
     */
    .delete("/:id", requirePerm("requests.assign"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "نیاز پیدا نشد");
      const [before] = await db.select().from(barterRequests).where(eq(barterRequests.id, id));
      if (!before) fail(404, "نیاز پیدا نشد");
      const leadRows = await db.select({ id: leads.id }).from(leads).where(eq(leads.requestId, id));
      const leadIds = leadRows.map((l) => l.id);
      await db.transaction(async (tx) => {
        if (leadIds.length) {
          const [{ n }] = await tx.execute<{ n: number }>(sql`select count(*)::int n from deals where lead_id in ${leadIds}`);
          if (n > 0) fail(409, "برای این نیاز توافق ثبت شده و حذف نمی‌شود؛ به‌جای آن وضعیت را «لغوشده» بگذارید");
          await tx.execute(sql`update call_logs set lead_id = null where lead_id in ${leadIds}`);
          await tx.delete(leads).where(eq(leads.requestId, id));
        }
        await tx.delete(barterRequests).where(eq(barterRequests.id, id));
      });
      await audit(db, { actorId: c.var.user.id, action: "delete", entity: "request", entityId: String(id), before: { title: before.title, status: before.status, leads: leadIds.length } });
      return c.json({ ok: true });
    })

    /** ویرایش مشخصات نیاز (عنوان، توضیحات، لینک‌ها، محصول، مقدار، ارزش، سازمان). */
    .put("/:id/details", guardRequest(db), requirePerm("requests.create"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "نیاز پیدا نشد");
      const me = c.var.user;
      const body = await parseBody(c, DetailsBody);
      const [before] = await db.select().from(barterRequests).where(eq(barterRequests.id, id));
      if (!before || !canEditRequest(me, before)) fail(404, "نیاز پیدا نشد");
      const productIds = await wantedProducts(db, body, me.id);
      if (body.categoryId !== undefined && body.newCategory) fail(400, "همزمان categoryId و newCategory مجاز نیست", { newCategory: "تکراری" });
      if (body.categoryId) {
        const [ct] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, body.categoryId));
        if (!ct) fail(400, "دسته نامعتبر است", { categoryId: "نامعتبر" });
      }
      if (body.organizationId !== undefined) {
        if (!can(me.role, "pipeline.work")) fail(403, "تغییر سازمان فقط برای تیم تهاتر است");
        if (body.organizationId) {
          const [o] = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.id, body.organizationId));
          if (!o) fail(400, "سازمان نامعتبر است", { organizationId: "نامعتبر" });
        }
      }
      const patch: Partial<typeof barterRequests.$inferInsert> = {};
      if (body.title !== undefined) patch.title = body.title;
      if (body.description !== undefined) patch.description = body.description || null;
      if (body.links !== undefined) patch.links = body.links.map((l) => ({ url: l.url, title: l.title || null }));
      if (body.searchQueries !== undefined) patch.searchQueries = cleanQueries(body.searchQueries);
      if (body.quantity !== undefined) patch.quantity = body.quantity || null;
      if (body.estimatedValue !== undefined) patch.estimatedValue = body.estimatedValue;
      if (body.organizationId !== undefined) patch.organizationId = body.organizationId;
      if (body.priority !== undefined) patch.priority = body.priority;
      if (body.kind !== undefined) patch.kind = body.kind;
      if (body.dueDate !== undefined) patch.dueDate = body.dueDate;
      await db.transaction(async (tx) => {
        if (body.categoryId !== undefined || body.newCategory) {
          let cid = body.categoryId ?? null;
          if (!cid && body.newCategory) {
            const pre = await validateNewCategoryInput(tx, body.newCategory);
            cid = pre.existingId ?? (await findOrCreateCategory(tx, { name: pre.name, parentId: pre.parentId })).id;
          }
          patch.categoryId = cid;
        }
        if (Object.keys(patch).length) await tx.update(barterRequests).set(patch).where(eq(barterRequests.id, id));
        if (productIds) await setRequestProducts(tx, id, productIds);
      });
      await audit(db, {
        actorId: me.id, action: "update_details", entity: "request", entityId: String(id),
        before: { title: before.title, productId: before.productId, organizationId: before.organizationId, quantity: before.quantity, estimatedValue: before.estimatedValue },
        after: body,
      });
      return c.json({ ok: true });
    })

    /** آپلود پیوست (عکس یا PDF، حداکثر ۵ مگابایت و ۱۰ فایل برای هر نیاز). نوع فایل از روی محتوا بررسی می‌شود نه نام آن. */
    .post("/:id/attachments", guardRequest(db), requirePerm("requests.create"), bodyLimit({ maxSize: ATTACH_MAX + 200_000, onError: (c) => c.json({ error: "حجم فایل بیش از ۵ مگابایت است" }, 413) }), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "نیاز پیدا نشد");
      const me = c.var.user;
      const [req] = await db.select().from(barterRequests).where(eq(barterRequests.id, id));
      if (!req || !canEditRequest(me, req)) fail(404, "نیاز پیدا نشد");
      const form = await c.req.parseBody().catch(() => fail(400, "فایل نامعتبر است"));
      const file = form["file"];
      if (!(file instanceof File)) fail(400, "فایلی ارسال نشد");
      if (file.size > ATTACH_MAX) fail(400, "حجم فایل بیش از ۵ مگابایت است");
      const buf = Buffer.from(await file.arrayBuffer());
      const type = sniffMime(buf);
      if (!type) fail(400, "فقط عکس (PNG، JPG، WebP، GIF) یا PDF مجاز است");
      const [{ n }] = await db.execute<{ n: number }>(sql`select count(*)::int n from request_attachments where request_id = ${id}`);
      if (n >= 10) fail(400, "حداکثر ۱۰ پیوست برای هر نیاز");
      const clean = cleanFilename(file.name, type[1].ext);
      const [row] = await db.insert(requestAttachments).values({ requestId: id, filename: clean, mime: type[0], size: buf.length, data: buf, uploadedBy: me.id }).returning({ id: requestAttachments.id });
      await audit(db, { actorId: me.id, action: "attach", entity: "request", entityId: String(id), after: { filename: clean, size: buf.length } });
      return c.json({ id: row.id, filename: clean, mime: type[0], size: buf.length }, 201);
    })

    .get("/attachments/:aid", async (c) => {
      const aid = intParam(c.req.param("aid"));
      if (!aid) fail(404, "فایل پیدا نشد");
      const me = c.var.user;
      const [a] = await db.select().from(requestAttachments).where(eq(requestAttachments.id, aid));
      if (!a) fail(404, "فایل پیدا نشد");
      const [req] = await db.select({ organizationId: barterRequests.organizationId }).from(barterRequests).where(and(eq(barterRequests.id, a.requestId), requestScope(me, barterRequests.id)));
      if (!req || (!can(me.role, "pipeline.work") && req.organizationId !== me.organizationId)) fail(404, "فایل پیدا نشد");
      return fileResponse(a);
    })

    .delete("/:id/attachments/:aid", guardRequest(db), requirePerm("requests.create"), async (c) => {
      const id = intParam(c.req.param("id")), aid = intParam(c.req.param("aid"));
      if (!id || !aid) fail(404, "فایل پیدا نشد");
      const me = c.var.user;
      const [req] = await db.select().from(barterRequests).where(eq(barterRequests.id, id));
      if (!req || !canEditRequest(me, req)) fail(404, "نیاز پیدا نشد");
      const gone = await db.delete(requestAttachments).where(and(eq(requestAttachments.id, aid), eq(requestAttachments.requestId, id))).returning({ id: requestAttachments.id });
      if (!gone.length) fail(404, "فایل پیدا نشد");
      await audit(db, { actorId: me.id, action: "detach", entity: "request", entityId: String(id), after: { attachmentId: aid } });
      return c.json({ ok: true });
    })

    /** اساین چند نیاز با هم به یک نفر؛ نیازهای بسته‌شده/لغوشده رد می‌شوند. با cascadeLeads سرنخ‌های باز هر نیاز هم منتقل می‌شوند. */
    .post("/assign-bulk", requirePerm("requests.assign"), async (c) => {
      const body = await parseBody(c, z.object({
        requestIds: z.array(z.number().int().positive()).min(1, "حداقل یک نیاز انتخاب کنید").max(200),
        assigneeId: z.string().refine(isUuid, "شناسهٔ کارشناس نامعتبر است"),
        cascadeLeads: z.boolean().optional(),
      }));
      await assertAssignable(db, body.assigneeId);
      const ids = [...new Set(body.requestIds)];
      const result = await db.transaction(async (tx) => {
        const reqs = await tx.select().from(barterRequests).where(inArray(barterRequests.id, ids));
        const open = reqs.filter((r) => r.status !== "done" && r.status !== "cancelled" && !r.archivedAt);
        const changed = open.filter((r) => r.assigneeId !== body.assigneeId);
        let leadsMoved = 0;
        for (const req of changed) {
          await tx.update(barterRequests).set({
            assigneeId: body.assigneeId, assignedBy: c.var.user.id, assignedAt: new Date(), ...(req.status === "open" ? { status: "in_progress" as const } : {}),
          }).where(eq(barterRequests.id, req.id));
          if (body.cascadeLeads) {
            const ls = await tx.select({ id: leads.id, ownerId: leads.ownerId }).from(leads)
              .where(and(eq(leads.requestId, req.id), sql`${leads.stage} not in ('won','lost')`, sql`${leads.ownerId} is distinct from ${body.assigneeId}`));
            if (ls.length) {
              await tx.update(leads).set({ ownerId: body.assigneeId }).where(inArray(leads.id, ls.map((l) => l.id)));
              await recordLeadEvents(tx, ls.map((l) => ({ leadId: l.id, requestId: req.id, type: "owner" as const, fromOwner: l.ownerId, toOwner: body.assigneeId, actorId: c.var.user.id })));
              leadsMoved += ls.length;
            }
          }
          await audit(tx, { actorId: c.var.user.id, action: "assign", entity: "request", entityId: String(req.id), before: { assigneeId: req.assigneeId }, after: { assigneeId: body.assigneeId, bulk: true } });
        }
        return { assigned: changed.length, unchanged: open.length - changed.length, skipped: ids.length - open.length, leadsMoved };
      });
      return c.json(result);
    })

    /** آرشیو یا بازگردانی چند نیاز با هم. وضعیت نیازها دست نمی‌خورد. */
    .post("/archive-bulk", requirePerm("requests.assign"), async (c) => {
      const body = await parseBody(c, z.object({ requestIds: z.array(z.number().int().positive()).min(1, "حداقل یک نیاز انتخاب کنید").max(200), archived: z.boolean() }));
      const ids = [...new Set(body.requestIds)];
      const result = await db.transaction(async (tx) => {
        const reqs = await tx.select({ id: barterRequests.id, title: barterRequests.title, archivedAt: barterRequests.archivedAt }).from(barterRequests).where(inArray(barterRequests.id, ids));
        const todo = reqs.filter((r) => !!r.archivedAt !== body.archived);
        if (todo.length) {
          await tx.update(barterRequests).set(body.archived ? { archivedAt: new Date(), archivedBy: c.var.user.id } : { archivedAt: null, archivedBy: null }).where(inArray(barterRequests.id, todo.map((r) => r.id)));
          for (const r of todo) await audit(tx, {
            actorId: c.var.user.id, action: body.archived ? "archive" : "unarchive", entity: "request", entityId: String(r.id),
            before: { title: r.title }, after: { bulk: true, archived: body.archived },
          });
        }
        return { changed: todo.length, unchanged: reqs.length - todo.length, skipped: ids.length - reqs.length };
      });
      return c.json(result);
    })

    /** اساین نیاز به یک نفر؛ با cascadeLeads سرنخ‌های باز همین نیاز هم به او منتقل می‌شوند. */
    .post("/:id/assign", requirePerm("requests.assign"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "نیاز پیدا نشد");
      const body = await parseBody(c, z.object({ assigneeId: z.string().refine(isUuid, "شناسهٔ کارشناس نامعتبر است"), cascadeLeads: z.boolean().optional() }));
      const [req] = await db.select().from(barterRequests).where(eq(barterRequests.id, id));
      if (!req) fail(404, "نیاز پیدا نشد");
      if (req.archivedAt) fail(409, ARCHIVED_MSG);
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
    .get("/:id/timeline", guardRequest(db), requirePerm("pipeline.work"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "نیاز پیدا نشد");
      const rows = await db.execute<{ at: string; kind: "event" | "call"; type: string; from_stage: string | null; to_stage: string | null; from_owner: string | null; to_owner: string | null; outcome: string | null; note: string | null; by: string | null; via: string | null; lead_id: string | null; supplier: string | null }>(sql`
        select * from (
          select e.at, 'event' kind, e.type, e.from_stage, e.to_stage, fo.name from_owner, tu.name to_owner, null::text outcome, e.note, a.name "by", e.via, e.lead_id::text, s.name supplier
          from lead_events e join leads l on l.id = e.lead_id join suppliers s on s.id = l.supplier_id
          left join users a on a.id = e.actor_id left join users fo on fo.id = e.from_owner left join users tu on tu.id = e.to_owner
          where e.request_id = ${id} and ${leadScope(c.var.user)}
          union all
          select cl.called_at, 'call', 'call', null, null, null, null, cl.outcome::text, cl.note, u.name, 'web', cl.lead_id::text, s.name
          from call_logs cl join leads l on l.id = cl.lead_id join suppliers s on s.id = cl.supplier_id left join users u on u.id = cl.user_id
          where l.request_id = ${id} and ${leadScope(c.var.user)} and cl.called_at is not null and cl.source = 'manual'
          union all
          select n.created_at, 'call', n.kind, n.channel, n.direction, null, null, null, n.body, u.name, 'web', n.lead_id::text, s.name
          from lead_notes n join leads l on l.id = n.lead_id join suppliers s on s.id = n.supplier_id left join users u on u.id = n.user_id
          where l.request_id = ${id} and ${leadScope(c.var.user)}
        ) t order by at desc limit 200`);
      const stageTitle = (s: string | null) => (s ? stageById(s).title : "—");
      const items: TimelineItemDto[] = rows.map((r) => ({
        at: toIso(r.at)!, kind: r.kind, by: r.by, via: r.via, leadId: r.lead_id, supplier: r.supplier,
        important: r.type !== "message" && r.type !== "note",
        text: r.type === "message" ? `پیام ${r.from_stage === "telegram" ? "تلگرام" : r.from_stage === "whatsapp" ? "واتساپ" : r.from_stage === "sms" ? "پیامک" : r.from_stage === "email" ? "ایمیل" : ""} (${r.to_stage === "in" ? "دریافتی" : "ارسالی"})${r.note ? ` — ${r.note}` : ""}`
          : r.type === "note" ? `یادداشت${r.note ? `: ${r.note}` : ""}`
          : r.kind === "call" ? `تماس: ${OUTCOME_LABELS[r.outcome as CallOutcome] ?? r.outcome}${r.note ? ` — ${r.note}` : ""}`
          : r.type === "created" ? `به پایپ‌لاین اضافه شد${r.to_owner ? ` (مسئول: ${r.to_owner})` : ""}`
          : r.type === "stage" ? `مرحله: ${stageTitle(r.from_stage)} ← ${stageTitle(r.to_stage)}${r.note ? ` — ${r.note}` : ""}`
          : r.type === "owner" ? `مسئول: ${r.from_owner ?? "—"} ← ${r.to_owner ?? "—"}`
          : r.type === "meeting" ? `جلسه: ${r.note ?? ""}`.trim()
          : r.type === "deal" ? "توافق ثبت شد" : r.type,
      }));
      // رویدادهای خودِ نیاز از لاگ حسابرسی؛ ثبت، وضعیت و مسئول مهم‌اند و بقیه جزئی
      const aRows = await db.select().from(auditLog).where(and(eq(auditLog.entity, "request"), eq(auditLog.entityId, String(id)))).orderBy(desc(auditLog.at)).limit(100);
      const ids = new Set<string>();
      for (const a of aRows) {
        if (a.actorId) ids.add(a.actorId);
        for (const v of [a.before, a.after] as { assigneeId?: string | null }[]) if (v && typeof v.assigneeId === "string") ids.add(v.assigneeId);
      }
      const names = new Map<string, string>();
      if (ids.size) for (const u of await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, [...ids]))) names.set(u.id, u.name);
      const who = (v: unknown) => (typeof v === "string" ? names.get(v) ?? "—" : "—");
      const own: TimelineItemDto[] = [];
      for (const a of aRows) {
        const before = (a.before ?? {}) as { status?: string; assigneeId?: string | null };
        const after = (a.after ?? {}) as { status?: string; assigneeId?: string | null; count?: number; filename?: string };
        const base = { at: toIso(a.at)!, kind: "event" as const, by: a.actorId ? names.get(a.actorId) ?? null : null, via: a.via, leadId: null, supplier: null };
        if (a.action === "create") own.push({ ...base, text: "نیاز ثبت شد", important: true });
        else if (a.action === "assign") own.push({ ...base, text: `مسئول نیاز: ${who(before.assigneeId)} ← ${who(after.assigneeId)}`, important: true });
        else if (a.action === "update") {
          if (after.status && after.status !== before.status) own.push({ ...base, text: `وضعیت نیاز: ${REQUEST_STATUS_LABELS[before.status as RequestStatus] ?? "—"} ← ${REQUEST_STATUS_LABELS[after.status as RequestStatus] ?? after.status}`, important: true });
          if (after.assigneeId !== undefined && after.assigneeId !== before.assigneeId) own.push({ ...base, text: `مسئول نیاز: ${who(before.assigneeId)} ← ${who(after.assigneeId)}`, important: true });
        }
        else if (a.action === "archive") own.push({ ...base, text: "نیاز آرشیو شد", important: false });
        else if (a.action === "unarchive") own.push({ ...base, text: "نیاز از آرشیو درآمد", important: false });
        else if (a.action === "update_details") own.push({ ...base, text: "مشخصات نیاز ویرایش شد", important: false });
        else if (a.action === "attach") own.push({ ...base, text: `پیوست افزوده شد${after.filename ? `: ${after.filename}` : ""}`, important: false });
        else if (a.action === "detach") own.push({ ...base, text: "پیوست حذف شد", important: false });
        else if (a.action === "add_leads") own.push({ ...base, text: `${after.count ?? ""} تأمین‌کننده به نیاز اضافه شد`.trim(), important: false });
        else if (a.action === "search_queries") own.push({ ...base, text: "عبارت‌های جست‌وجوی کشف تنظیم شد", important: false });
      }
      items.push(...own);
      items.sort((x, y) => y.at.localeCompare(x.at));
      return c.json(items);
    })

    /** کاندیدهای داخلی: امتیاز با پروفایل انتخابی (یا پیش‌فرض) و ریز محاسبه برای هر مورد. */
    .get("/:id/candidates", guardRequest(db), requirePerm("pipeline.work"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "نیاز پیدا نشد");
      const [req] = await db.select({ id: barterRequests.id }).from(barterRequests).where(eq(barterRequests.id, id));
      if (!req) fail(404, "نیاز پیدا نشد");
      const profile = await loadProfile(db, intParam(c.req.query("profileId")));
      return c.json(await internalCandidates(deps, id, sanitizeConfig(profile.config), c.req.query("q")?.trim()));
    })

    /** افزودن تأمین‌کننده‌ها به پایپ‌لاین این نیاز (مرحلهٔ «جدید»، کارشناس = کاربر جاری). */
    .post("/:id/leads", guardRequest(db), requirePerm("pipeline.work"), async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "نیاز پیدا نشد");
      const body = await parseBody(c, AddLeadsBody);
      const [req] = await db.select({ id: barterRequests.id }).from(barterRequests).where(eq(barterRequests.id, id));
      if (!req) fail(404, "نیاز پیدا نشد");
      const [reqRow] = await db.select({ assigneeId: barterRequests.assigneeId, status: barterRequests.status, archivedAt: barterRequests.archivedAt }).from(barterRequests).where(eq(barterRequests.id, id));
      if (reqRow?.archivedAt) fail(409, ARCHIVED_MSG);
      if (reqRow && (reqRow.status === "done" || reqRow.status === "cancelled")) fail(409, "این نیاز بسته شده است؛ سرنخ تازه به آن اضافه نمی‌شود");
      // شناسهٔ ناموجود ۴۰۰ می‌دهد (نه خطای ۵۰۰ کلید خارجی) و «تماس نگیرید» هرگز به پایپ‌لاین نمی‌رود
      const known = await db.select({ id: suppliers.id, dnc: suppliers.doNotContact }).from(suppliers).where(inArray(suppliers.id, body.supplierIds));
      if (known.length !== new Set(body.supplierIds).size) fail(400, "تأمین‌کننده‌ای پیدا نشد");
      const blocked = new Set(known.filter((k) => k.dnc).map((k) => k.id));
      body.supplierIds = body.supplierIds.filter((sid) => !blocked.has(sid));
      if (!body.supplierIds.length) {
        return c.json({ added: 0, skipped: blocked.size, reactivated: 0, created: 0, skippedActive: 0, skippedDnc: blocked.size, leads: [] }, 201);
      }
      // سرنخ تازه به مسئول نیاز می‌رسد؛ اگر نیاز اساین نشده، به کسی که اضافه می‌کند
      const ownerId = reqRow?.assigneeId ?? c.var.user.id;
      const stageOnNew = body.stage;
      const outcomes = await db.transaction(async (tx) => {
        const out: { id: string; supplierId: string; created: boolean; reactivated: boolean }[] = [];
        for (const supplierId of body.supplierIds) {
          const r = await ensureActiveLead(tx, {
            requestId: id, supplierId, ownerId, actorId: c.var.user.id,
            ...(stageOnNew && { stageOnNew }),
          });
          out.push({ ...r, supplierId, created: r.created });
        }
        return out;
      });
      const added = outcomes.filter((o) => o.created || o.reactivated);
      await suggestFromLeads(db, added.map((l) => l.supplierId), id);
      if (added.length && reqRow?.status === "open") await db.update(barterRequests).set({ status: "in_progress" }).where(eq(barterRequests.id, id));
      // همین فروشگاه اگر در صف کشف از وب هم منتظر تأیید بود، دیگر پیشنهاد تکراری نمی‌ماند
      if (added.length) {
        await db.execute(sql`update discovery_candidates dc set status = 'approved', existing_supplier_id = s.id
          from suppliers s where s.id in ${added.map((l) => l.supplierId)} and dc.request_id = ${id} and dc.status = 'pending' and (dc.existing_supplier_id = s.id or dc.domain = s.domain)`);
      }
      await audit(db, { actorId: c.var.user.id, action: "add_leads", entity: "request", entityId: String(id), after: { count: added.length } });
      const skippedActive = outcomes.filter((o) => !o.created && !o.reactivated).length;
      const reactivated = outcomes.filter((o) => o.reactivated).length;
      const created = outcomes.filter((o) => o.created).length;
      const leadIds = added.map((l) => l.id);
      const leadRows = leadIds.length
        ? await db.select({ id: leads.id, supplierId: leads.supplierId, ownerId: leads.ownerId, stage: leads.stage }).from(leads).where(inArray(leads.id, leadIds))
        : [];
      return c.json({
        added: added.length, skipped: skippedActive + blocked.size, reactivated, created, skippedActive, skippedDnc: blocked.size,
        leads: leadRows.map((l) => ({ id: l.id, supplierId: l.supplierId, ownerId: l.ownerId, stage: l.stage })),
      }, 201);
    });
}

