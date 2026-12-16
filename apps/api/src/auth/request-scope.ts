import { sql, type SQLWrapper } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import { fail, type AppEnv, type SessionUser } from "../context";
import type { Db } from "../db/client";
import { intParam, isUuid } from "../lib/validate";

// An assignment supersedes authorship, including after a handoff.
export function requestScope(user: SessionUser, requestId: SQLWrapper) {
  if (user.role !== "specialist") return sql`true`;
  return sql`exists (select 1 from barter_requests visible
    where visible.id = ${requestId} and (visible.assignee_id = ${user.id}
      or (visible.assignee_id is null and visible.created_by = ${user.id})))`;
}

// Queries using this fragment alias leads as l.
export function leadScope(user: SessionUser) {
  if (user.role !== "specialist") return sql`true`;
  return sql`(l.owner_id is null or l.owner_id = ${user.id}) and ${requestScope(user, sql`l.request_id`)}`;
}

export function visibleLead(user: SessionUser, id: SQLWrapper) {
  return user.role === "specialist"
    ? sql`exists (select 1 from leads l where l.id = ${id} and ${leadScope(user)})`
    : sql`true`;
}

export async function assertRequestAccess(db: Db, user: SessionUser, id: number) {
  if (user.role !== "specialist") return;
  const [row] = await db.execute(sql`select 1 where ${requestScope(user, sql`${id}`)}`);
  if (!row) fail(404, "نیاز پیدا نشد");
}

export const guardRequest = (db: Db) => createMiddleware<AppEnv>(async (c, next) => {
  const id = intParam(c.req.param("requestId") ?? c.req.param("id"));
  if (id) await assertRequestAccess(db, c.var.user, id);
  await next();
});

export const guardLead = (db: Db) => createMiddleware<AppEnv>(async (c, next) => {
  const id = c.req.param("id");
  if (c.var.user.role === "specialist" && id && isUuid(id)) {
    const [row] = await db.execute(sql`select 1 from leads l where l.id = ${id} and ${leadScope(c.var.user)}`);
    if (!row) fail(404, "سرنخ پیدا نشد");
  }
  await next();
});
