import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { users } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { hashPassword, verifyPassword } from "../lib/password";
import { requireAuth } from "../auth/middleware";
import type { LoginLimiter } from "../auth/rateLimit";
import { createSession, deleteSession, SESSION_COOKIE, SESSION_TTL_MS } from "../auth/session";

const LoginBody = z.object({
  username: z.string().trim().toLowerCase().min(1, "نام کاربری را وارد کنید"),
  password: z.string().min(1, "رمز عبور را وارد کنید"),
});

// برای یکسان شدن زمان پاسخ وقتی کاربر وجود ندارد
const dummyHash = hashPassword("timing-equalizer");

export function authRoutes(deps: AppDeps, limiter: LoginLimiter) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .post("/login", async (c) => {
      const { username, password } = await parseBody(c, LoginBody);
      if (limiter.isBlocked(username)) fail(429, "تلاش‌های ناموفق زیاد بود؛ ۱۵ دقیقهٔ دیگر دوباره امتحان کنید");

      const [user] = await db.select().from(users).where(eq(users.username, username)).limit(1);
      const ok = user
        ? await verifyPassword(password, user.passwordHash)
        : (await verifyPassword(password, await dummyHash), false);
      if (!user || !ok || !user.isActive) {
        limiter.recordFailure(username);
        fail(401, "نام کاربری یا رمز عبور نادرست است");
      }

      limiter.reset(username);
      const { token } = await createSession(db, user.id, c.req.header("user-agent"));
      await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
      await audit(db, { actorId: user.id, action: "login", entity: "user", entityId: user.id });
      setCookie(c, SESSION_COOKIE, token, {
        httpOnly: true, sameSite: "Lax", secure: deps.secureCookies, path: "/",
        maxAge: Math.floor(SESSION_TTL_MS / 1000),
      });
      return c.json({
        id: user.id, username: user.username, name: user.name,
        role: user.role, organizationId: user.organizationId,
      });
    })
    .post("/logout", async (c) => {
      const token = getCookie(c, SESSION_COOKIE);
      if (token) await deleteSession(db, token);
      deleteCookie(c, SESSION_COOKIE, { path: "/" });
      return c.body(null, 204);
    })
    .get("/me", requireAuth(deps), (c) => c.json(c.var.user));
}
