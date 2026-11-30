import { and, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { OUTCOME_LABELS, stageById, type CallOutcome, type LeadTimelineFilter, type LeadTimelineItemDto } from "@triboon/shared";
import { leadComments, leadReactions, users } from "../db/schema";
import type { Db } from "../db/client";
import { toIso } from "./time";

type Raw = { at: Date; key: string; src: "system" | "comment"; type: string; title: string; detail: string | null; actorId: string | null; fromStage: string | null; toStage: string | null; meta: Record<string, unknown> };

const stageTitle = (s: string | null) => (s ? stageById(s).title : null);

function eventTitle(r: { type: string; from_stage: string | null; to_stage: string | null; from_owner: string | null; to_owner: string | null; note: string | null; outcome?: string | null }) {
  const fs = stageTitle(r.from_stage);
  const ts = stageTitle(r.to_stage);
  switch (r.type) {
    case "created": return { title: "افزودن به پایپ‌لاین", detail: r.to_owner ? `مسئول: ${r.to_owner}` : null };
    case "archived": return { title: "خارج شد از پایپ‌لاین", detail: fs ? `آخرین مرحله: ${fs}` : null };
    case "unarchived": return { title: "بازفعال‌سازی در پایپ‌لاین", detail: ts ? `مرحله: ${ts}` : null };
    case "stage": return { title: "تغییر مرحله", detail: `${fs ?? "—"} ← ${ts ?? "—"}${r.note ? ` — ${r.note}` : ""}` };
    case "owner": return { title: "تغییر مسئول", detail: `${r.from_owner ?? "—"} ← ${r.to_owner ?? "—"}` };
    case "deal": return { title: "ثبت توافق", detail: r.note ?? null };
    case "meeting": return { title: "جلسه", detail: r.note ?? null };
    case "follow_up": return { title: "تعیین پیگیری", detail: r.note ?? null };
    case "snooze": return { title: "به تعویق پیگیری", detail: r.note ?? null };
    case "contact": return { title: "افزودن مخاطب", detail: r.note ?? null };
    default: return { title: r.type, detail: r.note };
  }
}

const matchesFilter = (type: string, src: "system" | "comment", filter: LeadTimelineFilter) => {
  if (filter === "all") return true;
  if (filter === "team") return src === "comment";
  if (filter === "system") return src === "system";
  if (filter === "call") return type === "call";
  if (filter === "message") return type === "message";
  if (filter === "note") return type === "note" || type === "team_note";
  if (filter === "meeting") return type === "meeting";
  if (filter === "stage") return type === "stage" || type === "archived" || type === "unarchived" || type === "created";
  return type === filter;
};

export async function fetchLeadTimeline(
  db: Db,
  leadId: string,
  meId: string,
  opts: { limit: number; cursor: string | null; filter: LeadTimelineFilter },
): Promise<{ items: LeadTimelineItemDto[]; nextCursor: string | null }> {
  const limit = Math.min(50, Math.max(1, opts.limit));
  const cursorAt = opts.cursor ? new Date(opts.cursor) : null;

  const eventRows = await db.execute<{
    at: string; id: string; type: string; from_stage: string | null; to_stage: string | null;
    from_owner: string | null; to_owner: string | null; note: string | null; actor_id: string | null;
  }>(sql`
    select e.at, e.id::text, e.type, e.from_stage, e.to_stage, fo.name from_owner, tu.name to_owner, e.note, e.actor_id
    from lead_events e
    left join users fo on fo.id = e.from_owner left join users tu on tu.id = e.to_owner
    where e.lead_id = ${leadId}::uuid ${cursorAt ? sql`and e.at < ${cursorAt.toISOString()}::timestamptz` : sql``}
    order by e.at desc limit ${limit * 3}`);

  const calls = await db.execute<{
    at: string; id: string; outcome: string; note: string | null; actor_id: string | null; contact: string | null;
  }>(sql`
    select cl.called_at at, cl.id::text, cl.outcome, cl.note, cl.user_id actor_id, ct.name contact
    from call_logs cl left join contacts ct on ct.id = cl.contact_id
    where cl.lead_id = ${leadId}::uuid and cl.called_at is not null
      ${cursorAt ? sql`and cl.called_at < ${cursorAt.toISOString()}::timestamptz` : sql``}
    order by cl.called_at desc limit ${limit * 3}`);

  const notes = await db.execute<{
    at: string; id: string; kind: string; channel: string | null; direction: string | null; body: string; actor_id: string | null; contact: string | null;
  }>(sql`
    select n.created_at at, n.id::text, n.kind, n.channel, n.direction, n.body, n.user_id actor_id, ct.name contact
    from lead_notes n left join contacts ct on ct.id = n.contact_id
    where n.lead_id = ${leadId}::uuid
      ${cursorAt ? sql`and n.created_at < ${cursorAt.toISOString()}::timestamptz` : sql``}
    order by n.created_at desc limit ${limit * 3}`);

  const comments = await db.select({
    at: leadComments.createdAt, id: leadComments.id, body: leadComments.body, userId: leadComments.userId,
    parentId: leadComments.parentId, replyToType: leadComments.replyToType, replyToId: leadComments.replyToId,
    editedAt: leadComments.editedAt, deletedAt: leadComments.deletedAt,
  }).from(leadComments).where(and(
    eq(leadComments.leadId, leadId),
    isNull(leadComments.deletedAt),
    ...(cursorAt ? [lt(leadComments.createdAt, cursorAt)] : []),
  )).orderBy(desc(leadComments.createdAt)).limit(limit * 3);

  const raw: Raw[] = [];
  for (const e of eventRows) {
    const lostNote = e.type === "stage" && e.to_stage === "lost" ? e.note : null;
    const t = eventTitle({ ...e, note: lostNote ?? e.note });
    if (e.type === "stage" && e.to_stage === "lost") t.title = "ثبت شکست";
    raw.push({
      at: new Date(e.at), key: `event:${e.id}`, src: "system", type: e.type,
      title: t.title, detail: t.detail, actorId: e.actor_id, fromStage: e.from_stage, toStage: e.to_stage, meta: {},
    });
  }
  for (const c of calls) {
    const at = c.at ? new Date(c.at) : null;
    if (!at) continue;
    raw.push({
      at, key: `call:${c.id}`, src: "system", type: "call",
      title: "ثبت تماس", detail: `${OUTCOME_LABELS[c.outcome as CallOutcome] ?? c.outcome}${c.note ? ` — ${c.note}` : ""}${c.contact ? ` · با ${c.contact}` : ""}`,
      actorId: c.actor_id, fromStage: null, toStage: null, meta: { outcome: c.outcome },
    });
  }
  for (const n of notes) {
    const ch = ({ whatsapp: "واتساپ", telegram: "تلگرام", sms: "پیامک", email: "ایمیل" } as Record<string, string>)[n.channel ?? ""] ?? "";
    const title = n.kind === "message" ? `پیام${ch ? ` ${ch}` : ""} (${n.direction === "in" ? "دریافتی" : "ارسالی"})` : "یادداشت تماس";
    raw.push({
      at: new Date(n.at), key: `note:${n.id}`, src: "system", type: n.kind === "message" ? "message" : "note",
      title, detail: n.body, actorId: n.actor_id, fromStage: null, toStage: null,
      meta: n.contact ? { contact: n.contact } : {},
    });
  }
  for (const c of comments) {
    raw.push({
      at: c.at, key: `comment:${c.id}`, src: "comment", type: "team_note",
      title: "نظر کارشناس", detail: c.body, actorId: c.userId, fromStage: null, toStage: null,
      meta: { parentId: c.parentId, replyToType: c.replyToType, replyToId: c.replyToId, edited: !!c.editedAt },
    });
  }

  raw.sort((a, b) => b.at.getTime() - a.at.getTime() || b.key.localeCompare(a.key));
  const filtered = raw.filter((r) => matchesFilter(r.type, r.src, opts.filter));
  const slice = filtered.slice(0, limit + 1);
  const page = slice.slice(0, limit);
  const nextCursor = slice.length > limit ? toIso(slice[limit - 1].at) : null;

  const actorIds = [...new Set(page.map((p) => p.actorId).filter(Boolean))] as string[];
  const avatars = new Map<string, { name: string; pick: number | null; photo: boolean }>();
  if (actorIds.length) {
    for (const u of await db.select({ id: users.id, name: users.name, pick: users.avatarPick }).from(users).where(inArray(users.id, actorIds))) {
      avatars.set(u.id, { name: u.name, pick: u.pick, photo: false });
    }
  }

  const targets = page.map((p) => ({ type: p.key.split(":")[0], id: p.key.split(":")[1] }));
  const reactRows = targets.length ? await db.select().from(leadReactions).where(and(
    eq(leadReactions.leadId, leadId),
    or(...targets.map((t) => and(eq(leadReactions.targetType, t.type), eq(leadReactions.targetId, t.id)))),
  )) : [];
  const reactUsers = new Map<string, string>();
  const rUserIds = [...new Set(reactRows.map((r) => r.userId))];
  if (rUserIds.length) for (const u of await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, rUserIds))) reactUsers.set(u.id, u.name);

  const reactMap = new Map<string, { like: number; dislike: number; mine: "like" | "dislike" | null; users: { id: string; name: string; kind: string }[] }>();
  for (const r of reactRows) {
    const k = `${r.targetType}:${r.targetId}`;
    const cur = reactMap.get(k) ?? { like: 0, dislike: 0, mine: null as "like" | "dislike" | null, users: [] };
    if (r.kind === "like") cur.like++;
    else cur.dislike++;
    cur.users.push({ id: r.userId, name: reactUsers.get(r.userId) ?? "—", kind: r.kind });
    if (r.userId === meId) cur.mine = r.kind as "like" | "dislike";
    reactMap.set(k, cur);
  }

  const items: LeadTimelineItemDto[] = page.map((p) => {
    const [targetType, targetId] = p.key.split(":");
    const actor = p.actorId ? avatars.get(p.actorId) : null;
    return {
      id: p.key,
      at: toIso(p.at)!,
      source: p.src,
      type: p.type,
      title: p.title,
      detail: p.detail,
      actorId: p.actorId,
      actorName: actor?.name ?? null,
      actorPick: actor?.pick ?? null,
      actorPhoto: actor?.photo ?? false,
      fromStage: p.fromStage,
      toStage: p.toStage,
      edited: p.src === "comment" && !!p.meta.edited,
      replyTo: p.meta.replyToType && p.meta.replyToId ? { type: String(p.meta.replyToType), id: String(p.meta.replyToId), preview: null } : undefined,
      reactions: reactMap.get(`${targetType}:${targetId}`) ?? { like: 0, dislike: 0, mine: null, users: [] },
    };
  });

  return { items, nextCursor };
}