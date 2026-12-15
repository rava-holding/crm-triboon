import { eq, sql } from "drizzle-orm";
import { stageById, type Role } from "@triboon/shared";
import { leads, users } from "../db/schema";
import type { Db } from "../db/client";
import { fail } from "../context";
import { assertCanWorkLead } from "./lead-access";
import { leadHistoryExists } from "./lead-pipeline";
import { toIso } from "./time";
import { leadUnpipelineSignature, unpipelineBusinessBlockers } from "./unpipeline-guard";

type Me = { id: string; role: Role };
type Conn = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

export type UnpipelineTier = "simple" | "warning" | "forbidden";

export type UnpipelineBlocker = { code: string; message: string; hint?: string };

/** Only link to a visible discovery on this exact request, never to another supplier history. */
export async function discoveryForLead(db: Conn, leadId: string) {
  const [row] = await db.execute<{ candidateId: number; requestId: number }>(sql`
    select dc.id "candidateId", dc.request_id "requestId"
    from leads l join suppliers s on s.id = l.supplier_id
    join discovery_candidates dc on dc.request_id = l.request_id and dc.domain = s.domain
    where l.id = ${leadId}::uuid and dc.status = 'approved'
      and not exists (select 1 from discovery_result_hides h where h.request_id = dc.request_id and h.domain = dc.domain)
    limit 1`);
  return row ?? null;
}

export type UnpipelinePreviewDto = {
  discovery: Awaited<ReturnType<typeof discoveryForLead>>;
  tier: UnpipelineTier;
  version: string;
  supplierName: string;
  supplierDomain: string | null;
  stage: string;
  stageTitle: string;
  ownerName: string | null;
  counts: Partial<Record<"contacts" | "calls" | "notes" | "messages" | "threads" | "meetingsHeld", number>>;
  nextFollowUpAt: string | null;
  blockers: UnpipelineBlocker[];
  effects: string[];
  reasonRequired: boolean;
};

function isoStamp(v: Date | string | null | undefined) {
  if (!v) return "";
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

async function leadVersion(conn: Conn, leadId: string, row: { stage: string; ownerId: string | null; nextFollowUpAt: Date | string | null; archivedAt: Date | string | null }) {
  const activity = await leadUnpipelineSignature(conn, leadId);
  return `${row.stage}|${row.ownerId ?? ""}|${isoStamp(row.nextFollowUpAt)}|${isoStamp(row.archivedAt)}|${activity}`;
}

async function loadStats(db: Conn, leadId: string, supplierId: string) {
  const [r] = await db.execute<{
    contacts: number;
    calls: number;
    notes: number;
    messages: number;
    threads: number;
    meetings_held: number;
    open_meetings: number;
  }>(sql`
    select
      (select count(*)::int from contacts where supplier_id = ${supplierId}::uuid) contacts,
      (select count(*)::int from call_logs where lead_id = ${leadId}::uuid) calls,
      (select count(*)::int from lead_notes where lead_id = ${leadId}::uuid and kind = 'note') notes,
      (select count(*)::int from lead_notes where lead_id = ${leadId}::uuid and kind = 'message') messages,
      (select count(*)::int from lead_comments where lead_id = ${leadId}::uuid and deleted_at is null) threads,
      (select count(*)::int from lead_meetings where lead_id = ${leadId}::uuid and status = 'held') meetings_held,
      (select count(*)::int from lead_meetings where lead_id = ${leadId}::uuid and status in ('pending_schedule','scheduled')) open_meetings`);
  return r ?? { contacts: 0, calls: 0, notes: 0, messages: 0, threads: 0, meetings_held: 0, open_meetings: 0 };
}

function packCounts(stats: Awaited<ReturnType<typeof loadStats>>): UnpipelinePreviewDto["counts"] {
  const out: UnpipelinePreviewDto["counts"] = {};
  if (stats.contacts > 0) out.contacts = stats.contacts;
  if (stats.calls > 0) out.calls = stats.calls;
  if (stats.notes > 0) out.notes = stats.notes;
  if (stats.messages > 0) out.messages = stats.messages;
  if (stats.threads > 0) out.threads = stats.threads;
  if (stats.meetings_held > 0) out.meetingsHeld = stats.meetings_held;
  return out;
}

export async function buildUnpipelinePreview(db: Conn, me: Me, leadId: string): Promise<UnpipelinePreviewDto> {
  await assertCanWorkLead(db as Db, me, leadId);
  const [row] = await db.execute<{
    id: string;
    stage: string;
    owner_id: string | null;
    owner_name: string | null;
    supplier_name: string;
    supplier_domain: string | null;
    next_follow_up_at: Date | null;
    archived_at: Date | null;
    supplier_id: string;
  }>(sql`
    select l.id, l.stage, l.owner_id, u.name owner_name, s.name supplier_name, s.domain supplier_domain,
           l.next_follow_up_at, l.archived_at, l.supplier_id
    from leads l join suppliers s on s.id = l.supplier_id left join users u on u.id = l.owner_id
    where l.id = ${leadId}::uuid`);
  if (!row) fail(404, "سرنخ پیدا نشد");

  const stats = await loadStats(db, leadId, row.supplier_id);
  const blockers = await unpipelineBusinessBlockers(db, leadId);

  const stageTitle = stageById(row.stage).title;
  const nextFollowUpAt = row.next_follow_up_at ? toIso(row.next_follow_up_at instanceof Date ? row.next_follow_up_at : new Date(row.next_follow_up_at)) : null;
  const hasHistory = await leadHistoryExists(db, leadId);
  const progressed = row.stage !== "queued";
  const effects: string[] = [
    "سرنخ از صف تماس و تختهٔ پایپ‌لاین این نیاز پنهان می‌شود؛ تماس‌ها، مخاطبان، یادداشت‌ها، پیام‌ها و گفت‌وگوها حفظ می‌شوند.",
    "می‌توانید از کشف یا فهرست تأییدشده‌ها دوباره به پایپ‌لاین اضافه کنید.",
  ];
  if (nextFollowUpAt) {
    effects.push("پیگیری برنامه‌ریزی‌شده از صف فعال خارج می‌شود و تا تعیین مجدد، یادآور فعال نخواهد بود.");
  }

  let tier: UnpipelineTier = "simple";
  if (blockers.length) tier = "forbidden";
  else if (progressed || hasHistory || nextFollowUpAt || row.owner_id) tier = "warning";

  return {
    tier,
    version: await leadVersion(db, leadId, { stage: row.stage, ownerId: row.owner_id, nextFollowUpAt: row.next_follow_up_at, archivedAt: row.archived_at }),
    supplierName: row.supplier_name,
    supplierDomain: row.supplier_domain,
    discovery: await discoveryForLead(db, leadId),
    stage: row.stage,
    stageTitle,
    ownerName: row.owner_name,
    counts: packCounts(stats),
    nextFollowUpAt,
    blockers,
    effects,
    reasonRequired: tier === "warning",
  };
}

export async function assertUnpipelineBody(
  db: Db,
  me: Me,
  leadId: string,
  body: { reason?: string; version?: string },
) {
  const preview = await buildUnpipelinePreview(db, me, leadId);
  if (preview.tier === "forbidden") {
    const msg = preview.blockers[0]?.message ?? "خارج کردن از پایپ‌لاین ممکن نیست";
    fail(409, msg);
  }
  if (preview.reasonRequired) {
    const reason = body.reason?.trim() ?? "";
    if (reason.length < 3) fail(400, "ثبت دلیل خروج الزامی است (حداقل ۳ کاراکتر)", { field: "reason" });
  }
  if (body.version && body.version !== preview.version) {
    fail(409, "وضعیت سرنخ از زمان باز کردن پنجره عوض شده؛ دوباره تلاش کنید.");
  }
  return preview;
}

/** اعتبارسنجی نهایی و خروج — فقط داخل تراکنش. */
export async function validateAndUnpipelineLead(
  conn: Conn,
  me: Me,
  leadId: string,
  body: { reason?: string; version?: string },
) {
  await assertCanWorkLead(conn as Db, me, leadId);
  const [locked] = await conn.select({ id: leads.id }).from(leads).where(eq(leads.id, leadId)).for("update");
  if (!locked) fail(404, "سرنخ پیدا نشد");
  const preview = await buildUnpipelinePreview(conn, me, leadId);
  if (preview.tier === "forbidden") {
    const msg = preview.blockers[0]?.message ?? "خارج کردن از پایپ‌لاین ممکن نیست";
    fail(409, msg);
  }
  const version = body.version?.trim() ?? "";
  if (version.length < 5) fail(400, "نسخهٔ پیش‌نمایش لازم است؛ پنجره را ببندید و دوباره باز کنید.", { field: "version" });
  if (version !== preview.version) {
    fail(409, "وضعیت سرنخ از زمان باز کردن پنجره عوض شده؛ دوباره تلاش کنید.");
  }
  if (preview.reasonRequired) {
    const reason = body.reason?.trim() ?? "";
    if (reason.length < 3) fail(400, "ثبت دلیل خروج الزامی است (حداقل ۳ کاراکتر)", { field: "reason" });
  }
  const blockers = await unpipelineBusinessBlockers(conn, leadId);
  if (blockers.length) fail(409, blockers[0]!.message);
  return preview;
}

export type DbConn = Db;

/** مسئول قبلی اگر فعال و قابل تخصیص باشد حفظ می‌شود؛ وگرنه fallback (مسئول نیاز یا عامل). */
export async function resolveReactivateOwner(
  db: Db,
  previousOwnerId: string | null,
  fallbackOwnerId: string,
): Promise<{ ownerId: string; changed: boolean; previousOwnerId: string | null }> {
  const tryOwner = async (id: string) => {
    const [u] = await db.select({ role: users.role, active: users.isActive }).from(users).where(eq(users.id, id));
    if (u?.active && ["admin", "manager", "specialist"].includes(u.role)) return id;
    return null;
  };
  if (previousOwnerId) {
    const ok = await tryOwner(previousOwnerId);
    if (ok) return { ownerId: ok, changed: false, previousOwnerId };
  }
  const fb = await tryOwner(fallbackOwnerId);
  if (fb) return { ownerId: fb, changed: previousOwnerId !== fb, previousOwnerId };
  return { ownerId: fallbackOwnerId, changed: previousOwnerId !== fallbackOwnerId, previousOwnerId };
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export async function resolveReactivateOwnerTx(
  tx: Tx,
  previousOwnerId: string | null,
  fallbackOwnerId: string,
): Promise<{ ownerId: string; changed: boolean; previousOwnerId: string | null }> {
  const tryOwner = async (id: string) => {
    const [u] = await tx.select({ role: users.role, active: users.isActive }).from(users).where(eq(users.id, id));
    if (u?.active && ["admin", "manager", "specialist"].includes(u.role)) return id;
    return null;
  };
  if (previousOwnerId) {
    const ok = await tryOwner(previousOwnerId);
    if (ok) return { ownerId: ok, changed: false, previousOwnerId };
  }
  const fb = await tryOwner(fallbackOwnerId);
  if (fb) return { ownerId: fb, changed: previousOwnerId !== fb, previousOwnerId };
  return { ownerId: fallbackOwnerId, changed: previousOwnerId !== fallbackOwnerId, previousOwnerId };
}