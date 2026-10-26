import { getCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { can, type Permission } from "@triboon/shared";
import { fail, type AppDeps, type AppEnv } from "../context";
import { findSessionUser, SESSION_COOKIE } from "./session";
import { findBearerUser, mcpEnabled, tokenRateLimited } from "./tokens";

export const requireAuth = (deps: AppDeps) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const bearer = c.req.header("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (bearer) {
      // توکن شخصی API/MCP؛ تا وقتی MCP در تنظیمات خاموش است هیچ توکنی پذیرفته نمی‌شود
      if (!(await mcpEnabled(deps.db))) fail(401, "دسترسی با توکن غیرفعال است");
      const t = await findBearerUser(deps.db, bearer);
      if (!t) fail(401, "توکن نامعتبر یا منقضی است");
      if (tokenRateLimited(`pat:${t.tokenId}`)) fail(429, "تعداد درخواست‌ها بیش از حد مجاز است");
      if (t.scope === "read" && !["GET", "HEAD"].includes(c.req.method)) fail(403, "این توکن فقط‌خواندنی است");
      c.set("user", t.user);
      c.set("token", { id: t.tokenId, scope: t.scope });
      return next();
    }
    const token = getCookie(c, SESSION_COOKIE);
    const user = token ? await findSessionUser(deps.db, token) : null;
    if (!user) fail(401, "ابتدا وارد شوید");
    c.set("user", user);
    await next();
  });

export const requirePerm = (perm: Permission) =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (!can(c.var.user.role, perm)) fail(403, "به این بخش دسترسی ندارید");
    await next();
  });

/** مسیرهای حساس (کاربران، توکن‌ها، اسرار تنظیمات) فقط با نشست وب؛ توکن API/MCP نمی‌تواند به آن‌ها برسد. */
export const sessionOnly = createMiddleware<AppEnv>(async (c, next) => {
  if (c.var.token) fail(403, "این بخش فقط از داخل پنل در دسترس است");
  await next();
});
