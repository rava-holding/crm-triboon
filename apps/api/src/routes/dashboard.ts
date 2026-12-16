import { leadScope, requestScope, visibleLead } from "../auth/request-scope";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { OUTCOME_LABELS, can, periodOfInstant, type CallOutcome, type DashboardDto } from "@triboon/shared";
import type { AppDeps, AppEnv } from "../context";
import { requireAuth, requirePerm } from "../auth/middleware";
import { toIso } from "../lib/time";
import { LEAD_SELECT, REQUEST_SELECT, toLeadCard, toRequestItem, type LeadRow, type ReqRow } from "./requests";
import { readSetting } from "./settings";

export function dashboardRoutes(deps: AppDeps) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .use(requireAuth(deps), requirePerm("dashboard.view"))
    .get("/", async (c) => {
      const me = c.var.user;
      const ops = can(me.role, "pipeline.work");
      const seeAll = can(me.role, "settings.view");
      const period = periodOfInstant(new Date());
      const personal = me.role === "specialist";
      const own = personal ? leadScope(me) : seeAll ? sql`true` : sql`(l.owner_id is null or l.owner_id = ${me.id})`;

      const dealScope = personal ? sql`d.specialist_id = ${me.id}` : sql`true`;
      const callScope = personal ? sql`cl.user_id = ${me.id} and ${visibleLead(me, sql`cl.lead_id`)}` : sql`true`;
      const [k] = await db.execute<{ active: number; talk: number; due: number; deals: number; value: string }>(sql`
        select (select count(*)::int from leads l where l.stage not in ('won','lost') and l.archived_at is null and ${own}) active,
               (select count(*)::int from leads l where l.stage in ('negotiating','meeting','draft') and l.archived_at is null and ${own}) talk,
               (select count(*)::int from leads l join suppliers s on s.id = l.supplier_id where l.stage not in ('won','lost') and l.archived_at is null and not s.do_not_contact
                  and l.next_follow_up_at <= now() and ${own}) due,
               (select count(*)::int from deals d where d.period = ${period} and ${dealScope}) deals,
               (select coalesce(sum(dl.amount), 0)::text from deal_lines dl join deals d on d.id = dl.deal_id where d.period = ${period} and ${dealScope}) value`);
      const [f] = await db.execute<{ leads: number; called: number; talking: number; deals: number }>(sql`
        select count(*)::int leads,
               count(*) filter (where exists (select 1 from call_logs cl where cl.lead_id = l.id and ${callScope}))::int called,
               count(*) filter (where l.stage in ('negotiating','meeting','draft') and l.archived_at is null)::int talking,
               (select count(*)::int from deals d where ${dealScope}) deals
        from leads l where l.archived_at is null and ${personal ? own : sql`true`}`);

      const followUps = ops
        ? (await db.execute<LeadRow>(sql`${LEAD_SELECT} join suppliers sx on sx.id = l.supplier_id
            where l.stage not in ('won','lost') and l.archived_at is null and l.next_follow_up_at is not null and not sx.do_not_contact and ${own}
            order by l.next_follow_up_at asc limit 6`)).map(toLeadCard)
        : [];
      const requests = ops ? (await db.execute<ReqRow>(sql`${REQUEST_SELECT} where ${requestScope(me, sql`r.id`)} order by r.id desc limit 5`)).map(toRequestItem) : [];

      const activity = ops ? (await db.execute<{ kind: "call" | "deal"; at: string | null; supplier: string; outcome: string | null; by: string | null; total: string | null }>(sql`
        (select 'call' kind, cl.called_at at, s.name supplier, cl.outcome::text outcome, u.name by, null::text total
           from call_logs cl join suppliers s on s.id = cl.supplier_id left join users u on u.id = cl.user_id
           where cl.called_at is not null and cl.source = 'manual' and ${callScope} order by cl.called_at desc limit 8)
        union all
        (select 'deal', d.created_at, s.name, null, u.name, (select sum(amount)::text from deal_lines where deal_id = d.id)
           from deals d join suppliers s on s.id = d.supplier_id left join users u on u.id = d.specialist_id
           where d.source = 'manual' and ${dealScope} order by d.created_at desc limit 8)
        order by at desc limit 8`)).map((a) => ({
          kind: a.kind, at: toIso(a.at), by: a.by,
          text: a.kind === "call" ? `${a.supplier} — ${OUTCOME_LABELS[a.outcome as CallOutcome] ?? a.outcome}` : `توافق با ${a.supplier} ثبت شد`,
        })) : [];

      const out: DashboardDto = {
        period, monthlyTarget: Number(await readSetting(db, "deals.monthlyTarget")),
        kpis: { activeLeads: k.active, inTalk: k.talk, dueNow: k.due, monthDeals: k.deals, monthDealsValue: Number(k.value) },
        funnel: [
          { label: "سرنخ‌های ثبت‌شده", n: f.leads },
          { label: "تماس برقرار شده", n: f.called },
          { label: "مذاکره یا توافق", n: f.talking },
          { label: personal ? "توافق‌های من" : "توافق‌های ثبت‌شده (کل)", n: f.deals },
        ],
        followUps, requests, activity,
      };
      return c.json(out);
    });
}
