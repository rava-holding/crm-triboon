import { eq, sql } from "drizzle-orm";
import { leads } from "../db/schema";
import type { Db } from "../db/client";
import { loadDeals } from "../routes/deals";
import type { UnpipelineBlocker } from "./unpipeline";

type Conn = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

/** امضای فعالیت و وابستگی‌ها برای تشخیص تغییر بین پیش‌نمایش و تأیید. */
export async function leadUnpipelineSignature(conn: Conn, leadId: string): Promise<string> {
  const [r] = await conn.execute<{ sig: string | null; open_m: number; deals_n: number }>(sql`
    select
      coalesce(greatest(
        (select max(called_at) from call_logs where lead_id = ${leadId}::uuid),
        (select max(created_at) from lead_notes where lead_id = ${leadId}::uuid),
        (select max(at) from lead_events where lead_id = ${leadId}::uuid),
        (select max(updated_at) from lead_meetings where lead_id = ${leadId}::uuid),
        (select max(created_at) from lead_comments where lead_id = ${leadId}::uuid and deleted_at is null)
      )::text, '') sig,
      (select count(*)::int from lead_meetings where lead_id = ${leadId}::uuid and status in ('pending_schedule','scheduled')) open_m,
      (select count(*)::int from deals where lead_id = ${leadId}::uuid) deals_n`);
  return `a:${r?.sig ?? ""}|om:${r?.open_m ?? 0}|d:${r?.deals_n ?? 0}`;
}

/** محدودیت‌های کسب‌وکار (بدون دسترسی کاربر). */
export async function unpipelineBusinessBlockers(conn: Conn, leadId: string): Promise<UnpipelineBlocker[]> {
  const [lead] = await conn.select().from(leads).where(eq(leads.id, leadId));
  if (!lead) return [{ code: "not_found", message: "سرنخ پیدا نشد" }];
  const blockers: UnpipelineBlocker[] = [];
  if (lead.archivedAt) blockers.push({ code: "already_archived", message: "این سرنخ از قبل از پایپ‌لاین خارج شده است." });
  if (lead.stage === "won") blockers.push({ code: "won", message: "سرنخ در مرحلهٔ توافق موفق است؛ خارج کردن ممکن نیست.", hint: "برای بستن پرونده از تغییر مرحله یا آرشیو استفاده کنید." });
  const deals = await loadDeals(conn as Db, eq(sql`deals.lead_id`, leadId));
  if (deals.length) blockers.push({ code: "deal", message: "برای این سرنخ توافق ثبت شده است.", hint: "ابتدا وضعیت توافق را مشخص کنید." });
  const [m] = await conn.execute<{ n: number }>(sql`
    select count(*)::int n from lead_meetings where lead_id = ${leadId}::uuid and status in ('pending_schedule','scheduled')`);
  if ((m?.n ?? 0) > 0) blockers.push({ code: "open_meeting", message: "جلسهٔ فعال (برنامه‌ریزی‌شده یا در انتظار زمان) دارید.", hint: "جلسه را برگزار، لغو یا زمان‌بندی نهایی کنید." });
  return blockers;
}

export function throwOnBlockers(blockers: UnpipelineBlocker[]) {
  if (!blockers.length) return;
  const msg = blockers[0]!.message;
  throw Object.assign(new Error(msg), { status: 409, blockers });
}