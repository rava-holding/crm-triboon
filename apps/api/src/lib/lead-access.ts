import { eq, sql } from "drizzle-orm";
import { can, type Role } from "@triboon/shared";
import { leads } from "../db/schema";
import { fail } from "../context";
import type { Db } from "../db/client";
import { unpipelineBusinessBlockers } from "./unpipeline-guard";

type Me = { id: string; role: Role };

/** دسترسی کار روی سرنخ: pipeline.work + مالک سرنخ یا مسئول نیاز یا مدیر/ادمین. */
export async function assertCanWorkLead(db: Db, me: Me, leadId: string) {
  if (!can(me.role, "pipeline.work")) fail(403, "دسترسی ندارید");
  const [row] = await db.execute<{ id: string; owner_id: string | null; request_id: number; assignee_id: string | null }>(sql`
    select l.id, l.owner_id, l.request_id, r.assignee_id
    from leads l join barter_requests r on r.id = l.request_id where l.id = ${leadId}::uuid`);
  if (!row) fail(404, "سرنخ پیدا نشد");
  if (can(me.role, "requests.assign")) return row;
  if (row.owner_id === me.id || row.assignee_id === me.id) return row;
  fail(403, "فقط مالک سرنخ، مسئول نیاز یا مدیر می‌تواند این کار را انجام دهد");
}

export async function loadLeadForPipeline(db: Db, leadId: string) {
  const [lead] = await db.select().from(leads).where(eq(leads.id, leadId));
  if (!lead) fail(404, "سرنخ پیدا نشد");
  return lead;
}

/** جلسهٔ باز: در انتظار زمان یا برنامه‌ریزی‌شده. */
export async function assertNoActiveMeetings(db: Db, leadId: string) {
  const blockers = await unpipelineBusinessBlockers(db, leadId);
  const meet = blockers.find((b) => b.code === "open_meeting");
  if (meet) fail(409, meet.message);
}

export async function assertCanUnpipeline(db: Db, me: Me, leadId: string) {
  const ctx = await assertCanWorkLead(db, me, leadId);
  const blockers = await unpipelineBusinessBlockers(db, leadId);
  if (blockers.length) fail(409, blockers[0]!.message);
  const lead = await loadLeadForPipeline(db, leadId);
  return { lead, ctx };
}

export function leadHasHistory(db: Db, leadId: string) {
  return db.execute<{ n: number }>(sql`
    select (exists (select 1 from call_logs where lead_id = ${leadId}::uuid)
      or exists (select 1 from lead_notes where lead_id = ${leadId}::uuid)
      or exists (select 1 from lead_meetings where lead_id = ${leadId}::uuid)
      or exists (select 1 from lead_events where lead_id = ${leadId}::uuid and type not in ('created','unarchived'))
      or exists (select 1 from lead_comments where lead_id = ${leadId}::uuid and deleted_at is null))::int as n`);
}