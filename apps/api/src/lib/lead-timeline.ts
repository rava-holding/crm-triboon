import { and, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { OUTCOME_LABELS, UNANSWERED, stageById, type CallOutcome, type LeadThreadPageDto, type LeadThreadSummaryDto, type LeadTimelineCallCardDto, type LeadTimelineFilter, type LeadTimelineItemDto } from "@triboon/shared";
import { callLogs, leadComments, leadNotes, leadReactions, users } from "../db/schema";
import type { Db } from "../db/client";
import { toIso } from "./time";
import { parseCallEventTag, stripCallEventTag } from "./lead-call-tag";

type Raw = { at: Date; key: string; src: "system" | "comment"; type: string; title: string; detail: string | null; actorId: string | null; fromStage: string | null; toStage: string | null; meta: Record<string, unknown> };

const stageTitle = (s: string | null) => (s ? stageById(s).title : null);

function eventTitle(r: { type: string; from_stage: string | null; to_stage: string | null; from_owner: string | null; to_owner: string | null; note: string | null; outcome?: string | null }) {
  const fs = stageTitle(r.from_stage);
  const ts = stageTitle(r.to_stage);
  switch (r.type) {
    case "created": return { title: "افزودن به پایپ‌لاین", detail: r.to_owner ? `مسئول: ${r.to_owner}` : null };
    case "archived": return { title: "خارج شد از پایپ‌لاین", detail: r.note ?? (fs ? `آخرین مرحله: ${fs}` : null) };
    case "unarchived": return { title: "بازفعال‌سازی در پایپ‌لاین", detail: ts ? `مرحله: ${ts}` : null };
    case "stage": return { title: "تغییر مرحله", detail: `${fs ?? "—"} ← ${ts ?? "—"}${r.note ? ` — ${r.note}` : ""}` };
    case "owner": return { title: "تغییر مسئول", detail: `${r.from_owner ?? "—"} ← ${r.to_owner ?? "—"}` };
    case "deal": return { title: "ثبت توافق", detail: r.note ?? null };
    case "meeting": return { title: "جلسه", detail: r.note ?? null };
    case "follow_up": return { title: "تعیین پیگیری", detail: r.note ?? null };
    case "snooze": return { title: "به تعویق پیگیری", detail: r.note ?? null };
    case "contact": return { title: "افزودن مخاطب", detail: r.note ?? null };
    case "probability": return { title: "تغییر احتمال موفقیت", detail: r.note ?? null };
    default: return { title: r.type, detail: r.note };
  }
}

const BUNDLE_TYPES = new Set(["stage", "follow_up", "owner"]);

/** فقط رویدادهای دارای callLogId=<همان تماس> ادغام می‌شوند؛ سوابق قدیمی بدون تگ جدا می‌مانند. */
function bundleCallTimeline(raw: Raw[]): void {
  const calls = raw.filter((r) => r.type === "call");
  if (!calls.length) return;
  const absorbed = new Set<string>();
  for (const call of calls) {
    const callLogId = call.key.split(":")[1];
    for (const r of raw) {
      if (r.key === call.key || r.src !== "system" || !BUNDLE_TYPES.has(r.type)) continue;
      const tag = parseCallEventTag(r.meta.eventNote as string | undefined);
      if (tag.callLogId !== callLogId) continue;
      absorbed.add(r.key);
      if (r.type === "stage") {
        call.fromStage = r.fromStage ?? call.fromStage;
        call.toStage = r.toStage ?? call.toStage;
      }
      if (r.type === "follow_up") call.meta.nextFollowUpAt = tag.at ?? stripCallEventTag(r.meta.eventNote as string) ?? r.detail;
    }
    const outcome = String(call.meta.outcome ?? "");
    const fs = stageTitle(call.fromStage);
    const ts = stageTitle(call.toStage);
    const card: LeadTimelineCallCardDto = {
      outcome,
      outcomeLabel: OUTCOME_LABELS[outcome as CallOutcome] ?? outcome,
      contactName: (call.meta.contact as string | undefined) ?? null,
      answered: outcome ? !UNANSWERED.includes(outcome as CallOutcome) : true,
      note: (call.meta.note as string | null | undefined) ?? null,
      nextFollowUpAt: (call.meta.nextFollowUpAt as string) ?? null,
      stageChange: call.fromStage && call.toStage && call.fromStage !== call.toStage ? `${fs ?? "—"} ← ${ts ?? "—"}` : null,
    };
    call.meta.callCard = card;
    call.detail = null;
  }
  for (let i = raw.length - 1; i >= 0; i--) if (absorbed.has(raw[i]!.key)) raw.splice(i, 1);
}

async function resolveReplyPreviews(db: Db, leadId: string, refs: { type: string; id: string }[]) {
  const map = new Map<string, { preview: string | null; missing: boolean }>();
  if (!refs.length) return map;
  const byType = new Map<string, string[]>();
  for (const r of refs) {
    const list = byType.get(r.type) ?? [];
    list.push(r.id);
    byType.set(r.type, list);
  }
  const put = (type: string, id: string, preview: string | null, missing = false) => map.set(`${type}:${id}`, { preview, missing });

  const commentIds = (byType.get("comment") ?? []).map(Number).filter((n) => n > 0);
  if (commentIds.length) {
    const rows = await db.select({ id: leadComments.id, body: leadComments.body, deletedAt: leadComments.deletedAt })
      .from(leadComments).where(and(eq(leadComments.leadId, leadId), inArray(leadComments.id, commentIds)));
    for (const id of commentIds) {
      const row = rows.find((r) => r.id === id);
      put("comment", String(id), row && !row.deletedAt ? row.body.slice(0, 140) : null, !row || !!row.deletedAt);
    }
  }
  const callIds = (byType.get("call") ?? []).map(Number).filter((n) => n > 0);
  if (callIds.length) {
    const rows = await db.select({ id: callLogs.id, outcome: callLogs.outcome, note: callLogs.note })
      .from(callLogs).where(and(eq(callLogs.leadId, leadId), inArray(callLogs.id, callIds)));
    for (const id of callIds) {
      const row = rows.find((r) => r.id === id);
      put("call", String(id), row ? `${OUTCOME_LABELS[row.outcome as CallOutcome] ?? row.outcome}${row.note ? ` — ${row.note.slice(0, 80)}` : ""}` : null, !row);
    }
  }
  const noteIds = (byType.get("note") ?? []).map(Number).filter((n) => n > 0);
  if (noteIds.length) {
    const rows = await db.select({ id: leadNotes.id, body: leadNotes.body }).from(leadNotes)
      .where(and(eq(leadNotes.leadId, leadId), inArray(leadNotes.id, noteIds)));
    for (const id of noteIds) {
      const row = rows.find((r) => r.id === id);
      put("note", String(id), row ? row.body.slice(0, 140) : null, !row);
    }
  }
  const eventIds = byType.get("event") ?? [];
  if (eventIds.length) {
    const rows = await db.execute<{ id: string; type: string; note: string | null }>(sql`
      select id::text id, type, note from lead_events where lead_id = ${leadId}::uuid
        and id::text in (${sql.join(eventIds.map((i) => sql`${i}`), sql`, `)})`);
    for (const id of eventIds) {
      const row = rows.find((r) => r.id === id);
      put("event", id, row ? (row.note ?? row.type) : null, !row);
    }
  }
  return map;
}

function threadAnchorOf(c: { threadAnchorType: string | null; threadAnchorId: string | null; replyToType: string | null; replyToId: string | null; parentId?: number | null }) {
  if (c.threadAnchorType && c.threadAnchorId) return `${c.threadAnchorType}:${c.threadAnchorId}`;
  if (c.replyToType && c.replyToId) return `${c.replyToType}:${c.replyToId}`;
  return null;
}

function isThreadReply(c: { threadAnchorType: string | null; threadAnchorId: string | null; replyToType: string | null; replyToId: string | null; parentId: number | null }) {
  return !!threadAnchorOf(c) || !!c.parentId;
}

type CommentRow = {
  at: Date; id: number; body: string; userId: string;
  parentId: number | null; threadAnchorType: string | null; threadAnchorId: string | null;
  replyToType: string | null; replyToId: string | null; editedAt: Date | null; deletedAt: Date | null;
};

async function mapCommentsToItems(db: Db, leadId: string, meId: string, rows: CommentRow[]): Promise<LeadTimelineItemDto[]> {
  if (!rows.length) return [];
  const actorIds = [...new Set(rows.map((r) => r.userId))];
  const avatars = new Map<string, { name: string; pick: number | null }>();
  for (const u of await db.select({ id: users.id, name: users.name, pick: users.avatarPick }).from(users).where(inArray(users.id, actorIds))) {
    avatars.set(u.id, { name: u.name, pick: u.pick });
  }
  const targets = rows.map((r) => ({ type: "comment", id: String(r.id) }));
  const reactRows = await db.select().from(leadReactions).where(and(
    eq(leadReactions.leadId, leadId),
    or(...targets.map((t) => and(eq(leadReactions.targetType, t.type), eq(leadReactions.targetId, t.id)))),
  ));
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
  const replyRefs = rows.flatMap((r) => (r.replyToType && r.replyToId ? [{ type: r.replyToType, id: r.replyToId }] : []));
  const previews = await resolveReplyPreviews(db, leadId, replyRefs);
  return rows.map((c) => {
    const actor = avatars.get(c.userId);
    const replyKey = c.replyToType && c.replyToId ? `${c.replyToType}:${c.replyToId}` : null;
    const rp = replyKey ? previews.get(replyKey) : undefined;
    return {
      id: `comment:${c.id}`,
      at: toIso(c.at)!,
      source: "comment" as const,
      type: "team_note",
      title: "نظر کارشناس",
      detail: c.body,
      actorId: c.userId,
      actorName: actor?.name ?? null,
      actorPick: actor?.pick ?? null,
      actorPhoto: false,
      fromStage: null,
      toStage: null,
      edited: !!c.editedAt,
      replyTo: replyKey ? { type: String(c.replyToType), id: String(c.replyToId), preview: rp?.preview ?? null, missing: rp?.missing } : undefined,
      reactions: reactMap.get(`comment:${c.id}`) ?? { like: 0, dislike: 0, mine: null, users: [] },
    };
  });
}

async function loadThreadSummaries(db: Db, leadId: string, anchorKeys: string[]): Promise<Map<string, LeadThreadSummaryDto>> {
  const map = new Map<string, LeadThreadSummaryDto>();
  if (!anchorKeys.length) return map;
  const clauses = anchorKeys.map((k) => {
    const i = k.indexOf(":");
    return and(eq(leadComments.threadAnchorType, k.slice(0, i)), eq(leadComments.threadAnchorId, k.slice(i + 1)));
  });
  const rows = await db.select({
    threadAnchorType: leadComments.threadAnchorType,
    threadAnchorId: leadComments.threadAnchorId,
    replyToType: leadComments.replyToType,
    replyToId: leadComments.replyToId,
    userId: leadComments.userId,
    at: leadComments.createdAt,
  }).from(leadComments).where(and(
    eq(leadComments.leadId, leadId),
    isNull(leadComments.deletedAt),
    or(...clauses, ...anchorKeys.map((k) => {
      const i = k.indexOf(":");
      return and(eq(leadComments.replyToType, k.slice(0, i)), eq(leadComments.replyToId, k.slice(i + 1)), isNull(leadComments.threadAnchorType));
    })),
  ));
  const buckets = new Map<string, { count: number; lastAt: Date | null; userIds: Set<string> }>();
  for (const r of rows) {
    const key = threadAnchorOf(r);
    if (!key || !anchorKeys.includes(key)) continue;
    const b = buckets.get(key) ?? { count: 0, lastAt: null, userIds: new Set<string>() };
    b.count++;
    if (!b.lastAt || r.at > b.lastAt) b.lastAt = r.at;
    b.userIds.add(r.userId);
    buckets.set(key, b);
  }
  const userIds = [...new Set([...buckets.values()].flatMap((b) => [...b.userIds]))];
  const userMap = new Map<string, { name: string; pick: number | null }>();
  if (userIds.length) {
    for (const u of await db.select({ id: users.id, name: users.name, pick: users.avatarPick }).from(users).where(inArray(users.id, userIds))) {
      userMap.set(u.id, { name: u.name, pick: u.pick });
    }
  }
  for (const [key, b] of buckets) {
    map.set(key, {
      count: b.count,
      lastAt: b.lastAt ? toIso(b.lastAt) : null,
      participants: [...b.userIds].slice(0, 5).map((id) => ({ id, name: userMap.get(id)?.name ?? "—", pick: userMap.get(id)?.pick ?? null })),
    });
  }
  return map;
}

async function buildAnchorItem(db: Db, leadId: string, meId: string, anchorType: string, anchorId: string): Promise<LeadTimelineItemDto | null> {
  const page = await fetchLeadTimeline(db, leadId, meId, { limit: 250, cursor: null, filter: "all" });
  const hit = page.items.find((x) => x.id === `${anchorType}:${anchorId}`);
  if (hit) return hit;
  if (anchorType === "comment") {
    const id = Number(anchorId);
    if (!id) return null;
    const [c] = await db.select().from(leadComments).where(and(eq(leadComments.id, id), eq(leadComments.leadId, leadId)));
    if (!c) return null;
    if (c.deletedAt) {
      return {
        id: `comment:${c.id}`,
        at: toIso(c.createdAt)!,
        source: "comment",
        type: "team_note",
        title: "نظر کارشناس",
        detail: null,
        actorId: c.userId,
        actorName: null,
        actorPick: null,
        actorPhoto: false,
        fromStage: null,
        toStage: null,
        replyTo: { type: "comment", id: String(c.id), preview: null, missing: true },
        reactions: { like: 0, dislike: 0, mine: null, users: [] },
      };
    }
    const [item] = await mapCommentsToItems(db, leadId, meId, [{
      at: c.createdAt, id: c.id, body: c.body, userId: c.userId, parentId: c.parentId,
      threadAnchorType: c.threadAnchorType, threadAnchorId: c.threadAnchorId,
      replyToType: c.replyToType, replyToId: c.replyToId, editedAt: c.editedAt, deletedAt: c.deletedAt,
    }]);
    return item ?? null;
  }
  return null;
}

export async function fetchLeadThread(
  db: Db,
  leadId: string,
  meId: string,
  anchorType: string,
  anchorId: string,
  opts: { limit: number; cursor: string | null },
): Promise<LeadThreadPageDto> {
  const limit = Math.min(50, Math.max(1, opts.limit));
  const cursorAt = opts.cursor ? new Date(opts.cursor) : null;
  const anchor = await buildAnchorItem(db, leadId, meId, anchorType, anchorId);
  if (!anchor) return { anchor: { id: `${anchorType}:${anchorId}`, at: new Date().toISOString(), source: "system", type: "unknown", title: "—", detail: null, actorId: null, actorName: null, actorPick: null, actorPhoto: false, fromStage: null, toStage: null, reactions: { like: 0, dislike: 0, mine: null, users: [] } }, replies: [], nextCursor: null };

  const rows = await db.select({
    at: leadComments.createdAt, id: leadComments.id, body: leadComments.body, userId: leadComments.userId,
    parentId: leadComments.parentId, threadAnchorType: leadComments.threadAnchorType, threadAnchorId: leadComments.threadAnchorId,
    replyToType: leadComments.replyToType, replyToId: leadComments.replyToId,
    editedAt: leadComments.editedAt, deletedAt: leadComments.deletedAt,
  }).from(leadComments).where(and(
    eq(leadComments.leadId, leadId),
    isNull(leadComments.deletedAt),
    or(
      and(eq(leadComments.threadAnchorType, anchorType), eq(leadComments.threadAnchorId, anchorId)),
      and(eq(leadComments.replyToType, anchorType), eq(leadComments.replyToId, anchorId), isNull(leadComments.threadAnchorType)),
    ),
    ...(cursorAt ? [lt(leadComments.createdAt, cursorAt)] : []),
  )).orderBy(desc(leadComments.createdAt)).limit(limit + 1);

  const slice = rows.slice(0, limit);
  const nextCursor = rows.length > limit ? toIso(slice[slice.length - 1]!.at) : null;
  const chron = [...slice].reverse();
  const replies = await mapCommentsToItems(db, leadId, meId, chron);
  return { anchor, replies, nextCursor };
}

const matchesFilter = (type: string, src: "system" | "comment", filter: LeadTimelineFilter) => {
  if (filter === "all") return true;
  if (filter === "content") return src === "comment" || type === "call" || type === "message" || type === "note" || type === "team_note" || type === "meeting";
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
    parentId: leadComments.parentId, threadAnchorType: leadComments.threadAnchorType, threadAnchorId: leadComments.threadAnchorId,
    replyToType: leadComments.replyToType, replyToId: leadComments.replyToId,
    editedAt: leadComments.editedAt, deletedAt: leadComments.deletedAt,
  }).from(leadComments).where(and(
    eq(leadComments.leadId, leadId),
    isNull(leadComments.deletedAt),
    ...(cursorAt ? [lt(leadComments.createdAt, cursorAt)] : []),
  )).orderBy(desc(leadComments.createdAt)).limit(limit * 3);

  const raw: Raw[] = [];
  for (const e of eventRows) {
    const lostNote = e.type === "stage" && e.to_stage === "lost" ? stripCallEventTag(e.note) : null;
    const t = eventTitle({ ...e, note: lostNote ?? stripCallEventTag(e.note) });
    if (e.type === "stage" && e.to_stage === "lost") t.title = "ثبت شکست";
    raw.push({
      at: new Date(e.at), key: `event:${e.id}`, src: "system", type: e.type,
      title: t.title, detail: t.detail, actorId: e.actor_id, fromStage: e.from_stage, toStage: e.to_stage, meta: { eventNote: e.note },
    });
  }
  for (const c of calls) {
    const at = c.at ? new Date(c.at) : null;
    if (!at) continue;
    raw.push({
      at, key: `call:${c.id}`, src: "system", type: "call",
      title: "ثبت تماس", detail: null,
      actorId: c.actor_id, fromStage: null, toStage: null, meta: { outcome: c.outcome, note: c.note, contact: c.contact },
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
    if (isThreadReply(c)) continue;
    raw.push({
      at: c.at, key: `comment:${c.id}`, src: "comment", type: "team_note",
      title: "نظر کارشناس", detail: c.body, actorId: c.userId, fromStage: null, toStage: null,
      meta: { parentId: c.parentId, replyToType: c.replyToType, replyToId: c.replyToId, edited: !!c.editedAt },
    });
  }

  bundleCallTimeline(raw);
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

  const replyRefs = page.flatMap((p) => {
    if (!p.meta.replyToType || !p.meta.replyToId) return [];
    return [{ type: String(p.meta.replyToType), id: String(p.meta.replyToId) }];
  });
  const previews = await resolveReplyPreviews(db, leadId, replyRefs);
  const threadMap = await loadThreadSummaries(db, leadId, page.map((p) => p.key));

  const items: LeadTimelineItemDto[] = page.map((p) => {
    const [targetType, targetId] = p.key.split(":");
    const actor = p.actorId ? avatars.get(p.actorId) : null;
    const replyKey = p.meta.replyToType && p.meta.replyToId ? `${p.meta.replyToType}:${p.meta.replyToId}` : null;
    const rp = replyKey ? previews.get(replyKey) : undefined;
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
      replyTo: replyKey ? { type: String(p.meta.replyToType), id: String(p.meta.replyToId), preview: rp?.preview ?? null, missing: rp?.missing } : undefined,
      callCard: p.meta.callCard as LeadTimelineCallCardDto | undefined,
      reactions: reactMap.get(`${targetType}:${targetId}`) ?? { like: 0, dislike: 0, mine: null, users: [] },
      thread: threadMap.get(p.key),
    };
  });

  return { items, nextCursor };
}