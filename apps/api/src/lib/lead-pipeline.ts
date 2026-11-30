import { and, eq, sql } from "drizzle-orm";
import { leads } from "../db/schema";
import type { Db } from "../db/client";
import { recordLeadEvents } from "./lead-events";
import { audit } from "./audit";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** سرنخ بدون سابقه: مرحله queued؛ با سابقه: مرحله فعلی حفظ می‌شود. */
export async function leadHistoryExists(tx: Tx, leadId: string): Promise<boolean> {
  const [r] = await tx.execute<{ n: number }>(sql`
    select (exists (select 1 from call_logs where lead_id = ${leadId}::uuid)
      or exists (select 1 from lead_notes where lead_id = ${leadId}::uuid)
      or exists (select 1 from lead_meetings where lead_id = ${leadId}::uuid)
      or exists (select 1 from lead_events where lead_id = ${leadId}::uuid and type not in ('created','unarchived')))::int n`);
  return (r?.n ?? 0) > 0;
}

export async function unpipelineLead(tx: Tx, leadId: string, actorId: string) {
  const [lead] = await tx.select().from(leads).where(eq(leads.id, leadId)).for("update");
  if (!lead || lead.archivedAt) return null;
  await tx.update(leads).set({ archivedAt: new Date(), nextFollowUpAt: null }).where(eq(leads.id, leadId));
  await recordLeadEvents(tx, [{ leadId, requestId: lead.requestId, type: "archived", actorId, fromStage: lead.stage }]);
  await audit(tx, { actorId, action: "unpipeline", entity: "lead", entityId: leadId, before: { archivedAt: null, stage: lead.stage }, after: { archivedAt: true } });
  return lead;
}

/** بازفعال‌سازی سرنخ بایگانی‌شده برای همان نیاز/تأمین‌کننده؛ یا ساخت سرنخ تازه. */
export async function ensureActiveLead(
  tx: Tx,
  opts: { requestId: number; supplierId: string; ownerId: string; actorId: string },
): Promise<{ id: string; reactivated: boolean; created: boolean }> {
  const [existing] = await tx.select().from(leads).where(and(eq(leads.requestId, opts.requestId), eq(leads.supplierId, opts.supplierId))).for("update");
  if (existing) {
    if (!existing.archivedAt) return { id: existing.id, reactivated: false, created: false };
    const hadHistory = await leadHistoryExists(tx, existing.id);
    const stage = hadHistory ? existing.stage : "queued";
    await tx.update(leads).set({ archivedAt: null, stage, nextFollowUpAt: null, ownerId: opts.ownerId }).where(eq(leads.id, existing.id));
    await recordLeadEvents(tx, [{ leadId: existing.id, requestId: opts.requestId, type: "unarchived", actorId: opts.actorId, toStage: stage, toOwner: opts.ownerId }]);
    return { id: existing.id, reactivated: true, created: false };
  }
  const [row] = await tx.insert(leads).values({
    requestId: opts.requestId, supplierId: opts.supplierId, ownerId: opts.ownerId, stage: "queued",
  }).returning({ id: leads.id });
  await recordLeadEvents(tx, [{ leadId: row.id, requestId: opts.requestId, type: "created", toStage: "queued", toOwner: opts.ownerId, actorId: opts.actorId }]);
  return { id: row.id, reactivated: false, created: true };
}