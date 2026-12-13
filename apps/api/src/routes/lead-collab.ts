import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Hono } from "hono";
import { leadComments, leadReactions } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { isUuid, intParam } from "../lib/validate";
import { assertCanWorkLead } from "../lib/lead-access";
import { assertReplyTarget, ensureThreadAnchor } from "../lib/lead-reply";
import { fetchLeadThread, fetchLeadTimeline } from "../lib/lead-timeline";
import { audit } from "../lib/audit";
import type { LeadTimelineFilter } from "@triboon/shared";

const FILTERS = ["all", "content", "system", "team", "call", "message", "note", "meeting", "stage"] as const;

const CommentBody = z.object({
  body: z.string().trim().min(1, "متن را بنویسید").max(3000),
  parentId: z.number().int().positive().nullable().optional(),
  threadAnchorType: z.string().trim().max(32).nullable().optional(),
  threadAnchorId: z.string().trim().max(64).nullable().optional(),
  replyToType: z.string().trim().max(32).nullable().optional(),
  replyToId: z.string().trim().max(64).nullable().optional(),
});

const ReactionBody = z.object({
  targetType: z.enum(["event", "call", "note", "comment"]),
  targetId: z.string().trim().min(1).max(64),
  kind: z.enum(["like", "dislike"]),
});

export function mountLeadCollab(r: Hono<AppEnv>, deps: AppDeps) {
  const { db } = deps;

  r.get("/:id/timeline", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) fail(404, "سرنخ پیدا نشد");
    await assertCanWorkLead(db, c.var.user, id);
    const filter = (FILTERS.includes(c.req.query("filter") as typeof FILTERS[number]) ? c.req.query("filter") : "all") as LeadTimelineFilter;
    const limit = intParam(c.req.query("limit")) ?? 30;
    const cursor = c.req.query("cursor") ?? null;
    return c.json(await fetchLeadTimeline(db, id, c.var.user.id, { limit, cursor, filter }));
  });

  r.get("/:id/timeline/thread", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) fail(404, "سرنخ پیدا نشد");
    await assertCanWorkLead(db, c.var.user, id);
    const anchorType = c.req.query("anchorType")?.trim();
    const anchorId = c.req.query("anchorId")?.trim();
    if (!anchorType || !anchorId) fail(400, "هدف ترد مشخص نیست");
    await ensureThreadAnchor(db, id, anchorType, anchorId);
    const limit = intParam(c.req.query("limit")) ?? 40;
    const cursor = c.req.query("cursor") ?? null;
    return c.json(await fetchLeadThread(db, id, c.var.user.id, anchorType, anchorId, { limit, cursor }));
  });

  r.get("/:id/comments", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) fail(404, "سرنخ پیدا نشد");
    await assertCanWorkLead(db, c.var.user, id);
    const rows = await db.select().from(leadComments).where(and(eq(leadComments.leadId, id), isNull(leadComments.deletedAt)));
    return c.json(rows.map((x) => ({ id: x.id, body: x.body, userId: x.userId, parentId: x.parentId, createdAt: x.createdAt })));
  });

  r.post("/:id/comments", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) fail(404, "سرنخ پیدا نشد");
    await assertCanWorkLead(db, c.var.user, id);
    const body = await parseBody(c, CommentBody);
    let threadAnchorType = body.threadAnchorType ?? null;
    let threadAnchorId = body.threadAnchorId ?? null;
    let replyToType = body.replyToType ?? null;
    let replyToId = body.replyToId ?? null;

    if (!threadAnchorType && replyToType && replyToId) {
      if (replyToType === "comment") {
        const cid = Number(replyToId);
        if (!cid) fail(400, "هدف پاسخ نامعتبر است");
        const [root] = await db.select().from(leadComments).where(and(eq(leadComments.id, cid), eq(leadComments.leadId, id), isNull(leadComments.deletedAt)));
        if (!root) fail(400, "پیام اصلی پیدا نشد");
        threadAnchorType = root.threadAnchorType ?? "comment";
        threadAnchorId = root.threadAnchorId ?? String(root.id);
      } else {
        threadAnchorType = replyToType;
        threadAnchorId = replyToId;
        replyToType = null;
        replyToId = null;
      }
    }

    if (threadAnchorType && threadAnchorId) await assertReplyTarget(db, id, threadAnchorType, threadAnchorId);
    if (replyToType && replyToId) await assertReplyTarget(db, id, replyToType, replyToId);

    const [row] = await db.insert(leadComments).values({
      leadId: id, userId: c.var.user.id, body: body.body,
      parentId: body.parentId ?? null,
      threadAnchorType, threadAnchorId,
      replyToType, replyToId,
    }).returning({ id: leadComments.id });
    await audit(db, { actorId: c.var.user.id, action: "comment", entity: "lead", entityId: id, after: { commentId: row.id } });
    return c.json({ id: row.id }, 201);
  });

  r.patch("/:id/comments/:cid", async (c) => {
    const id = c.req.param("id");
    const cid = intParam(c.req.param("cid"));
    if (!isUuid(id) || !cid) fail(404, "پیام پیدا نشد");
    await assertCanWorkLead(db, c.var.user, id);
    const body = await parseBody(c, z.object({ body: z.string().trim().min(1).max(3000) }));
    const [cur] = await db.select().from(leadComments).where(and(eq(leadComments.id, cid), eq(leadComments.leadId, id), isNull(leadComments.deletedAt)));
    if (!cur) fail(404, "پیام پیدا نشد");
    if (cur.userId !== c.var.user.id) fail(403, "فقط نویسنده می‌تواند ویرایش کند");
    await db.update(leadComments).set({ body: body.body, editedAt: new Date() }).where(eq(leadComments.id, cid));
    return c.json({ ok: true });
  });

  r.delete("/:id/comments/:cid", async (c) => {
    const id = c.req.param("id");
    const cid = intParam(c.req.param("cid"));
    if (!isUuid(id) || !cid) fail(404, "پیام پیدا نشد");
    await assertCanWorkLead(db, c.var.user, id);
    const [cur] = await db.select().from(leadComments).where(and(eq(leadComments.id, cid), eq(leadComments.leadId, id), isNull(leadComments.deletedAt)));
    if (!cur) fail(404, "پیام پیدا نشد");
    if (cur.userId !== c.var.user.id) fail(403, "فقط نویسنده می‌تواند حذف کند");
    await db.update(leadComments).set({ deletedAt: new Date() }).where(eq(leadComments.id, cid));
    await audit(db, {
      actorId: c.var.user.id, action: "delete", entity: "lead_comment", entityId: String(cid),
      before: { leadId: id, body: cur.body.slice(0, 200) },
    });
    return c.json({ ok: true });
  });

  r.post("/:id/reactions", async (c) => {
    const id = c.req.param("id");
    if (!isUuid(id)) fail(404, "سرنخ پیدا نشد");
    await assertCanWorkLead(db, c.var.user, id);
    const body = await parseBody(c, ReactionBody);
    await db.transaction(async (tx) => {
      const [ex] = await tx.select().from(leadReactions).where(and(
        eq(leadReactions.targetType, body.targetType), eq(leadReactions.targetId, body.targetId), eq(leadReactions.userId, c.var.user.id),
      )).for("update");
      if (ex) {
        if (ex.kind === body.kind) await tx.delete(leadReactions).where(eq(leadReactions.id, ex.id));
        else await tx.update(leadReactions).set({ kind: body.kind }).where(eq(leadReactions.id, ex.id));
      } else {
        try {
          await tx.insert(leadReactions).values({
            leadId: id, targetType: body.targetType, targetId: body.targetId, userId: c.var.user.id, kind: body.kind,
          });
        } catch {
          const [again] = await tx.select().from(leadReactions).where(and(
            eq(leadReactions.targetType, body.targetType), eq(leadReactions.targetId, body.targetId), eq(leadReactions.userId, c.var.user.id),
          ));
          if (again) await tx.update(leadReactions).set({ kind: body.kind }).where(eq(leadReactions.id, again.id));
        }
      }
    });
    return c.json({ ok: true });
  });
}