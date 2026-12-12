import { and, eq, sql } from "drizzle-orm";
import { leads } from "../db/schema";
import type { Db } from "../db/client";
import { resolveReactivateOwnerTx } from "./unpipeline";
import { recordLeadEvents } from "./lead-events";
import { audit } from "./audit";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** سرنخ بدون سابقه: مرحله queued؛ با سابقه: مرحله فعلی حفظ می‌شود. */
export async function leadHistoryExists(db: Tx | Db, leadId: string): Promise<boolean> {
  const [r] = await db.execute<{ n: number }>(sql`
    select (exists (select 1 from call_logs where lead_id = ${leadId}::uuid)
      or exists (select 1 from lead_notes where lead_id = ${leadId}::uuid)
      or exists (select 1 from lead_meetings where lead_id = ${leadId}::uuid)
      or exists (select 1 from lead_comments where lead_id = ${leadId}::uuid and deleted_at is null)
      or exists (select 1 from lead_events where lead_id = ${leadId}::uuid and type not in ('created','unarchived')))::int n`);
  return (r?.n ?? 0) > 0;
}

function formatFollowUpIso(iso: string) {
  try {
    return new Intl.DateTimeFormat("fa-IR", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Tehran" }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export async function unpipelineLead(tx: Tx, leadId: string, actorId: string, opts?: { reason?: string }) {
  const [lead] = await tx.select().from(leads).where(eq(leads.id, leadId)).for("update");
  if (!lead || lead.archivedAt) return null;
  const clearedFollowUp = lead.nextFollowUpAt;
  await tx.update(leads).set({ archivedAt: new Date(), nextFollowUpAt: null }).where(eq(leads.id, leadId));
  const noteParts: string[] = [];
  const reason = opts?.reason?.trim();
  if (reason) noteParts.push(`دلیل: ${reason}`);
  if (clearedFollowUp) noteParts.push(`پیگیری ${formatFollowUpIso(clearedFollowUp.toISOString())} از صف فعال خارج شد`);
  await recordLeadEvents(tx, [{
    leadId, requestId: lead.requestId, type: "archived", actorId, fromStage: lead.stage,
    note: noteParts.length ? noteParts.join(" · ") : null,
  }]);
  await audit(tx, {
    actorId, action: "unpipeline", entity: "lead", entityId: leadId,
    before: { archivedAt: null, stage: lead.stage, nextFollowUpAt: clearedFollowUp?.toISOString() ?? null },
    after: { archivedAt: true, reason: reason ?? null },
  });
  return lead;
}

/** بازفعال‌سازی سرنخ بایگانی‌شده برای همان نیاز/تأمین‌کننده؛ یا ساخت سرنخ تازه. */
export async function ensureActiveLead(
  tx: Tx,
  opts: { requestId: number; supplierId: string; ownerId: string; actorId: string; /** فقط برای insert تازه؛ پیش‌فرض queued */ stageOnNew?: import("@triboon/shared").ActiveStageId },
): Promise<{ id: string; reactivated: boolean; created: boolean }> {
  const [existing] = await tx.select().from(leads).where(and(eq(leads.requestId, opts.requestId), eq(leads.supplierId, opts.supplierId))).for("update");
  if (existing) {
    if (!existing.archivedAt) return { id: existing.id, reactivated: false, created: false };
    const hadHistory = await leadHistoryExists(tx, existing.id);
    const stage = hadHistory ? existing.stage : "queued";
    const owner = await resolveReactivateOwnerTx(tx, existing.ownerId, opts.ownerId);
    await tx.update(leads).set({ archivedAt: null, stage, nextFollowUpAt: null, ownerId: owner.ownerId }).where(eq(leads.id, existing.id));
  const events: Parameters<typeof recordLeadEvents>[1] = [{ leadId: existing.id, requestId: opts.requestId, type: "unarchived", actorId: opts.actorId, toStage: stage, toOwner: owner.ownerId }];
    if (owner.changed && owner.previousOwnerId) {
      events.push({
        leadId: existing.id, requestId: opts.requestId, type: "owner", actorId: opts.actorId,
        fromOwner: owner.previousOwnerId, toOwner: owner.ownerId,
        note: "مسئول قبلی غیرفعال یا نامعتبر بود؛ مسئول جدید تخصیص یافت",
      });
    }
    await recordLeadEvents(tx, events);
    return { id: existing.id, reactivated: true, created: false };
  }
  const stageOnNew = opts.stageOnNew ?? "queued";
  const [row] = await tx.insert(leads).values({
    requestId: opts.requestId, supplierId: opts.supplierId, ownerId: opts.ownerId, stage: stageOnNew,
  }).returning({ id: leads.id });
  await recordLeadEvents(tx, [{ leadId: row.id, requestId: opts.requestId, type: "created", toStage: stageOnNew, toOwner: opts.ownerId, actorId: opts.actorId }]);
  return { id: row.id, reactivated: false, created: true };
}