import { Hono } from "hono";
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { AUDIT_DELETION_ACTIONS } from "@triboon/shared";
import { auditLog, barterRequests, suppliers, users } from "../db/schema";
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
      const deletions = c.req.query("deletions") === "1" || c.req.query("deletions") === "true";
      const limit = Math.min(200, Math.max(1, Number(c.req.query("limit")) || (deletions ? 80 : 50)));
      const offset = Math.max(0, Number(c.req.query("offset")) || 0);
      const rows = await db.select({ a: auditLog, actor: users.name }).from(auditLog).leftJoin(users, eq(users.id, auditLog.actorId))
        .where(and(
          deletions ? inArray(auditLog.action, [...AUDIT_DELETION_ACTIONS]) : undefined,
          c.req.query("entity") ? eq(auditLog.entity, c.req.query("entity")!) : undefined,
          c.req.query("entityId") ? eq(auditLog.entityId, c.req.query("entityId")!) : undefined,
          actor ? eq(auditLog.actorId, actor) : undefined,
          via === "web" || via === "mcp" ? eq(auditLog.via, via) : undefined,
          since && !Number.isNaN(Date.parse(since)) ? gte(auditLog.at, new Date(since)) : undefined,
        )).orderBy(desc(auditLog.id)).limit(limit).offset(offset);
      let requestTitles = new Map<number, string>();
      let supplierNames = new Map<string, string>();
      if (deletions && rows.length) {
        const reqIds = [...new Set(rows.filter((r) => r.a.entity === "request" && r.a.entityId && /^\d+$/.test(r.a.entityId)).map((r) => Number(r.a.entityId!)))];
        const supIds = [...new Set(rows.flatMap((r) => {
          const b = r.a.before as Record<string, unknown> | null;
          if (r.a.entity === "contact" && typeof b?.supplierId === "string") return [b.supplierId];
          if (r.a.entity === "supplier" && r.a.entityId && isUuid(r.a.entityId)) return [r.a.entityId];
          return [];
        }))];
        if (reqIds.length) {
          for (const r of await db.select({ id: barterRequests.id, title: barterRequests.title }).from(barterRequests).where(inArray(barterRequests.id, reqIds))) {
            requestTitles.set(r.id, r.title);
          }
        }
        if (supIds.length) {
          for (const s of await db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(inArray(suppliers.id, supIds))) {
            supplierNames.set(s.id, s.name);
          }
        }
      }
      const enrichBefore = (a: typeof auditLog.$inferSelect) => {
        const raw = a.before as Record<string, unknown> | null;
        if (raw?.title || raw?.name) return a.before;
        if (a.entity === "request" && a.entityId && /^\d+$/.test(a.entityId)) {
          const title = requestTitles.get(Number(a.entityId));
          if (title) return { ...(raw ?? {}), title };
        }
        if (a.entity === "supplier" && a.entityId && supplierNames.has(a.entityId)) {
          return { ...(raw ?? {}), name: supplierNames.get(a.entityId) };
        }
        if (a.entity === "contact" && raw && typeof raw.supplierId === "string") {
          const name = supplierNames.get(raw.supplierId);
          if (name) return { ...raw, supplierName: name };
        }
        return a.before;
      };
      return c.json(rows.map(({ a, actor: name }) => ({
        id: a.id, at: a.at.toISOString(), actor: name, action: a.action, entity: a.entity, entityId: a.entityId, via: a.via, tool: a.tool,
        before: enrichBefore(a), after: a.after,
      })));
    });
}
