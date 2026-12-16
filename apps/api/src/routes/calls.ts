import { leadScope, visibleLead } from "../auth/request-scope";
import { Hono } from "hono";
import { and, eq, gte, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { CALL_OUTCOMES, UNANSWERED, can, tehranDayBounds, type CallOutcome } from "@triboon/shared";
import { contactToDto } from "../lib/contact-dto";
import { callLogs, contacts, leads } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { requireAuth, requirePerm } from "../auth/middleware";
import { toIso, tsParam } from "../lib/time";
import { recordLeadEvents } from "../lib/lead-events";
import { tagCallEvent } from "../lib/lead-call-tag";
import { readSetting } from "./settings";

const DAY = 86_400_000;
const FRESH_LIMIT = 30;
const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

const LogBody = z.object({
  leadId: z.string().refine(isUuid, "شناسهٔ سرنخ نامعتبر است"),
  outcome: z.enum(CALL_OUTCOMES),
  note: z.string().trim().max(2000).optional(),
  contactId: z.string().refine(isUuid).nullable().optional(),
  /** undefined = پیش‌فرض بر اساس نتیجه، null = بدون پیگیری، عدد = چند روز بعد */
  followUpDays: z.number().int().min(0).max(365).nullable().optional(),
  /** زمان دقیق پیگیری (مثلاً «یک ساعت دیگر»)؛ بر followUpDays مقدم است */
  followUpAt: z.string().datetime().optional(),
  stage: z.enum(["contacted", "negotiating", "meeting", "draft", "lost"]).optional(),
  loseReason: z.string().trim().max(200).optional(),
});

/** پیگیری‌ها ساعت ۱۰ صبح به وقت تهران (UTC+3:30) تنظیم می‌شوند. */
const followUpAt = (now: Date, days: number) => {
  const { start } = tehranDayBounds(new Date(now.getTime() + days * DAY));
  return new Date(start.getTime() + (10 * 60) * 60_000);
};

/** زمان دقیق پیگیری باید از چند دقیقهٔ قبل تا یک سال بعد باشد. */
export function validFollowUp(iso: string, now: Date): Date {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime()) || t.getTime() < now.getTime() - 5 * 60_000 || t.getTime() > now.getTime() + 366 * DAY) fail(400, "زمان پیگیری نامعتبر است", { followUpAt: "باید از الان تا یک سال بعد باشد" });
  return t;
}

const ANSWERED_SQL = sql`outcome not in ('no_answer','unreachable','unknown')`;

export function callRoutes(deps: AppDeps) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .use(requireAuth(deps), requirePerm("pipeline.work"))

    /** صف تماس امروز: پیگیری‌های رسیده/عقب‌افتاده + سرنخ‌های تازه که هنوز کسی پاسخ نگرفته. */
    .get("/queue", async (c) => {
      const me = c.var.user.id;
      const { end } = tehranDayBounds(new Date());
      // مدیر/ادمین می‌توانند صف کل تیم را ببینند؛ بقیه فقط سرنخ‌های خودشان و بی‌صاحب
      const all = c.req.query("scope") === "all" && can(c.var.user.role, "settings.view");
      const ownerCond = all ? sql`true` : sql`(l.owner_id is null or l.owner_id = ${me})`;
      const select = sql`
        select l.id lead_id, l.stage, l.next_follow_up_at, s.id supplier_id, s.name supplier, s.domain, s.do_not_contact,
               r.title request_title, r.code request_code, o.name organization,
               ct.id contact_id, ct.name contact_name, ct.phone, ct.phone_extension, ct.channel,
               k.calls, lc.called_at last_at, lc.outcome last_outcome, lc.note last_note, lc.by_name last_by, lc.by_id last_by_id
        from leads l
        join suppliers s on s.id = l.supplier_id
        join barter_requests r on r.id = l.request_id
        left join organizations o on o.id = r.organization_id
        left join lateral (select count(*)::int calls from call_logs where lead_id = l.id) k on true
        left join lateral (select cl.called_at, cl.outcome, cl.note, u.name by_name, u.id by_id from call_logs cl
                           left join users u on u.id = cl.user_id where cl.supplier_id = s.id and ${visibleLead(c.var.user, sql`cl.lead_id`)}
                           order by cl.called_at desc nulls last, cl.id desc limit 1) lc on true
        left join lateral (select id, name, phone, phone_extension, channel from contacts where supplier_id = s.id
                           order by (phone is not null) desc, id limit 1) ct on true
        where not s.do_not_contact and l.stage not in ('won','lost') and l.archived_at is null
          and ${ownerCond} and ${leadScope(c.var.user)}`;
      type Row = {
        lead_id: string; stage: string; next_follow_up_at: string | null; supplier_id: string; supplier: string; domain: string | null;
        request_title: string; request_code: string; organization: string | null; contact_id: string | null; contact_name: string | null;
        phone: string | null; phone_extension: string | null; channel: string | null; calls: number; last_at: string | null; last_outcome: string | null;
        last_note: string | null; last_by: string | null; last_by_id: string | null;
      };
      const nowTs = tsParam(new Date());
      const [due, later, fresh] = await Promise.all([
        db.execute<Row>(sql`${select} and l.next_follow_up_at <= ${nowTs} order by l.next_follow_up_at limit 100`),
        db.execute<Row>(sql`${select} and l.next_follow_up_at > ${nowTs} and l.next_follow_up_at < ${tsParam(end)} order by l.next_follow_up_at limit 100`),
        db.execute<Row>(sql`${select} and l.next_follow_up_at is null and l.stage in ('queued','new')
                            order by k.calls asc, lc.called_at asc nulls first limit ${FRESH_LIMIT}`),
      ]);
      const shape = (r: Row) => ({
        leadId: r.lead_id, stage: r.stage, nextFollowUpAt: toIso(r.next_follow_up_at),
        supplier: { id: r.supplier_id, name: r.supplier, domain: r.domain },
        request: { title: r.request_title, code: r.request_code, organization: r.organization },
        contact: r.contact_id ? {
          ...contactToDto({
            id: r.contact_id, name: r.contact_name, role: null, phone: r.phone, phoneRaw: null,
            phoneExtension: r.phone_extension, attnName: null, channel: (r.channel ?? "tel") as "tel" | "whatsapp" | "meet",
          }),
        } : null,
        calls: r.calls,
        lastCall: r.last_at || r.last_outcome ? {
          at: toIso(r.last_at), outcome: r.last_outcome, note: r.last_note, by: r.last_by,
          // برای هشدار «همکار دیگری اخیراً تماس گرفته»
          byOther: !!r.last_by_id && r.last_by_id !== me,
        } : null,
      });
      return c.json({ due: due.map(shape), later: later.map(shape), fresh: fresh.map(shape) });
    })

    .post("/", async (c) => {
      const body = await parseBody(c, LogBody);
      const me = c.var.user;
      const now = new Date();
      const [lead] = await db.select().from(leads).where(and(eq(leads.id, body.leadId), visibleLead(me, leads.id)));
      if (!lead) fail(404, "سرنخ پیدا نشد");
      if (body.contactId) {
        const [ct] = await db.select({ supplierId: contacts.supplierId }).from(contacts).where(eq(contacts.id, body.contactId));
        if (!ct || ct.supplierId !== lead.supplierId) fail(400, "مخاطب متعلق به این تأمین‌کننده نیست", { contactId: "نامعتبر" });
      }
      if (body.stage === "lost" && !body.loseReason) fail(400, "دلیل شکست را وارد کنید", { loseReason: "الزامی است" });

      const outcome = body.outcome as CallOutcome;
      const unanswered = UNANSWERED.includes(outcome);
      const defaultDays = unanswered ? Number(await readSetting(db, "calls.noAnswerFollowUpDays")) : null;
      const days = body.followUpDays === undefined ? defaultDays : body.followUpDays;
      const nextFollowUpAt = body.stage === "lost" ? null : body.followUpAt ? validFollowUp(body.followUpAt, now) : days === null ? null : followUpAt(now, days);

      // ثبت تماس و انتقال مرحله یک تراکنش‌اند؛ قفل ردیف سرنخ، تماس‌های هم‌زمان را پشت‌سرهم می‌کند
      const result = await db.transaction(async (tx) => {
        const [cur] = await tx.select().from(leads).where(and(eq(leads.id, lead.id), visibleLead(me, leads.id))).for("update");
        if (!cur) fail(404, "سرنخ پیدا نشد");
        // ثبت تکراری (دابل‌کلیک، تلاش دوباره): همان تماس یکسانِ ۱۰ ثانیهٔ اخیر دوباره ثبت نمی‌شود
        const [dup] = await tx.select({ id: callLogs.id }).from(callLogs).where(and(
          eq(callLogs.leadId, cur.id), eq(callLogs.userId, me.id), eq(callLogs.outcome, outcome),
          body.note ? eq(callLogs.note, body.note) : isNull(callLogs.note), gte(callLogs.createdAt, new Date(now.getTime() - 10_000)),
        )).limit(1);
        if (dup) return { id: dup.id, stage: cur.stage as string, duplicate: true };

        // اولین تماس (حتی بی‌جواب) سرنخِ «در صف تماس» را «پیگیری» می‌کند؛ مرحله‌های بالاتر دست نمی‌خورند.
        // مرحلهٔ صریح کاربر مقدم است. مرحله از ردیف قفل‌شده خوانده می‌شود، نه از خواندن پیش از تراکنش.
        const autoStage = ["queued", "new"].includes(cur.stage) ? "contacted" : undefined;
        const stage = body.stage ?? autoStage;
        const [row] = await tx.insert(callLogs).values({
          leadId: cur.id, supplierId: cur.supplierId, contactId: body.contactId ?? null, userId: me.id,
          calledAt: now, outcome, note: body.note || null, source: "manual",
        }).returning({ id: callLogs.id });
        await tx.update(leads).set({
          nextFollowUpAt,
          ownerId: cur.ownerId ?? me.id,
          ...(stage ? { stage, loseReason: stage === "lost" ? body.loseReason! : null, loseNote: stage === "lost" ? body.note || null : null } : {}),
        }).where(eq(leads.id, cur.id));
        const events = [];
        if (stage && stage !== cur.stage) {
          events.push({
            leadId: cur.id, requestId: cur.requestId, type: "stage" as const, fromStage: cur.stage, toStage: stage, actorId: me.id,
            note: stage === "lost" ? tagCallEvent(row.id, { loseReason: body.loseReason! }) : tagCallEvent(row.id),
          });
        }
        if (!cur.ownerId) events.push({ leadId: cur.id, requestId: cur.requestId, type: "owner" as const, toOwner: me.id, actorId: me.id, note: tagCallEvent(row.id) });
        if (nextFollowUpAt) events.push({ leadId: cur.id, requestId: cur.requestId, type: "follow_up" as const, actorId: me.id, note: tagCallEvent(row.id, { at: nextFollowUpAt.toISOString() }) });
        await recordLeadEvents(tx, events);
        return { id: row.id, stage: (stage ?? cur.stage) as string, duplicate: false };
      });
      const call = result;
      return c.json({ id: call.id, nextFollowUpAt: call.duplicate ? null : nextFollowUpAt?.toISOString() ?? null, stage: call.stage, ...(call.duplicate ? { duplicate: true } : {}) }, call.duplicate ? 200 : 201);
    })

    .get("/stats", async (c) => {
      const me = c.var.user.id;
      const { start, end } = tehranDayBounds(new Date());
      const since = new Date(Date.now() - 30 * DAY);
      const [row] = await db.execute<{ mine: number; everyone: number; answered30: number; total30: number; due: number }>(sql`
        select (select count(*) from call_logs where user_id = ${me} and called_at >= ${tsParam(start)} and called_at < ${tsParam(end)})::int mine,
               (select count(*) from call_logs where called_at >= ${tsParam(start)} and called_at < ${tsParam(end)})::int everyone,
               (select count(*) from call_logs where called_at >= ${tsParam(since)} and ${ANSWERED_SQL})::int answered30,
               (select count(*) from call_logs where called_at >= ${tsParam(since)})::int total30,
               (select count(*) from leads l join suppliers s on s.id = l.supplier_id
                 where l.next_follow_up_at <= now() and l.stage not in ('won','lost') and l.archived_at is null and not s.do_not_contact
                   and (l.owner_id is null or l.owner_id = ${me}) and ${leadScope(c.var.user)})::int due`);
      const stages = await db.execute<{ stage: string; n: number }>(sql`select stage, count(*)::int n from leads l where archived_at is null and ${leadScope(c.var.user)} group by stage`);
      return c.json({
        callsToday: { mine: row.mine, everyone: row.everyone },
        target: Number(await readSetting(db, "calls.dailyTarget")),
        answerRate30d: row.total30 ? row.answered30 / row.total30 : null,
        calls30d: row.total30,
        dueCount: row.due,
        stages: Object.fromEntries(stages.map((s) => [s.stage, s.n])),
      });
    });
}
