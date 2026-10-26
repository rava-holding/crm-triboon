import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { oauthClients, oauthCodes, oauthTokens, users } from "../db/schema";
import type { TokenAuth, TokenScope } from "./tokens";

export const AT_PREFIX = "tb_at_";
export const RT_PREFIX = "tb_rt_";
const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const ACCESS_TTL = 3600_000, REFRESH_TTL = 30 * 86_400_000, CODE_TTL = 10 * 60_000;

/** redirect فقط https یا localhost/127.0.0.1 (برای کلاینت‌های دسکتاپ/CLI). */
export function validRedirectUri(u: string): boolean {
  try {
    const url = new URL(u);
    if (url.hash) return false;
    return url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  } catch { return false; }
}

export async function registerClient(db: Db, name: string, redirectUris: string[]) {
  const id = `tbc_${randomBytes(12).toString("base64url")}`;
  await db.insert(oauthClients).values({ id, name: name.slice(0, 100), redirectUris });
  return id;
}

export const getClient = async (db: Db, id: string) => (await db.select().from(oauthClients).where(eq(oauthClients.id, id)))[0] ?? null;

export async function createAuthCode(db: Db, p: { clientId: string; userId: string; redirectUri: string; codeChallenge: string; scope: TokenScope }) {
  const code = randomBytes(32).toString("base64url");
  await db.insert(oauthCodes).values({ codeHash: sha(code), clientId: p.clientId, userId: p.userId, redirectUri: p.redirectUri, codeChallenge: p.codeChallenge, scope: p.scope, expiresAt: new Date(Date.now() + CODE_TTL) });
  return code;
}

const pkce = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

async function issue(db: Db, clientId: string, userId: string, scope: string) {
  const access = `${AT_PREFIX}${randomBytes(32).toString("base64url")}`;
  const refresh = `${RT_PREFIX}${randomBytes(32).toString("base64url")}`;
  await db.insert(oauthTokens).values({ clientId, userId, accessHash: sha(access), refreshHash: sha(refresh), scope, accessExpiresAt: new Date(Date.now() + ACCESS_TTL), refreshExpiresAt: new Date(Date.now() + REFRESH_TTL) });
  return { access_token: access, token_type: "Bearer" as const, expires_in: ACCESS_TTL / 1000, refresh_token: refresh, scope: scope === "read" ? "mcp:read" : "mcp:write" };
}

export type TokenError = { error: "invalid_grant" | "invalid_request" | "invalid_client" | "unsupported_grant_type"; error_description: string };

export async function exchangeCode(db: Db, p: { code: string; clientId: string; redirectUri: string; verifier: string }) {
  // کد یک‌بارمصرف: حذفِ اتمیک؛ هر دو حالت موفق و ناموفق کد را می‌سوزاند
  const [row] = await db.delete(oauthCodes).where(eq(oauthCodes.codeHash, sha(p.code))).returning();
  if (!row || row.expiresAt <= new Date()) return { error: "invalid_grant", error_description: "کد نامعتبر یا منقضی است" } as TokenError;
  if (row.clientId !== p.clientId || row.redirectUri !== p.redirectUri) return { error: "invalid_grant", error_description: "کلاینت یا redirect_uri نمی‌خواند" } as TokenError;
  if (!p.verifier || pkce(p.verifier) !== row.codeChallenge) return { error: "invalid_grant", error_description: "code_verifier (PKCE) نمی‌خواند" } as TokenError;
  return issue(db, row.clientId, row.userId, row.scope);
}

export async function refreshTokens(db: Db, p: { refreshToken: string; clientId: string }) {
  // چرخش: refresh قدیمی همان لحظه باطل می‌شود؛ استفادهٔ دوباره از آن رد می‌شود
  const [row] = await db.update(oauthTokens).set({ revokedAt: new Date() })
    .where(and(eq(oauthTokens.refreshHash, sha(p.refreshToken)), eq(oauthTokens.clientId, p.clientId), isNull(oauthTokens.revokedAt), gt(oauthTokens.refreshExpiresAt, new Date()))).returning();
  if (!row) return { error: "invalid_grant", error_description: "refresh_token نامعتبر است" } as TokenError;
  return issue(db, row.clientId, row.userId, row.scope);
}

export async function findOauthUser(db: Db, token: string): Promise<TokenAuth | null> {
  if (!token.startsWith(AT_PREFIX)) return null;
  const [row] = await db.select({
    id: oauthTokens.id, scope: oauthTokens.scope, uid: users.id, username: users.username, name: users.name, role: users.role, organizationId: users.organizationId, lastUsedAt: oauthTokens.lastUsedAt,
  }).from(oauthTokens).innerJoin(users, eq(users.id, oauthTokens.userId))
    .where(and(eq(oauthTokens.accessHash, sha(token)), isNull(oauthTokens.revokedAt), gt(oauthTokens.accessExpiresAt, new Date()), eq(users.isActive, true))).limit(1);
  if (!row) return null;
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) await db.update(oauthTokens).set({ lastUsedAt: new Date() }).where(eq(oauthTokens.id, row.id));
  return { tokenId: -row.id, scope: row.scope === "read" ? "read" : "write", user: { id: row.uid, username: row.username, name: row.name, role: row.role, organizationId: row.organizationId } };
}
