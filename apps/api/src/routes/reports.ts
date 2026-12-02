import { Hono } from "hono";
import { sql } from "drizzle-orm";
import ExcelJS from "exceljs";
import { z } from "zod";
import {
  STAGES, can, periodOfIso, reportWindow, tehranIsoDate, tehranStartOf, type PerformanceReportDto, type PerformanceRow, type ReportRange, type StageId,
} from "@triboon/shared";
import type { AppDeps, AppEnv } from "../context";
import { fail } from "../context";
import { isUuid } from "../lib/validate";
import { tsParam } from "../lib/time";
import { requireAuth, requirePerm } from "../auth/middleware";
import { readSetting } from "./settings";

const Query = z.object({
  range: z.enum(["day", "week", "month", "all", "custom"]).default("month"),
  at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  userId: z.string().refine(isUuid).optional(),
});

const NOT_ANSWERED = sql`('no_answer','unreachable','unknown')`;
type N = number | string;
const num = (v: N | null | undefined) => Number(v ?? 0);

export async function buildPerformance(db: AppDeps["db"], q: z.infer<typeof Query>, onlyUser: string | null): Promise<PerformanceReportDto> {
  const at = q.at ?? tehranIsoDate(new Date());
  if (q.range === "custom" && (!q.from || !q.to || q.to < q.from)) fail(400, "بازهٔ سفارشی نامعتبر است");
  const w = reportWindow(q.range as ReportRange, at, q.from && q.to ? { from: q.from, to: q.to } : undefined);
  const start = tehranStartOf(w.from), end = tehranStartOf(w.to);
  const userId = onlyUser ?? q.userId ?? null;
  const uCond = (col: string) => (userId ? sql`and ${sql.raw(col)} = ${userId}` : sql``);

  const people = await db.execute<{ id: string; name: string; role: string; active: boolean }>(sql`
    select id, name, role, is_active active from users where role in ('admin','manager','specialist')
      and (is_active or id in (select owner_id from leads where owner_id is not null) or id in (select user_id from call_logs where user_id is not null) or id in (select specialist_id from deals where specialist_id is not null))
      ${userId ? sql`and id = ${userId}` : sql``} order by name`);

  const [calls, moves, assigned, deals, active, assignedReq] = await Promise.all([
    db.execute<{ uid: string; calls: N; answered: N; suppliers: N }>(sql`
      select user_id uid, count(*) calls, count(*) filter (where outcome not in ${NOT_ANSWERED}) answered, count(distinct supplier_id) suppliers
      from call_logs where called_at >= ${tsParam(start)} and called_at < ${tsParam(end)} and user_id is not null ${uCond("user_id")} group by user_id`),
    db.execute<{ uid: string; n: N }>(sql`select actor_id uid, count(*) n from lead_events where type in ('stage','deal') and at >= ${tsParam(start)} and at < ${tsParam(end)} and actor_id is not null ${uCond("actor_id")} group by actor_id`),
    db.execute<{ uid: string; n: N }>(sql`select to_owner uid, count(*) n from lead_events where type in ('created','owner') and to_owner is not null and at >= ${tsParam(start)} and at < ${tsParam(end)} ${uCond("to_owner")} group by to_owner`),
    db.execute<{ uid: string; n: N; value: N }>(sql`
      select d.specialist_id uid, count(distinct d.id) n, coalesce(sum(l.amount), 0) value from deals d left join deal_lines l on l.deal_id = d.id
      where d.deal_date >= ${w.from}::date and d.deal_date < ${w.to}::date and d.specialist_id is not null ${uCond("d.specialist_id")} group by d.specialist_id`),
    db.execute<{ uid: string; active: N; overdue: N }>(sql`
      select owner_id uid, count(*) filter (where stage not in ('won','lost') and archived_at is null) active,
             count(*) filter (where stage not in ('won','lost') and archived_at is null and next_follow_up_at < now()) overdue
      from leads where owner_id is not null ${uCond("owner_id")} group by owner_id`),
    db.execute<{ uid: string; n: N }>(sql`select assignee_id uid, count(*) n from barter_requests where assignee_id is not null and status in ('open','in_progress') and archived_at is null ${uCond("assignee_id")} group by assignee_id`),
  ]);
  const by = <T extends { uid: string }>(rows: T[]) => new Map(rows.map((r) => [r.uid, r]));
  const [mCalls, mMoves, mAssigned, mDeals, mActive, mReq] = [by(calls), by(moves), by(assigned), by(deals), by(active), by(assignedReq)];

  const users: PerformanceRow[] = people.map((p) => {
    const c = mCalls.get(p.id), d = mDeals.get(p.id), a = mActive.get(p.id);
    const callsN = num(c?.calls), ans = num(c?.answered);
    return {
      userId: p.id, name: p.name, role: p.role, active: p.active, calls: callsN, answered: ans, answerRate: callsN ? ans / callsN : null, suppliers: num(c?.suppliers),
      leadsAssigned: num(mAssigned.get(p.id)?.n), stageMoves: num(mMoves.get(p.id)?.n), deals: num(d?.n), dealsValue: num(d?.value),
      activeLeads: num(a?.active), overdue: num(a?.overdue), assignedRequests: num(mReq.get(p.id)?.n),
    };
  });
  const sum = (k: keyof Omit<PerformanceRow, "userId" | "name" | "role" | "active" | "answerRate">) => users.reduce((s, u) => s + u[k], 0);
  const totals = {
    calls: sum("calls"), answered: sum("answered"), answerRate: sum("calls") ? sum("answered") / sum("calls") : null, suppliers: sum("suppliers"),
    leadsAssigned: sum("leadsAssigned"), stageMoves: sum("stageMoves"), deals: sum("deals"), dealsValue: sum("dealsValue"),
    activeLeads: sum("activeLeads"), overdue: sum("overdue"), assignedRequests: sum("assignedRequests"),
  };

  // سری زمانی بر اساس روز تهران؛ برای بازهٔ طولانی به ماه شمسی تجمیع می‌شود
  const [callSeries, dealSeries] = await Promise.all([
    db.execute<{ day: string; calls: N; answered: N }>(sql`
      select (called_at at time zone 'Asia/Tehran')::date::text as day, count(*) calls, count(*) filter (where outcome not in ${NOT_ANSWERED}) answered
      from call_logs where called_at >= ${tsParam(start)} and called_at < ${tsParam(end)} ${uCond("user_id")} group by 1`),
    db.execute<{ day: string; n: N; value: N }>(sql`
      select d.deal_date::text as day, count(distinct d.id) n, coalesce(sum(l.amount), 0) value from deals d left join deal_lines l on l.deal_id = d.id
      where d.deal_date >= ${w.from}::date and d.deal_date < ${w.to}::date ${uCond("d.specialist_id")} group by 1`),
  ]);
  const spanDays = Math.round((end.getTime() - start.getTime()) / 86400_000);
  const granularity = spanDays > 62 ? "month" : "day";
  const series = new Map<string, { key: string; calls: number; answered: number; deals: number; dealsValue: number }>();
  const bucket = (day: string) => (granularity === "day" ? day : periodOfIso(day));
  const get = (day: string) => { const k = bucket(day); if (!series.has(k)) series.set(k, { key: k, calls: 0, answered: 0, deals: 0, dealsValue: 0 }); return series.get(k)!; };
  for (const r of callSeries) { const x = get(r.day); x.calls += num(r.calls); x.answered += num(r.answered); }
  for (const r of dealSeries) { const x = get(r.day); x.deals += num(r.n); x.dealsValue += num(r.value); }

  const stageRows = await db.execute<{ stage: StageId; n: N }>(sql`select stage, count(*) n from leads where archived_at is null ${uCond("owner_id")} group by stage`);
  const funnel = STAGES.map((s) => ({ stage: s.id, n: num(stageRows.find((r) => r.stage === s.id)?.n) }));

  const [rq] = await db.execute<{ open: N; in_progress: N; done: N; cancelled: N; unassigned: N; stale: N }>(sql`
    select count(*) filter (where status = 'open') open, count(*) filter (where status = 'in_progress') in_progress,
           count(*) filter (where status = 'done') done, count(*) filter (where status = 'cancelled') cancelled,
           count(*) filter (where assignee_id is null and status in ('open','in_progress')) unassigned,
           count(*) filter (where status = 'in_progress' and exists (select 1 from leads l where l.request_id = r.id and l.archived_at is null and l.stage not in ('won','lost'))
             and coalesce(greatest(
               (select max(e.at) from lead_events e where e.request_id = r.id),
               (select max(cl.called_at) from call_logs cl join leads l on l.id = cl.lead_id where l.request_id = r.id)), r.created_at) < now() - interval '7 days') stale
    from barter_requests r where r.archived_at is null ${userId ? sql`and r.assignee_id = ${userId}` : sql``}`);

  return {
    range: q.range, from: w.from, to: w.to, users, totals, granularity,
    series: [...series.values()].sort((a, b) => a.key.localeCompare(b.key)), funnel,
    requests: { open: num(rq.open), inProgress: num(rq.in_progress), done: num(rq.done), cancelled: num(rq.cancelled), unassigned: num(rq.unassigned), stale: num(rq.stale) },
    targets: { dailyCalls: Number(await readSetting(db, "calls.dailyTarget")), monthlyDeals: Number(await readSetting(db, "deals.monthlyTarget")) },
  };
}

export function reportRoutes(deps: AppDeps) {
  const { db } = deps;
  const parse = (c: { req: { query: () => Record<string, string> } }) => {
    const r = Query.safeParse(c.req.query());
    if (!r.success) fail(400, "پارامتر گزارش نامعتبر است");
    return r.data;
  };
  return new Hono<AppEnv>()
    .use(requireAuth(deps), requirePerm("reports.view"))

    /** گزارش عملکرد تیم؛ کارشناس فقط خودش را می‌بیند. */
    .get("/performance", async (c) => {
      const me = c.var.user;
      return c.json(await buildPerformance(db, parse(c), can(me.role, "settings.view") || me.role === "finance" ? null : me.id));
    })

    .get("/performance/export", requirePerm("commissions.manage"), async (c) => {
      const r = await buildPerformance(db, parse(c), null);
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("عملکرد تیم", { views: [{ rightToLeft: true }] });
      ws.columns = ["کارشناس", "تماس", "پاسخ‌داده", "نرخ پاسخ", "تأمین‌کنندهٔ یکتا", "سرنخ اساین‌شده", "جابه‌جایی مرحله", "توافق", "ارزش توافق (تومان)", "سرنخ فعال", "پیگیری عقب‌افتاده", "نیاز در دست"].map((header) => ({ header, width: 16 }));
      ws.getRow(1).font = { bold: true };
      for (const u of r.users) ws.addRow([u.name, u.calls, u.answered, u.answerRate === null ? "" : Math.round(u.answerRate * 100) / 100, u.suppliers, u.leadsAssigned, u.stageMoves, u.deals, u.dealsValue, u.activeLeads, u.overdue, u.assignedRequests]);
      const t = r.totals;
      ws.addRow(["جمع", t.calls, t.answered, t.answerRate === null ? "" : Math.round(t.answerRate * 100) / 100, t.suppliers, t.leadsAssigned, t.stageMoves, t.deals, t.dealsValue, t.activeLeads, t.overdue, t.assignedRequests]).font = { bold: true };
      ws.getColumn(9).numFmt = "#,##0";
      return new Response(Buffer.from(await wb.xlsx.writeBuffer()), { headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": `attachment; filename="performance-${r.from}_${r.to}.xlsx"`,
      } });
    });
}
