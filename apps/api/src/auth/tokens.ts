import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { apiTokens, users } from "../db/schema";
import type { SessionUser } from "../context";
import { readSetting } from "../routes/settings";
import { findOauthUser } from "./oauth";

export const PAT_PREFIX = "tb_pat_";
const sha = (t: string) => createHash("sha256").update(t).digest("hex");

export type TokenScope = "read" | "write";
export interface TokenAuth { user: SessionUser; scope: TokenScope; tokenId: number }

export async function createApiToken(db: Db, userId: string, opts: { name: string; scope: TokenScope; expiresAt: Date | null }) {
  const token = `${PAT_PREFIX}${randomBytes(32).toString("base64url")}`;
  const [row] = await db.insert(apiTokens).values({
    userId, name: opts.name, tokenHash: sha(token), prefix: token.slice(0, 12), scope: opts.scope, expiresAt: opts.expiresAt,
  }).returning({ id: apiTokens.id });
  return { id: row.id, token };
}

/** توکن شخصی را به کاربر و سطح دسترسی تبدیل می‌کند؛ توکن لغوشده/منقضی یا کاربر غیرفعال = null. */
export async function findPatUser(db: Db, token: string): Promise<TokenAuth | null> {
  if (!token.startsWith(PAT_PREFIX)) return null;
  const [row] = await db.select({
    id: apiTokens.id, scope: apiTokens.scope, expiresAt: apiTokens.expiresAt, lastUsedAt: apiTokens.lastUsedAt,
    uid: users.id, username: users.username, name: users.name, role: users.role, organizationId: users.organizationId,
  }).from(apiTokens).innerJoin(users, eq(users.id, apiTokens.userId))
    .where(and(eq(apiTokens.tokenHash, sha(token)), isNull(apiTokens.revokedAt), eq(users.isActive, true))).limit(1);
  if (!row || (row.expiresAt && row.expiresAt <= new Date())) return null;
  // زمان آخرین استفاده را بیش از دقیقه‌ای یک‌بار به‌روز می‌کنیم
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
    await db.update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, row.id));
  }
  return { tokenId: row.id, scope: row.scope as TokenScope, user: { id: row.uid, username: row.username, name: row.name, role: row.role, organizationId: row.organizationId } };
}

/** هر Bearer: توکن شخصی (tb_pat_) یا توکن OAuth (tb_at_). */
export async function findBearerUser(db: Db, token: string): Promise<TokenAuth | null> {
  return token.startsWith(PAT_PREFIX) ? findPatUser(db, token) : findOauthUser(db, token);
}

export const mcpEnabled = async (db: Db) => Boolean(await readSetting(db, "mcp.enabled"));

/** حد درخواست در دقیقه برای هر توکن (درون‌حافظه‌ای). */
const hits = new Map<string, { n: number; reset: number }>();
export function tokenRateLimited(key: string, max = 240): boolean {
  const now = Date.now();
  const e = hits.get(key);
  if (!e || e.reset <= now) { hits.set(key, { n: 1, reset: now + 60_000 }); return false; }
  return ++e.n > max;
}
