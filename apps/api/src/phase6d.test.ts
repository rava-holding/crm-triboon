import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createServer } from "./server";
import { createDb } from "./db/client";
import { runMigrations } from "./db/migrate";
import { seed } from "./db/seed";
import { users } from "./db/schema";
import { hashPassword } from "./lib/password";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("OAuth 2.1 for Claude.ai / ChatGPT connectors", () => {
  const { db, close } = createDb(url!);
  const { app } = createServer({ db, secretKey: randomBytes(32), secureCookies: false });
  const req = (path: string, init: RequestInit & { json?: unknown; form?: Record<string, string>; cookie?: string; bearer?: string } = {}) => {
    const headers: Record<string, string> = { ...(init.cookie ? { cookie: init.cookie } : {}), ...(init.bearer ? { authorization: `Bearer ${init.bearer}` } : {}) };
    let body: string | undefined;
    if (init.json !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(init.json); }
    if (init.form) { headers["content-type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(init.form).toString(); }
    return app.request(path, { method: init.method ?? (body ? "POST" : "GET"), headers, body, redirect: "manual" });
  };
  const json = async (r: Response) => (await r.json()) as any;

  let sara: string, org: string;
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const redirect = "https://claude.ai/api/mcp/auth_callback";

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
    const [a] = await db.execute<{ id: number }>(sql`select id from organizations where code = 'avisheh'`);
    await db.insert(users).values([
      { username: "sara", name: "سارا", role: "specialist", passwordHash: await hashPassword("sara-pass-123") },
      { username: "org1", name: "آویشه", role: "org_member", organizationId: a.id, passwordHash: await hashPassword("org-pass-123") },
    ]);
    const login = async (u: string, p: string) => (await req("/api/auth/login", { json: { username: u, password: p } })).headers.get("set-cookie")!.split(";")[0];
    const admin = await login("admin", "admin-pass-123");
    await req("/api/settings/mcp.enabled", { method: "PUT", json: { value: true }, cookie: admin });
    await req("/api/settings/app.publicUrl", { method: "PUT", json: { value: "https://triboon.example.ir" }, cookie: admin });
    [sara, org] = await Promise.all([login("sara", "sara-pass-123"), login("org1", "org-pass-123")]);
  });
  afterAll(() => close());

  it("publishes discovery metadata that points the client to the right endpoints", async () => {
    const res = await json(await req("/.well-known/oauth-protected-resource"));
    expect(res).toMatchObject({ resource: "https://triboon.example.ir/mcp", authorization_servers: ["https://triboon.example.ir"] });
    const meta = await json(await req("/.well-known/oauth-authorization-server"));
    expect(meta).toMatchObject({
      authorization_endpoint: "https://triboon.example.ir/oauth/authorize", token_endpoint: "https://triboon.example.ir/oauth/token",
      registration_endpoint: "https://triboon.example.ir/oauth/register", code_challenge_methods_supported: ["S256"],
    });
    expect((await req("/.well-known/oauth-protected-resource/mcp")).status).toBe(200);
  });

  let clientId: string, accessToken: string, refreshToken: string;
  it("registers a client, sends the user to the consent page, and issues tokens after PKCE", async () => {
    const bad = await req("/oauth/register", { json: { client_name: "x", redirect_uris: ["http://evil.example.com/cb"] } });
    expect(bad.status).toBe(400);
    const reg = await req("/oauth/register", { json: { client_name: "Claude", redirect_uris: [redirect] } });
    expect(reg.status).toBe(201);
    clientId = (await json(reg)).client_id;

    const q = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: "S256", state: "xyz" });
    const auth = await req(`/oauth/authorize?${q}`);
    expect(auth.status).toBe(302);
    expect(auth.headers.get("location")).toContain("/oauth/consent?");
    // PKCE الزامی است و redirect ناشناخته هرگز پذیرفته نمی‌شود
    expect((await req(`/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: redirect })}`)).headers.get("location")).toContain("error=invalid_request");
    expect((await req(`/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: "https://evil.example.com/cb", code_challenge: challenge, code_challenge_method: "S256" })}`)).status).toBe(400);

    // رضایت: فقط کاربر واردشده؛ شرکت گروه اجازه ندارد
    const approveBody = { clientId, redirectUri: redirect, codeChallenge: challenge, state: "xyz", scope: "write" };
    expect((await req("/api/oauth/approve", { json: approveBody })).status).toBe(401);
    expect((await req("/api/oauth/approve", { json: approveBody, cookie: org })).status).toBe(403);
    expect((await json(await req(`/api/oauth/client/${clientId}`, { cookie: sara }))).name).toBe("Claude");
    const denied = await json(await req("/api/oauth/approve", { json: { ...approveBody, deny: true }, cookie: sara }));
    expect(denied.redirect).toContain("error=access_denied");
    const ok = await json(await req("/api/oauth/approve", { json: approveBody, cookie: sara }));
    const cb = new URL(ok.redirect);
    expect(cb.origin + cb.pathname).toBe(redirect);
    expect(cb.searchParams.get("state")).toBe("xyz");
    const code = cb.searchParams.get("code")!;

    // verifier اشتباه، و سوزاندن کد
    const wrong = await req("/oauth/token", { form: { grant_type: "authorization_code", code, client_id: clientId, redirect_uri: redirect, code_verifier: "wrong-verifier-wrong-verifier-wrong-verifier" } });
    expect(wrong.status).toBe(400);
    expect((await json(await req("/oauth/token", { form: { grant_type: "authorization_code", code, client_id: clientId, redirect_uri: redirect, code_verifier: verifier } }))).error).toBe("invalid_grant"); // کد با تلاش اول سوخت

    const ok2 = await json(await req("/api/oauth/approve", { json: approveBody, cookie: sara }));
    const code2 = new URL(ok2.redirect).searchParams.get("code")!;
    const tok = await req("/oauth/token", { form: { grant_type: "authorization_code", code: code2, client_id: clientId, redirect_uri: redirect, code_verifier: verifier } });
    expect(tok.status).toBe(200);
    expect(tok.headers.get("cache-control")).toBe("no-store");
    const body = await json(tok);
    expect(body).toMatchObject({ token_type: "Bearer", expires_in: 3600, scope: "mcp:write" });
    expect(body.access_token).toMatch(/^tb_at_/);
    ({ access_token: accessToken, refresh_token: refreshToken } = body);
  });

  it("lets the connector use MCP as the user, and rotates refresh tokens", async () => {
    const connect = async (token: string) => {
      const c = new Client({ name: "claude", version: "1" });
      await c.connect(new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), { fetch: async (i, init) => app.request(String(i), init as RequestInit), requestInit: { headers: { authorization: `Bearer ${token}` } } }));
      return c;
    };
    const client = await connect(accessToken);
    const who = await client.callTool({ name: "whoami", arguments: {} });
    expect(JSON.parse((who.content as { text: string }[])[0].text), JSON.stringify(who)).toMatchObject({ username: "sara" });
    expect((await client.listTools()).tools.map((t) => t.name)).not.toContain("assign_request"); // نقش specialist

    const r1 = await json(await req("/oauth/token", { form: { grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId } }));
    expect(r1.access_token).not.toBe(accessToken);
    // refresh قدیمی باطل شد (جلوگیری از بازپخش) و دیگری هم نمی‌تواند از کلاینت دیگر استفاده شود
    expect((await req("/oauth/token", { form: { grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId } })).status).toBe(400);
    expect((await req("/oauth/token", { form: { grant_type: "refresh_token", refresh_token: r1.refresh_token, client_id: "tbc_other" } })).status).toBe(400);
    expect((await json(await req("/api/auth/me", { bearer: r1.access_token }))).username).toBe("sara");
    // اشتباه در توکن: OAuth توکن ۴۰۱ + راهنمای کشف
    const noTok = await req("/mcp", { json: {}, bearer: "tb_at_bad" });
    expect(noTok.status).toBe(401);
    expect(noTok.headers.get("www-authenticate")).toContain("resource_metadata=");
    expect((await req("/oauth/token", { form: { grant_type: "password" } })).status).toBe(400);
  });

  it("honors read-only consent", async () => {
    const q = { clientId, redirectUri: redirect, codeChallenge: challenge, scope: "read" };
    const code = new URL((await json(await req("/api/oauth/approve", { json: q, cookie: sara }))).redirect).searchParams.get("code")!;
    const t = await json(await req("/oauth/token", { form: { grant_type: "authorization_code", code, client_id: clientId, redirect_uri: redirect, code_verifier: verifier } }));
    expect(t.scope).toBe("mcp:read");
    expect((await req("/api/requests", { json: { title: "نباید ساخته شود" }, bearer: t.access_token })).status).toBe(403);
    expect((await req("/api/requests", { bearer: t.access_token })).status).toBe(200);
  });
});
