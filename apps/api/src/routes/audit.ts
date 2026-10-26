import { Hono } from "hono";
import { and, desc, eq, gte } from "drizzle-orm";
import { auditLog, users } from "../db/schema";
import type { AppDeps, AppEnv } from "../context";
import { isUuid } from "../lib/validate";
import { requireAuth, requirePerm } from "../auth/middleware";
import { fail } from "../context";

/** مرور تاریخچهٔ تغییرات (فقط‌خواندنی)؛ برای مدیر و تحلیل «چه کسی/از کجا چه کرد» از جمله کارهای ایجنت‌های MCP. */
export function auditRoutes(deps: AppDeps) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .use(requireAuth(deps), requirePerm("settings.view"))
    .get("/", async (c) => {
      const actor = c.req.query("actorId");
      if (actor && !isUuid(actor)) fail(400, "شناسهٔ کاربر نامعتبر است");
      const via = c.req.query("via");
      const since = c.req.query("since");
      const limit = Math.min(200, Math.max(1, Number(c.req.query("limit")) || 50));
      const rows = await db.select({ a: auditLog, actor: users.name }).from(auditLog).leftJoin(users, eq(users.id, auditLog.actorId))
        .where(and(
          c.req.query("entity") ? eq(auditLog.entity, c.req.query("entity")!) : undefined,
          c.req.query("entityId") ? eq(auditLog.entityId, c.req.query("entityId")!) : undefined,
          actor ? eq(auditLog.actorId, actor) : undefined,
          via === "web" || via === "mcp" ? eq(auditLog.via, via) : undefined,
          since && !Number.isNaN(Date.parse(since)) ? gte(auditLog.at, new Date(since)) : undefined,
        )).orderBy(desc(auditLog.id)).limit(limit);
      return c.json(rows.map(({ a, actor: name }) => ({ id: a.id, at: a.at.toISOString(), actor: name, action: a.action, entity: a.entity, entityId: a.entityId, via: a.via, tool: a.tool, before: a.before, after: a.after })));
    });
}
