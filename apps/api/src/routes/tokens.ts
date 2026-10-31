import { Hono } from "hono";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { can } from "@triboon/shared";
import { apiTokens, users } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { intParam } from "../lib/validate";
import { requireAuth, requirePerm, sessionOnly } from "../auth/middleware";
import { createApiToken } from "../auth/tokens";

/** توکن‌های شخصی API/MCP: هر کاربر مال خودش را می‌سازد و لغو می‌کند؛ مدیر سیستم همه را می‌بیند و لغو می‌کند. فقط با نشست وب. */
export function tokenRoutes(deps: AppDeps) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .use(requireAuth(deps), sessionOnly, requirePerm("mcp.use"))

    .get("/", async (c) => {
      const me = c.var.user;
      const all = can(me.role, "users.manage") && c.req.query("all") === "1";
      const rows = await db.select({ t: apiTokens, owner: users.name }).from(apiTokens).innerJoin(users, eq(users.id, apiTokens.userId))
        .where(all ? undefined : eq(apiTokens.userId, me.id)).orderBy(desc(apiTokens.createdAt)).limit(200);
      return c.json(rows.map(({ t, owner }) => ({
        id: t.id, name: t.name, prefix: t.prefix, scope: t.scope, owner, mine: t.userId === me.id,
        expiresAt: t.expiresAt?.toISOString() ?? null, revokedAt: t.revokedAt?.toISOString() ?? null, lastUsedAt: t.lastUsedAt?.toISOString() ?? null, createdAt: t.createdAt.toISOString(),
      })));
    })

    /** متن توکن فقط همین یک‌بار در پاسخ می‌آید. */
    .post("/", async (c) => {
      // توکن از نشست جعل هویت بیشتر از همان ۸ ساعت عمر می‌کند و دسترسی کاربر را نگه می‌دارد
      if (c.var.user.impersonator) fail(403, "در حالت پنل توسعه‌دهنده نمی‌توان توکن ساخت");
      const body = await parseBody(c, z.object({
        name: z.string().trim().min(2, "نامی برای توکن بنویسید").max(60),
        scope: z.enum(["read", "write"]),
        expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
      }));
      const { id, token } = await createApiToken(db, c.var.user.id, {
        name: body.name, scope: body.scope, expiresAt: body.expiresInDays ? new Date(Date.now() + body.expiresInDays * 86_400_000) : null,
      });
      await audit(db, { actorId: c.var.user.id, action: "create", entity: "api_token", entityId: String(id), after: { name: body.name, scope: body.scope } });
      return c.json({ id, token }, 201);
    })

    .delete("/:id", async (c) => {
      const id = intParam(c.req.param("id"));
      if (!id) fail(404, "توکن پیدا نشد");
      const me = c.var.user;
      const [t] = await db.select().from(apiTokens).where(eq(apiTokens.id, id));
      if (!t || (t.userId !== me.id && !can(me.role, "users.manage"))) fail(404, "توکن پیدا نشد");
      await db.update(apiTokens).set({ revokedAt: new Date() }).where(and(eq(apiTokens.id, id), isNull(apiTokens.revokedAt)));
      await audit(db, { actorId: me.id, action: "revoke", entity: "api_token", entityId: String(id), before: { name: t.name } });
      return c.json({ ok: true });
    });
}
