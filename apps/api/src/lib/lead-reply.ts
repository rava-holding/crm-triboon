import { and, eq, isNull, or, sql } from "drizzle-orm";
import { callLogs, leadComments, leadNotes } from "../db/schema";
import type { Db } from "../db/client";
import { fail } from "../context";

/** اطمینان از اینکه هدف پاسخ متعلق به همان سرنخ است. */
export async function assertReplyTarget(db: Db, leadId: string, type: string, targetId: string) {
  if (type === "comment") {
    const id = Number(targetId);
    if (!id) fail(400, "هدف پاسخ نامعتبر است");
    const [row] = await db.select({ id: leadComments.id }).from(leadComments)
      .where(and(eq(leadComments.leadId, leadId), eq(leadComments.id, id), isNull(leadComments.deletedAt)));
    if (!row) fail(400, "پیام اصلی پیدا نشد یا حذف شده است");
    return;
  }
  if (type === "call") {
    const id = Number(targetId);
    if (!id) fail(400, "هدف پاسخ نامعتبر است");
    const [row] = await db.select({ id: callLogs.id }).from(callLogs).where(and(eq(callLogs.leadId, leadId), eq(callLogs.id, id)));
    if (!row) fail(400, "فعالیت پیدا نشد");
    return;
  }
  if (type === "note") {
    const id = Number(targetId);
    if (!id) fail(400, "هدف پاسخ نامعتبر است");
    const [row] = await db.select({ id: leadNotes.id }).from(leadNotes).where(and(eq(leadNotes.leadId, leadId), eq(leadNotes.id, id)));
    if (!row) fail(400, "فعالیت پیدا نشد");
    return;
  }
  if (type === "event") {
    const [row] = await db.execute<{ n: number }>(sql`
      select 1::int n from lead_events where lead_id = ${leadId}::uuid and id::text = ${targetId} limit 1`);
    if (!row?.n) fail(400, "فعالیت پیدا نشد");
    return;
  }
  fail(400, "نوع هدف پاسخ نامعتبر است");
}

/** ترد با پیام‌های موجود حتی وقتی پیام اصلی soft-delete شده هنوز قابل بارگذاری است. */
export async function ensureThreadAnchor(db: Db, leadId: string, anchorType: string, anchorId: string) {
  const [child] = await db.select({ id: leadComments.id }).from(leadComments).where(and(
    eq(leadComments.leadId, leadId),
    isNull(leadComments.deletedAt),
    or(
      and(eq(leadComments.threadAnchorType, anchorType), eq(leadComments.threadAnchorId, anchorId)),
      and(eq(leadComments.replyToType, anchorType), eq(leadComments.replyToId, anchorId)),
    ),
  )).limit(1);
  if (child) return;
  await assertReplyTarget(db, leadId, anchorType, anchorId);
}