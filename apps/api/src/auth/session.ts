import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "../db/client";
import { sessions, users } from "../db/schema";
import type { SessionUser } from "../context";

export const SESSION_COOKIE = "tb_session";
export const SESSION_TTL_MS = 14 * 24 * 3600_000;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createSession(db: Db, userId: string, userAgent: string | undefined, opts: { impersonatorId?: string; ttlMs?: number } = {}) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + (opts.ttlMs ?? SESSION_TTL_MS));
  await db.insert(sessions).values({ id: hashToken(token), userId, expiresAt, userAgent: userAgent?.slice(0, 300), impersonatorId: opts.impersonatorId ?? null });
  return { token, expiresAt };
}

export async function findSessionUser(db: Db, token: string): Promise<SessionUser | null> {
  const imp = alias(users, "impersonator");
  const [row] = await db
    .select({
      id: users.id, username: users.username, name: users.name,
      role: users.role, organizationId: users.organizationId,
      impersonatorId: sessions.impersonatorId, impersonatorName: imp.name, impersonatorActive: imp.isActive,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .leftJoin(imp, eq(imp.id, sessions.impersonatorId))
    .where(and(eq(sessions.id, hashToken(token)), gt(sessions.expiresAt, new Date()), eq(users.isActive, true)))
    .limit(1);
  if (!row) return null;
  const { impersonatorId, impersonatorName, impersonatorActive, ...user } = row;
  if (!impersonatorId) return user;
  // مدیر واقعی غیرفعال شده: نشست جعل هویت دیگر معتبر نیست
  if (!impersonatorActive) return null;
  return { ...user, impersonator: { id: impersonatorId, name: impersonatorName! } };
}

export const deleteSession = (db: Db, token: string) =>
  db.delete(sessions).where(eq(sessions.id, hashToken(token)));

/** بعد از غیرفعال‌سازی کاربر یا تغییر رمز، همهٔ نشست‌هایش باطل می‌شود. */
export const deleteUserSessions = (db: Db, userId: string) =>
  db.delete(sessions).where(eq(sessions.userId, userId));
