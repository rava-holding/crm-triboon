import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { asc, eq } from "drizzle-orm";
import type { DevPanelStatusDto, DevPanelUserDto } from "@triboon/shared";
import { organizations, users } from "../db/schema";
import { fail, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { requireAuth, sessionOnly } from "../auth/middleware";
import { createSession, deleteSession, SESSION_COOKIE } from "../auth/session";

/** نشست جعل هویت عمداً کوتاه است؛ بعد از آن باید دوباره از پنل وارد شد. */
const IMPERSONATION_TTL_MS = 8 * 3600_000;

const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/** پنل فقط وقتی DEV_PANEL_ENABLED=1 و حداقل یک نام کاربری در DEV_PANEL_ALLOWED_USERNAMES باشد روشن است. */
function allowedUsernames(): Set<string> {
  if (process.env.DEV_PANEL_ENABLED !== "1") return new Set();
  return new Set((process.env.DEV_PANEL_ALLOWED_USERNAMES ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
}

/**
 * پنل توسعه‌دهنده: مدیرِ مجاز می‌تواند با نشست کاربر دیگری وارد شود و پنل او را ببیند.
 * مدیر واقعی همیشه از روی نشست (نه ورودی کلاینت) تعیین می‌شود، پس کاربرِ جعل‌شده نمی‌تواند به پنل برسد.
 */
export function devRoutes(deps: AppDeps) {
  const { db } = deps;

  const cookieOpts = (ttlMs: number) => ({
    httpOnly: true, sameSite: "Lax" as const, secure: deps.secureCookies, path: "/", maxAge: Math.floor(ttlMs / 1000),
  });

  /** مدیر واقعی پشت نشست فعلی (خود کاربر یا impersonator) اگر مجاز باشد، وگرنه null. */
  const resolveActor = async (c: { var: AppEnv["Variables"] }) => {
    const allowed = allowedUsernames();
    if (!allowed.size) return null;
    const id = c.var.user.impersonator?.id ?? c.var.user.id;
    const [u] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!u || !u.isActive || u.role !== "admin" || !allowed.has(u.username)) return null;
    return u;
  };

  return new Hono<AppEnv>()
    .use(requireAuth(deps), sessionOnly)
    // برای کاربران غیرمجاز هم ۲۰۰ با enabled=false تا فرانت بی‌صدا پنل را پنهان کند
    .get("/status", async (c) => {
      const actor = await resolveActor(c);
      const body: DevPanelStatusDto = {
        enabled: !!actor,
        impersonating: !!c.var.user.impersonator,
        actorName: actor?.name ?? null,
      };
      return c.json(body);
    })
    .get("/users", async (c) => {
      if (!(await resolveActor(c))) fail(403, "دسترسی غیرمجاز");
      const rows = await db
        .select({ id: users.id, username: users.username, name: users.name, role: users.role, organizationName: organizations.name })
        .from(users)
        .leftJoin(organizations, eq(organizations.id, users.organizationId))
        .where(eq(users.isActive, true))
        .orderBy(asc(users.role), asc(users.name));
      return c.json(rows satisfies DevPanelUserDto[]);
    })
    .post("/impersonate/stop", async (c) => {
      const impersonatorId = c.var.user.impersonator?.id;
      if (!impersonatorId) fail(400, "نشست جعل هویت فعال نیست");
      if (!(await resolveActor(c))) fail(403, "دسترسی غیرمجاز");
      const oldToken = getCookie(c, SESSION_COOKIE);
      if (oldToken) await deleteSession(db, oldToken);
      const { token, expiresAt } = await createSession(db, impersonatorId, c.req.header("user-agent"));
      await audit(db, { actorId: impersonatorId, action: "dev.impersonate.stop", entity: "user", entityId: c.var.user.id });
      setCookie(c, SESSION_COOKIE, token, cookieOpts(expiresAt.getTime() - Date.now()));
      return c.json({ ok: true });
    })
    .post("/impersonate/:userId", async (c) => {
      const actor = await resolveActor(c);
      if (!actor) fail(403, "دسترسی غیرمجاز");
      const targetId = c.req.param("userId");
      if (!isUuid(targetId)) fail(404, "کاربر پیدا نشد");
      if (targetId === actor.id) fail(400, "این همان حساب خود شماست");
      const [target] = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
      if (!target || !target.isActive) fail(404, "کاربر پیدا نشد");

      const oldToken = getCookie(c, SESSION_COOKIE);
      const { token } = await createSession(db, target.id, c.req.header("user-agent"), { impersonatorId: actor.id, ttlMs: IMPERSONATION_TTL_MS });
      // نشست قبلی (واقعی یا جعل هویت قبلی) بسته می‌شود؛ بازگشت با «توقف» نشست تازهٔ مدیر می‌سازد
      if (oldToken) await deleteSession(db, oldToken);
      await audit(db, { actorId: actor.id, action: "dev.impersonate.start", entity: "user", entityId: target.id, after: { username: target.username, role: target.role } });
      setCookie(c, SESSION_COOKIE, token, cookieOpts(IMPERSONATION_TTL_MS));
      return c.json({ id: target.id, username: target.username, name: target.name, role: target.role, organizationId: target.organizationId });
    });
}

