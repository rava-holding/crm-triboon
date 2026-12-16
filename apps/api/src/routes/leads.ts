import { guardLead, leadScope } from "../auth/request-scope";
import { Hono } from "hono";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { can, normalizeStage, STAGES, type LeadMeetingDto, type MeetingStatus, type ActiveStageId, type BoardDto, type StageId } from "@triboon/shared";
import { contactToDto } from "../lib/contact-dto";
import { callLogs, contacts, deals, leadMeetings, leadNotes, leads, suppliers, users } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { recordLeadEvents } from "../lib/lead-events";
import { isUuid, intParam } from "../lib/validate";
import { toIso } from "../lib/time";
import { requireAuth, requirePerm } from "../auth/middleware";
import { LEAD_SELECT, assertAssignable, toLeadCard, type LeadRow } from "./requests";
import { loadDeals, ownDeals } from "./deals";
import { validFollowUp } from "./calls";
import { readSetting } from "./settings";
import { discoveryForLead, buildUnpipelinePreview, validateAndUnpipelineLead } from "../lib/unpipeline";
import { leadHistoryExists, unpipelineLead } from "../lib/lead-pipeline";
import { countStaleLeads, runArchiveStale, type ArchiveStaleOpts } from "../lib/archive-stale";
import { mountLeadCollab } from "./lead-collab";

const CARDS_PER_STAGE = 60;
const STAGE_IDS = STAGES.map((s) => s.id) as [ActiveStageId, ...ActiveStageId[]];
/** کلاینت‌های قدیمی هنوز `new` می‌فرستند؛ به `queued` نگاشت می‌شود تا داده نامعتبر ساخته نشود. */
const stageInput = z.preprocess((v) => (v === "new" ? "queued" : v), z.enum(STAGE_IDS));
const PatchBody = z.object({
  stage: stageInput.optional(),
  loseReason: z.string().trim().min(2).max(200).optional(),
  wonEstimatedAmount: z.number().int().positive().max(1e13).nullable().optional(),
  wonNote: z.string().trim().max(500).nullable().optional(),
  ownerId: z.string().refine(isUuid, "شناسهٔ کارشناس نامعتبر است").nullable().optional(),
  winProbability: z.number().int().min(0).max(100).nullable().optional(),
});

const MeetingCreate = z.object({ scheduledAt: z.string().datetime().nullable().optional(), notes: z.string().trim().max(2000).nullable().optional() });
const MeetingPatch = z.object({
  scheduledAt: z.string().datetime().nullable().optional(),
  status: z.enum(["held", "cancelled"]).optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  result: z.string().trim().max(2000).nullable().optional(),
});

export function leadRoutes(deps: AppDeps) {
  const { db } = deps;
  const app = new Hono<AppEnv>()
    .use(requireAuth(deps), requirePerm("pipeline.work"))

    /** جست‌وجوی سرنخ‌ها با فیلتر (برای ایجنت و گزارش): مرحله، مالک، نیاز، عقب‌افتاده و نام/دامنهٔ تأمین‌کننده. ۵۰ مورد در هر صفحه. */
    .get("/", async (c) => {
      const rawStage = c.req.query("stage");
      const stage = rawStage ? normalizeStage(rawStage) : undefined;
      const ownerId = c.req.query("ownerId");
      const requestId = intParam(c.req.query("requestId"));
      const q = c.req.query("q")?.trim();
      const page = Math.max(1, intParam(c.req.query("page")) ?? 1);
      if (stage && !STAGE_IDS.includes(stage as ActiveStageId)) fail(400, "مرحلهٔ نامعتبر");
      if (ownerId && !isUuid(ownerId)) fail(400, "شناسهٔ کارشناس نامعتبر است");
      const like = q ? `%${q.replace(/[%_\\]/g, "\\$&")}%` : null;
      const where = sql`${leadScope(c.var.user)} and l.archived_at is null and ${stage ? sql`l.stage = ${stage}` : sql`true`} and ${ownerId ? sql`l.owner_id = ${ownerId}` : sql`true`} and ${requestId ? sql`l.request_id = ${requestId}` : sql`true`}
        and ${c.req.query("overdue") === "1" ? sql`l.next_follow_up_at < now() and l.stage not in ('won','lost')` : sql`true`}
        and ${like ? sql`(s.name ilike ${like} or s.domain ilike ${like})` : sql`true`}`;
      const [total] = await db.execute<{ n: number }>(sql`select count(*)::int n from leads l join suppliers s on s.id = l.supplier_id where ${where}`);
      const rows = await db.execute<LeadRow>(sql`${LEAD_SELECT} where ${where} order by l.next_follow_up_at asc nulls last, l.created_at desc limit 50 offset ${(page - 1) * 50}`);
      return c.json({ total: total?.n ?? 0, page, items: rows.map(toLeadCard) });
    })

    /** تختهٔ پایپ‌لاین: برای هر مرحله شمار و جمع ارزش کل + حداکثر ۶۰ کارت. */
    .get("/board", async (c) => {
      const ownerId = c.req.query("ownerId");
      const requestId = intParam(c.req.query("requestId"));
      if (ownerId && !isUuid(ownerId)) fail(400, "شناسهٔ کارشناس نامعتبر است");
      // نمای لیست همهٔ کارت‌ها را می‌خواهد؛ تخته فقط چند کارت اول هر ستون را
      const per = Math.min(1000, Math.max(1, intParam(c.req.query("limit")) ?? CARDS_PER_STAGE));
      const where = sql`${leadScope(c.var.user)} and l.archived_at is null and ${ownerId ? sql`l.owner_id = ${ownerId}` : sql`true`} and ${requestId ? sql`l.request_id = ${requestId}` : sql`true`}`;
      const totals = await db.execute<{ stage: StageId; n: number; value: string }>(sql`
        select l.stage, count(*)::int n, coalesce(sum(r.estimated_value), 0)::text value
        from leads l join barter_requests r on r.id = l.request_id where ${where} group by l.stage`);
      const columns = Object.fromEntries(STAGES.map((s) => [s.id, { total: 0, value: 0, cards: [] }])) as unknown as BoardDto["columns"];
      // سرنخ قدیمیِ `new` (اگر مانده باشد) در «در صف تماس» شمرده می‌شود
      for (const t of totals) {
        const k = normalizeStage(t.stage) as ActiveStageId;
        columns[k] = { total: columns[k].total + t.n, value: columns[k].value + Number(t.value), cards: [] };
      }
      await Promise.all(STAGES.map(async (s) => {
        const order = s.id === "won" || s.id === "lost" ? sql`l.created_at desc` : sql`l.next_follow_up_at asc nulls last, l.created_at desc`;
        const rows = await db.execute<LeadRow>(sql`${LEAD_SELECT} where ${s.id === "queued" ? sql`l.stage in ('queued','new')` : sql`l.stage = ${s.id}`} and ${where} order by ${order} limit ${per}`);
        columns[s.id].cards = rows.map(toLeadCard);
      }));
      const owners = c.var.user.role === "specialist" ? [] : await db.select({ id: users.id, name: users.name }).from(users)
        .where(sql`${users.role} in ('admin','manager','specialist') and (${users.isActive} or exists (select 1 from leads l where l.owner_id = ${users.id}))`).orderBy(users.name);
      const out: BoardDto = { columns, owners };
      return c.json(out);
    })

    /** جزئیات یک سرنخ برای کشو: مخاطب‌ها، تماس‌ها و توافق‌های متصل. */
    .get("/:id", guardLead(db), async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "سرنخ پیدا نشد");
      const [row] = await db.execute<LeadRow>(sql`${LEAD_SELECT} where l.id = ${id}`);
      if (!row) fail(404, "سرنخ پیدا نشد");
      const [contactRows, calls, lostNote, supRow, notes, noAnswerDaysRaw, discovery] = await Promise.all([
        db.execute<{ id: string; name: string | null; role: string | null; phone: string | null; phone_raw: string | null; phone_extension: string | null; attn_name: string | null; channel: string }>(sql`
          select id, name, role, phone, phone_raw, phone_extension, attn_name, channel from contacts where supplier_id = ${row.supplier_id} order by (phone is not null) desc, id`),
        db.execute<{ id: string; called_at: string | null; outcome: string; note: string | null; contact_id: string | null; by: string | null; contact: string | null }>(sql`
          select cl.id, cl.called_at, cl.outcome, cl.note, cl.contact_id, u.name by, ct.name contact from call_logs cl
          left join users u on u.id = cl.user_id left join contacts ct on ct.id = cl.contact_id
          where cl.lead_id = ${id} order by cl.called_at desc nulls last, cl.id desc limit 30`),
        db.select({ n: leads.loseNote }).from(leads).where(eq(leads.id, id)),
        db.select({ notes: suppliers.notes }).from(suppliers).where(eq(suppliers.id, row.supplier_id)),
        db.execute<{ id: number; created_at: string; kind: string; channel: string | null; direction: string | null; body: string; by: string | null; contact: string | null }>(sql`
          select n.id, n.created_at, n.kind, n.channel, n.direction, n.body, u.name by, ct.name contact from lead_notes n
          left join users u on u.id = n.user_id left join contacts ct on ct.id = n.contact_id
          where n.lead_id = ${id} order by n.created_at desc limit 30`),
        readSetting(db, "calls.noAnswerFollowUpDays"),
        discoveryForLead(db, id),
      ]);
      const deal = await loadDeals(db, and(eq(deals.leadId, id), ownDeals(c.var.user)));
      const noAnswerFollowUpDays = Number(noAnswerDaysRaw);
      return c.json({
        ...toLeadCard(row),
        discovery,
        loseNote: lostNote[0]?.n ?? null,
        supplierNotes: supRow[0]?.notes ?? null,
        lastCalledContactId: calls.find((k) => k.contact_id)?.contact_id ?? null,
        noAnswerFollowUpDays: Number.isFinite(noAnswerFollowUpDays) ? noAnswerFollowUpDays : 2,
        contacts: contactRows.map((ct) => ({
          ...contactToDto({
            id: ct.id, name: ct.name, role: ct.role, phone: ct.phone, phoneRaw: ct.phone_raw,
            phoneExtension: ct.phone_extension, attnName: ct.attn_name, channel: ct.channel as "tel" | "whatsapp" | "meet",
          }),
        })),
        activity: [
          ...calls.map((k) => ({ id: `c${k.id}`, kind: "call" as const, at: toIso(k.called_at), outcome: k.outcome, channel: null, direction: null, text: k.note, by: k.by, contact: k.contact })),
          ...notes.map((n) => ({ id: `n${n.id}`, kind: n.kind as "message" | "note", at: toIso(n.created_at), outcome: null, channel: n.channel, direction: n.direction, text: n.body, by: n.by, contact: n.contact })),
        ].sort((a, b) => (Date.parse(b.at ?? "") || 0) - (Date.parse(a.at ?? "") || 0)),
        callLog: calls.map((k) => ({ id: Number(k.id), at: toIso(k.called_at), outcome: k.outcome, note: k.note, by: k.by, contact: k.contact })),
        deals: deal,
      });
    })

    /** به تعویق انداختن پیگیری بدون ثبت تماس («یک ساعت دیگر زنگ بزنید»)؛ تا آن زمان از صف «الان» بیرون می‌رود. */
    .post("/:id/snooze", guardLead(db), async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "سرنخ پیدا نشد");
      const body = await parseBody(c, z.object({ minutes: z.number().int().min(5).max(60 * 24 * 14).optional(), at: z.string().datetime().optional() }).refine((b) => b.minutes || b.at, "مدت یا زمان را مشخص کنید"));
      const [lead] = await db.select().from(leads).where(eq(leads.id, id));
      if (!lead) fail(404, "سرنخ پیدا نشد");
      if (lead.stage === "won" || lead.stage === "lost") fail(409, "سرنخ بسته‌شده پیگیری ندارد");
      const now = new Date();
      const at = body.at ? validFollowUp(body.at, now) : new Date(now.getTime() + body.minutes! * 60_000);
      await db.update(leads).set({ nextFollowUpAt: at }).where(eq(leads.id, id));
      await recordLeadEvents(db, [{ leadId: id, requestId: lead.requestId, type: "snooze", actorId: c.var.user.id, note: at.toISOString() }]);
      await audit(db, { actorId: c.var.user.id, action: "snooze", entity: "lead", entityId: id, before: { at: lead.nextFollowUpAt }, after: { at } });
      return c.json({ nextFollowUpAt: at.toISOString() });
    })

    /** ثبت پیام (واتساپ، تلگرام، پیامک…) یا یادداشت آزاد؛ می‌تواند پیگیری بعدی را هم تعیین کند. */
    .post("/:id/notes", guardLead(db), async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "سرنخ پیدا نشد");
      const body = await parseBody(c, z.object({
        kind: z.enum(["message", "note"]), channel: z.enum(["whatsapp", "telegram", "sms", "email", "other"]).optional(), direction: z.enum(["out", "in"]).optional(),
        body: z.string().trim().min(1, "متن را بنویسید").max(1500), contactId: z.string().refine(isUuid, "مخاطب نامعتبر است").nullable().optional(),
        followUpDays: z.number().int().min(0).max(365).nullable().optional(), followUpAt: z.string().datetime().optional(),
      }));
      const [lead] = await db.select().from(leads).where(eq(leads.id, id));
      if (!lead) fail(404, "سرنخ پیدا نشد");
      if (body.contactId) {
        const [ct] = await db.select({ supplierId: contacts.supplierId }).from(contacts).where(eq(contacts.id, body.contactId));
        if (!ct || ct.supplierId !== lead.supplierId) fail(400, "مخاطب متعلق به این تأمین‌کننده نیست", { contactId: "نامعتبر" });
      }
      const me = c.var.user;
      const row = await db.transaction(async (tx) => {
        const [n] = await tx.insert(leadNotes).values({
          leadId: id, supplierId: lead.supplierId, contactId: body.contactId ?? null, userId: me.id, kind: body.kind,
          channel: body.kind === "message" ? body.channel ?? "other" : null, direction: body.kind === "message" ? body.direction ?? "out" : null, body: body.body,
        }).returning({ id: leadNotes.id });
        if (lead.stage !== "won" && lead.stage !== "lost") {
          let followAt: Date | null = null;
        if (body.followUpAt) {
          followAt = validFollowUp(body.followUpAt, new Date());
          await tx.update(leads).set({ nextFollowUpAt: followAt }).where(eq(leads.id, id));
        } else if (body.followUpDays !== undefined && body.followUpDays !== null) {
          const d = new Date(Date.now() + body.followUpDays * 86_400_000);
          d.setUTCHours(6, 30, 0, 0);
          followAt = d;
          await tx.update(leads).set({ nextFollowUpAt: d }).where(eq(leads.id, id));
        }
        if (followAt) await recordLeadEvents(tx, [{ leadId: id, requestId: lead.requestId, type: "follow_up", actorId: me.id, note: followAt.toISOString() }]);
        }
        await audit(tx, { actorId: me.id, action: body.kind === "message" ? "message" : "note", entity: "lead", entityId: id, after: { channel: body.channel, direction: body.direction, followUpDays: body.followUpDays } });
        return n;
      });
      return c.json({ id: row.id }, 201);
    })

    /** جلسه‌های یک سرنخ (تازه‌ترین اول). */
    .get("/:id/meetings", guardLead(db), async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "سرنخ پیدا نشد");
      const [lead] = await db.select({ id: leads.id }).from(leads).where(eq(leads.id, id));
      if (!lead) fail(404, "سرنخ پیدا نشد");
      const rows = await db.select({ m: leadMeetings, by: users.name }).from(leadMeetings).leftJoin(users, eq(users.id, leadMeetings.createdBy))
        .where(eq(leadMeetings.leadId, id)).orderBy(desc(leadMeetings.createdAt), desc(leadMeetings.id));
      const out: LeadMeetingDto[] = rows.map(({ m, by }) => ({
        id: m.id, status: m.status, scheduledAt: toIso(m.scheduledAt), notes: m.notes, result: m.result,
        createdAt: toIso(m.createdAt)!, updatedAt: toIso(m.updatedAt)!, createdBy: by,
      }));
      return c.json(out);
    })

    /** ثبت جلسه: زمان اختیاری است (بدون زمان = «در انتظار تعیین زمان»). سرنخ تا مرحلهٔ مذاکره به «جلسه» می‌رود؛ جلسات قبلی دست نمی‌خورند. */
    .post("/:id/meetings", guardLead(db), async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "سرنخ پیدا نشد");
      const body = await parseBody(c, MeetingCreate);
      const at = body.scheduledAt ? new Date(body.scheduledAt) : null;
      const created = await db.transaction(async (tx) => {
        const [lead] = await tx.select().from(leads).where(eq(leads.id, id)).for("update");
        if (!lead) fail(404, "سرنخ پیدا نشد");
        if (lead.archivedAt) fail(409, "سرنخ از پایپ‌لاین خارج شده است");
        if (lead.stage === "won" || lead.stage === "lost") fail(409, "سرنخ بسته‌شده جلسه ندارد");
        const [m] = await tx.insert(leadMeetings).values({ leadId: id, status: at ? "scheduled" : "pending_schedule", scheduledAt: at, notes: body.notes || null, createdBy: c.var.user.id }).returning({ id: leadMeetings.id });
        const events: Parameters<typeof recordLeadEvents>[1] = [{ leadId: id, requestId: lead.requestId, type: "meeting", actorId: c.var.user.id, note: at ? "جلسه برنامه‌ریزی شد" : "جلسه ثبت شد (زمان تعیین نشده)" }];
        // فقط از مرحله‌های پیش از جلسه جابه‌جا می‌شود؛ پروپوزال و بالاتر دست‌نخورده می‌ماند
        if (["queued", "new", "contacted", "negotiating"].includes(lead.stage)) {
          await tx.update(leads).set({ stage: "meeting" }).where(eq(leads.id, id));
          events.push({ leadId: id, requestId: lead.requestId, type: "stage", fromStage: lead.stage, toStage: "meeting", actorId: c.var.user.id });
        }
        await recordLeadEvents(tx, events);
        return m;
      });
      return c.json({ id: created.id }, 201);
    })

    /** تغییر جلسه: تعیین/تغییر/برداشتن زمان، برگزارشد (با نتیجه)، لغو، یادداشت. جلسهٔ پایان‌یافته تغییر نمی‌کند. برگزاری هرگز مرحله را عوض نمی‌کند. */
    .patch("/:id/meetings/:mid", guardLead(db), async (c) => {
      const id = c.req.param("id");
      const mid = intParam(c.req.param("mid"));
      if (!isUuid(id) || !mid) fail(404, "جلسه پیدا نشد");
      const body = await parseBody(c, MeetingPatch);
      const [lead] = await db.select({ id: leads.id, requestId: leads.requestId }).from(leads).where(eq(leads.id, id));
      const [cur] = await db.select().from(leadMeetings).where(eq(leadMeetings.id, mid));
      if (!lead || !cur || cur.leadId !== id) fail(404, "جلسه پیدا نشد");
      if (cur.status === "held" || cur.status === "cancelled") fail(409, "جلسهٔ پایان‌یافته قابل تغییر نیست");
      let status: MeetingStatus = cur.status, scheduledAt = cur.scheduledAt, note: string | null = null;
      if (body.status) {
        status = body.status;
        note = body.status === "held" ? "جلسه برگزار شد" : "جلسه لغو شد";
      } else if (body.scheduledAt !== undefined) {
        scheduledAt = body.scheduledAt ? new Date(body.scheduledAt) : null;
        status = scheduledAt ? "scheduled" : "pending_schedule";
        note = !scheduledAt ? "زمان جلسه برداشته شد" : cur.scheduledAt ? "زمان جلسه تغییر کرد" : "زمان جلسه تعیین شد";
      }
      await db.transaction(async (tx) => {
        await tx.update(leadMeetings).set({
          status, scheduledAt, updatedAt: new Date(),
          ...(body.notes !== undefined ? { notes: body.notes || null } : {}),
          ...(body.result !== undefined ? { result: body.result || null } : {}),
        }).where(eq(leadMeetings.id, mid));
        if (note) await recordLeadEvents(tx, [{ leadId: id, requestId: lead.requestId, type: "meeting", actorId: c.var.user.id, note }]);
      });
      return c.json({ ok: true });
    })

    /** جابه‌جایی مرحله / تغییر کارشناس. «موفق» مستقل از ثبت جزئیات توافق ممکن است؛ برگرداندنِ موفق فقط تا پیش از ثبت توافق مجاز است. */
    .patch("/:id", guardLead(db), async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "سرنخ پیدا نشد");
      const body = await parseBody(c, PatchBody);
      const [lead] = await db.select().from(leads).where(eq(leads.id, id));
      if (!lead) fail(404, "سرنخ پیدا نشد");
      if (body.ownerId !== undefined && !can(c.var.user.role, "requests.assign")) fail(403, "فقط مدیر می‌تواند مسئول سرنخ را عوض کند");
      if (body.ownerId) await assertAssignable(db, body.ownerId);
      if (lead.stage === "won" && body.stage && body.stage !== "won") {
        const [existingDeal] = await db.select({ id: deals.id }).from(deals).where(eq(deals.leadId, id)).limit(1);
        if (existingDeal) fail(400, "سرنخ دارای توافق ثبت‌شده را نمی‌شود برگرداند", { stage: "توافق ثبت شده" });
      }
      if (body.stage === "lost" && !body.loseReason) fail(400, "دلیل شکست را وارد کنید", { loseReason: "الزامی است" });
      const leavingWon = lead.stage === "won" && !!body.stage && body.stage !== "won";
      await db.transaction(async (tx) => {
      await tx.update(leads).set({
        ...(body.stage ? {
          stage: body.stage,
          loseReason: body.stage === "lost" ? body.loseReason! : null,
          ...(body.stage === "won" ? { loseNote: null, nextFollowUpAt: null } : {}),
          ...(body.stage === "lost" ? { nextFollowUpAt: null } : {}),
          ...(leavingWon ? { wonEstimatedAmount: null, wonNote: null } : {}),
        } : {}),
        ...(!leavingWon && body.wonEstimatedAmount !== undefined ? { wonEstimatedAmount: body.wonEstimatedAmount } : {}),
        ...(!leavingWon && body.wonNote !== undefined ? { wonNote: body.wonNote || null } : {}),
        ...(body.ownerId !== undefined ? { ownerId: body.ownerId } : {}),
        ...(body.winProbability !== undefined ? { winProbability: body.winProbability } : {}),
      }).where(eq(leads.id, id));
      const events = [];
      if (body.stage && body.stage !== lead.stage) {
        const stageNote = body.stage === "lost"
          ? (body.loseReason ?? null)
          : body.stage === "won"
            ? (body.wonNote || null)
            : null;
        events.push({ leadId: id, requestId: lead.requestId, type: "stage" as const, fromStage: lead.stage, toStage: body.stage, actorId: c.var.user.id, note: stageNote });
      }
      if (body.ownerId !== undefined && body.ownerId !== lead.ownerId) events.push({ leadId: id, requestId: lead.requestId, type: "owner" as const, fromOwner: lead.ownerId, toOwner: body.ownerId, actorId: c.var.user.id });
      if (body.winProbability !== undefined && body.winProbability !== lead.winProbability) {
        events.push({ leadId: id, requestId: lead.requestId, type: "probability" as const, actorId: c.var.user.id, note: body.winProbability == null ? "cleared" : String(body.winProbability) });
      }
      await recordLeadEvents(tx, events);
      await audit(tx, { actorId: c.var.user.id, action: "update", entity: "lead", entityId: id, before: { stage: lead.stage, ownerId: lead.ownerId, winProbability: lead.winProbability, wonEstimatedAmount: lead.wonEstimatedAmount, wonNote: lead.wonNote }, after: body });
      });
      return c.json({ ok: true });
    })

    /**
     * بایگانی سرنخ‌های فعالِ قدیمی (فقط ادمین): سرنخی که در `days` روز اخیر ساخته نشده و هیچ تماس، یادداشت، رویداد یا جلسه‌ای هم نداشته
     * از پایپ‌لاین، داشبورد و صف تماس بیرون می‌رود و پیگیری‌اش پاک می‌شود. خود سرنخ و تأمین‌کننده حذف نمی‌شوند. پیش‌فرض dryRun است.
     * `leadIds` سرنخ‌های مشخص را بدون شرط فعالیت هم بایگانی می‌کند.
     */
    .post("/archive-stale", async (c) => {
      if (!can(c.var.user.role, "settings.manage")) fail(403, "فقط ادمین می‌تواند سرنخ‌ها را بایگانی کند");
      if (!c.req.header("content-type")?.toLowerCase().startsWith("application/json")) fail(415, "قالب درخواست باید JSON باشد");
      const raw = await c.req.json().catch(() => fail(400, "بدنهٔ درخواست نامعتبر است")) as Record<string, unknown>;
      const hasLeadIdsKey = Object.prototype.hasOwnProperty.call(raw, "leadIds");
      const parsed = z.object({
        dryRun: z.boolean().default(true),
        days: z.number().int().min(1).max(365).default(7),
        leadIds: z.array(z.string().refine(isUuid)).max(200).optional(),
      }).safeParse(raw);
      if (!parsed.success) fail(400, "ورودی نامعتبر است");
      const body = parsed.data;
      const target: ArchiveStaleOpts["target"] = hasLeadIdsKey
        ? (body.leadIds?.length ? "lead_ids" : "noop")
        : "stale_rule";
      const since = new Date(Date.now() - body.days * 86_400_000).toISOString();
      const opts: ArchiveStaleOpts = {
        days: body.days,
        target,
        leadIds: body.leadIds,
        reason: "بایگانی خودکار سرنخ‌های راکد از پایپ‌لاین",
      };
      const cnt = await countStaleLeads(db, opts, since);
      const empty: { id: string; code: string; message: string }[] = [];
      if (body.dryRun) return c.json({ dryRun: true, ...cnt, blocked: 0, archived: 0, blockedItems: empty, noop: target === "noop" });
      if (target === "noop") return c.json({ dryRun: false, ...cnt, archived: 0, blocked: 0, blockedItems: empty, noop: true });
      const result = await db.transaction(async (tx) => runArchiveStale(tx, c.var.user.id, opts, since));
      return c.json({ dryRun: false, ...cnt, archived: result.archived.length, blocked: result.blocked.length, blockedItems: result.blocked });
    })

    /** تغییر مسئول چند سرنخ با هم (فقط مدیر). */
    .post("/assign", async (c) => {
      if (!can(c.var.user.role, "requests.assign")) fail(403, "فقط مدیر می‌تواند سرنخ‌ها را اساین کند");
      const body = await parseBody(c, z.object({ leadIds: z.array(z.string().refine(isUuid)).min(1).max(200), ownerId: z.string().refine(isUuid, "شناسهٔ کارشناس نامعتبر است") }));
      await assertAssignable(db, body.ownerId);
      const rows = await db.select({ id: leads.id, requestId: leads.requestId, ownerId: leads.ownerId }).from(leads).where(inArray(leads.id, body.leadIds));
      const changing = rows.filter((r) => r.ownerId !== body.ownerId);
      await db.transaction(async (tx) => {
        if (changing.length) {
          await tx.update(leads).set({ ownerId: body.ownerId }).where(inArray(leads.id, changing.map((r) => r.id)));
          await recordLeadEvents(tx, changing.map((r) => ({ leadId: r.id, requestId: r.requestId, type: "owner" as const, fromOwner: r.ownerId, toOwner: body.ownerId, actorId: c.var.user.id })));
        }
        await audit(tx, { actorId: c.var.user.id, action: "assign_bulk", entity: "lead", after: { ownerId: body.ownerId, count: changing.length } });
      });
      return c.json({ moved: changing.length, unchanged: rows.length - changing.length });
    })

    /** پیش‌نمایش خروج از پایپ‌لاین برای مودال هوشمند. */
    .get("/:id/unpipeline-preview", guardLead(db), async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "سرنخ پیدا نشد");
      return c.json(await buildUnpipelinePreview(db, c.var.user, id));
    })

    /** خارج کردن از پایپ‌لاین بدون حذف سابقه (بایگانی نرم). */
    .post("/:id/unpipeline", guardLead(db), async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "سرنخ پیدا نشد");
      const body = await parseBody(c, z.object({
        reason: z.string().trim().min(3).max(500).optional(),
        version: z.string().trim().min(5).max(512),
      }));
      await db.transaction(async (tx) => {
        await validateAndUnpipelineLead(tx, c.var.user, id, body);
        await unpipelineLead(tx, id, c.var.user.id, { reason: body.reason });
      });
      return c.json({ ok: true });
    })

    /** حذف دائم سرنخ از پایپ‌لاین (توافق‌دارها ممنوع؛ تماس‌ها روی تأمین‌کننده حفظ می‌شوند). */
    .delete("/:id", guardLead(db), async (c) => {
      const id = c.req.param("id");
      if (!isUuid(id)) fail(404, "سرنخ پیدا نشد");
      await db.transaction(async (tx) => {
        const [lead] = await tx.select().from(leads).where(eq(leads.id, id)).for("update");
        if (!lead) fail(404, "سرنخ پیدا نشد");
        if (!can(c.var.user.role, "leads.delete")) {
          const hadHistory = await leadHistoryExists(tx, id);
          if (hadHistory) fail(403, "فقط مدیران می‌توانند سرنخ دارای سابقه را حذف دائم کنند؛ از آرشیو استفاده کنید");
        }
        const [dealRow] = await tx.select({ id: deals.id }).from(deals).where(eq(deals.leadId, id)).limit(1);
        if (dealRow) fail(409, "برای این سرنخ توافق ثبت شده است و قابل حذف دائم نیست");
        await tx.update(callLogs).set({ leadId: null }).where(eq(callLogs.leadId, id));
        await audit(tx, {
          actorId: c.var.user.id, action: "delete", entity: "lead", entityId: id,
          before: {
            requestId: lead.requestId, supplierId: lead.supplierId, stage: lead.stage,
            ownerId: lead.ownerId, archivedAt: lead.archivedAt?.toISOString() ?? null,
          },
        });
        await tx.delete(leads).where(eq(leads.id, id));
      });
      return c.json({ ok: true });
    });

  mountLeadCollab(app, deps);
  return app;
}
