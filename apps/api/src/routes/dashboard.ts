import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { OUTCOME_LABELS, can, periodOfInstant, tehranDayBounds, type CallOutcome, type DashboardDto } from "@triboon/shared";
import type { AppDeps, AppEnv } from "../context";
import { requireAuth, requirePerm } from "../auth/middleware";
import { toIso, tsParam } from "../lib/time";
import { LEAD_SELECT, toLeadCard, type LeadRow } from "./requests";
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
      const { end } = tehranDayBounds(new Date());
      const own = seeAll ? sql`true` : sql`(l.owner_id is null or l.owner_id = ${me.id})`;

      const [k] = await db.execute<{ active: number; talk: number; due: number; deals: number; value: string }>(sql`
        select (select count(*)::int from leads l where l.stage not in ('won','lost') and ${own}) active,
               (select count(*)::int from leads l where l.stage in ('negotiating','draft') and ${own}) talk,
               (select count(*)::int from leads l join suppliers s on s.id = l.supplier_id where l.stage not in ('won','lost') and not s.do_not_contact
                  and l.next_follow_up_at < ${tsParam(end)} and ${own}) due,
               (select count(*)::int from deals where period = ${period}) deals,
               (select coalesce(sum(dl.amount), 0)::text from deal_lines dl join deals d on d.id = dl.deal_id where d.period = ${period}) value`);
      const [f] = await db.execute<{ leads: number; called: number; talking: number; deals: number }>(sql`
        select count(*)::int leads,
               count(*) filter (where exists (select 1 from call_logs cl where cl.lead_id = l.id))::int called,
               count(*) filter (where l.stage in ('negotiating','draft','won'))::int talking,
               (select count(*)::int from deals) deals
        from leads l`);

      const followUps = ops
        ? (await db.execute<LeadRow>(sql`${LEAD_SELECT} join suppliers sx on sx.id = l.supplier_id
            where l.stage not in ('won','lost') and l.next_follow_up_at is not null and not sx.do_not_contact and ${own}
            order by l.next_follow_up_at asc limit 6`)).map(toLeadCard)
        : [];
      const reqRows = await db.execute<{ id: number }>(sql`select id from barter_requests order by id desc limit 5`);
      const requests = ops ? await Promise.all(reqRows.map(async (r) => {
        // همان قالب فهرست نیازها؛ از مسیر داخلی نمی‌گذریم تا دوباره‌کاری نشود
        const [row] = await db.execute<any>(sql`
          select r.id, r.code, r.title, r.organization_id, o.name organization, r.purpose, p.name product, coalesce(ct.name, pc.name) category,
                 r.quantity, r.estimated_value::text, r.created_at,
                 (select count(*)::int from leads l where l.request_id = r.id) total,
                 (select count(*)::int from leads l where l.request_id = r.id and l.stage not in ('won','lost')) active,
                 (select count(*)::int from leads l where l.request_id = r.id and l.stage = 'won') won,
                 (select count(*)::int from leads l where l.request_id = r.id and l.stage = 'lost') lost
          from barter_requests r left join organizations o on o.id = r.organization_id left join products p on p.id = r.product_id
          left join categories ct on ct.id = r.category_id left join categories pc on pc.id = p.category_id where r.id = ${r.id}`);
        return {
          id: row.id, code: row.code, title: row.title, organizationId: row.organization_id, organization: row.organization, purpose: row.purpose,
          product: row.product, category: row.category, quantity: row.quantity, estimatedValue: row.estimated_value ? Number(row.estimated_value) : null,
          createdAt: toIso(row.created_at)!, leads: { total: row.total, active: row.active, won: row.won, lost: row.lost },
        };
      })) : [];

      const activity = ops ? (await db.execute<{ kind: "call" | "deal"; at: string | null; supplier: string; outcome: string | null; by: string | null; total: string | null }>(sql`
        (select 'call' kind, cl.called_at at, s.name supplier, cl.outcome::text outcome, u.name by, null::text total
           from call_logs cl join suppliers s on s.id = cl.supplier_id left join users u on u.id = cl.user_id
           where cl.called_at is not null and cl.source = 'manual' order by cl.called_at desc limit 8)
        union all
        (select 'deal', d.created_at, s.name, null, u.name, (select sum(amount)::text from deal_lines where deal_id = d.id)
           from deals d join suppliers s on s.id = d.supplier_id left join users u on u.id = d.specialist_id
           where d.source = 'manual' order by d.created_at desc limit 8)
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
          { label: "توافق‌های ثبت‌شده (کل)", n: f.deals },
        ],
        followUps, requests, activity,
      };
      return c.json(out);
    });
}
