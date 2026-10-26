import { getCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { can, type Permission } from "@triboon/shared";
import { fail, type AppDeps, type AppEnv } from "../context";
import { findSessionUser, SESSION_COOKIE } from "./session";

export const requireAuth = (deps: AppDeps) =>
  createMiddleware<AppEnv>(async (c, next) => {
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
