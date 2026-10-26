import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import type { AppDeps, AppEnv } from "../context";
import { fail, parseBody } from "../context";
import { audit } from "../lib/audit";
import { requireAuth, requirePerm, sessionOnly } from "../auth/middleware";
import { createAuthCode, exchangeCode, getClient, refreshTokens, registerClient, validRedirectUri } from "../auth/oauth";
import { tokenRateLimited } from "../auth/tokens";
import { readSetting } from "./settings";

const issuerOf = async (deps: AppDeps, reqUrl: string) => {
  const configured = String((await readSetting(deps.db, "app.publicUrl")) ?? "").replace(/\/+$/, "");
  return configured || new URL(reqUrl).origin;
};

/** سرور مجوز OAuth 2.1 (روت سایت، بیرون از /api): متادیتا، ثبت پویای کلاینت، authorize و token. */
export function oauthRoutes(deps: AppDeps) {
  const app = new Hono();
  // کلاینت‌های مرورگری (مثل MCP Inspector) از origin دیگر می‌آیند؛ کوکی در کار نیست و فقط Bearer/فرم است
  app.use("/.well-known/*", cors({ origin: "*" }));
  app.use("/oauth/register", cors({ origin: "*" }));
  app.use("/oauth/token", cors({ origin: "*" }));

  const protectedResource = async (c: { req: { url: string }; json: (v: unknown) => Response }) => {
    const iss = await issuerOf(deps, c.req.url);
    return c.json({ resource: `${iss}/mcp`, authorization_servers: [iss], bearer_methods_supported: ["header"], scopes_supported: ["mcp:read", "mcp:write"], resource_name: "Triboon Barter" });
  };
  app.get("/.well-known/oauth-protected-resource", protectedResource);
  app.get("/.well-known/oauth-protected-resource/*", protectedResource);

  const metadata = async (c: { req: { url: string }; json: (v: unknown) => Response }) => {
    const iss = await issuerOf(deps, c.req.url);
    return c.json({
      issuer: iss, authorization_endpoint: `${iss}/oauth/authorize`, token_endpoint: `${iss}/oauth/token`, registration_endpoint: `${iss}/oauth/register`,
      response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"], scopes_supported: ["mcp:read", "mcp:write"],
    });
  };
  app.get("/.well-known/oauth-authorization-server", metadata);
  app.get("/.well-known/oauth-authorization-server/*", metadata);

  /** ثبت پویای کلاینت (RFC 7591)؛ کلاینت عمومی بدون secret. */
  app.post("/oauth/register", async (c) => {
    if (tokenRateLimited(`oauth-reg:${c.req.header("x-forwarded-for") ?? "local"}`, 30)) return c.json({ error: "slow_down" }, 429);
    const body = await c.req.json().catch(() => null) as { client_name?: unknown; redirect_uris?: unknown } | null;
    const uris = Array.isArray(body?.redirect_uris) ? (body!.redirect_uris as unknown[]).filter((u): u is string => typeof u === "string") : [];
    if (!uris.length || uris.length > 10 || !uris.every(validRedirectUri)) return c.json({ error: "invalid_redirect_uri", error_description: "redirect_uris باید https یا localhost باشند" }, 400);
    const name = typeof body?.client_name === "string" && body.client_name.trim() ? body.client_name.trim() : "MCP client";
    const id = await registerClient(deps.db, name, uris);
    return c.json({ client_id: id, client_name: name.slice(0, 100), redirect_uris: uris, token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }, 201);
  });

  /** شروع جریان: پارامترها را بررسی می‌کند و کاربر را به صفحهٔ تأیید پنل می‌فرستد (آنجا ورود و رضایت). */
  app.get("/oauth/authorize", async (c) => {
    const q = c.req.query();
    const client = q.client_id ? await getClient(deps.db, q.client_id) : null;
    if (!client || !q.redirect_uri || !client.redirectUris.includes(q.redirect_uri)) return c.text("درخواست نامعتبر: کلاینت یا redirect_uri شناخته‌شده نیست", 400);
    const back = (error: string) => { const u = new URL(q.redirect_uri); u.searchParams.set("error", error); if (q.state) u.searchParams.set("state", q.state); return c.redirect(u.toString(), 302); };
    if (q.response_type !== "code") return back("unsupported_response_type");
    if (!q.code_challenge || q.code_challenge_method !== "S256") return back("invalid_request");
    const params = new URLSearchParams({ client_id: q.client_id, redirect_uri: q.redirect_uri, code_challenge: q.code_challenge, ...(q.state ? { state: q.state } : {}), scope: q.scope ?? "" });
    return c.redirect(`/oauth/consent?${params}`, 302);
  });

  app.post("/oauth/token", async (c) => {
    if (tokenRateLimited(`oauth-token:${c.req.header("x-forwarded-for") ?? "local"}`, 120)) return c.json({ error: "slow_down" }, 429);
    const ct = c.req.header("content-type") ?? "";
    const f = ct.includes("json") ? ((await c.req.json().catch(() => ({}))) as Record<string, string>) : Object.fromEntries(Object.entries(await c.req.parseBody().catch(() => ({}))).map(([k, v]) => [k, String(v)]));
    c.header("cache-control", "no-store");
    let res;
    if (f.grant_type === "authorization_code") res = await exchangeCode(deps.db, { code: f.code ?? "", clientId: f.client_id ?? "", redirectUri: f.redirect_uri ?? "", verifier: f.code_verifier ?? "" });
    else if (f.grant_type === "refresh_token") res = await refreshTokens(deps.db, { refreshToken: f.refresh_token ?? "", clientId: f.client_id ?? "" });
    else return c.json({ error: "unsupported_grant_type" }, 400);
    return "error" in res ? c.json(res, 400) : c.json(res);
  });
  return app;
}

/** بخش وابسته به نشست پنل (زیر /api): اطلاعات کلاینت و ثبت رضایت کاربر. */
export function oauthApiRoutes(deps: AppDeps) {
  return new Hono<AppEnv>()
    .use(requireAuth(deps), sessionOnly, requirePerm("mcp.use"))

    .get("/client/:id", async (c) => {
      const client = await getClient(deps.db, c.req.param("id"));
      if (!client) fail(404, "برنامهٔ درخواست‌کننده شناخته‌شده نیست");
      return c.json({ id: client.id, name: client.name });
    })

    /** کاربر اجازه می‌دهد (یا رد می‌کند)؛ پاسخ آدرسی است که مرورگر باید به آن برود. */
    .post("/approve", async (c) => {
      const b = await parseBody(c, z.object({
        clientId: z.string(), redirectUri: z.string(), codeChallenge: z.string().min(20).max(200), state: z.string().max(500).optional(),
        scope: z.enum(["read", "write"]), deny: z.boolean().optional(),
      }));
      const client = await getClient(deps.db, b.clientId);
      if (!client || !client.redirectUris.includes(b.redirectUri)) fail(400, "کلاینت یا redirect_uri نامعتبر است");
      const url = new URL(b.redirectUri);
      if (b.deny) url.searchParams.set("error", "access_denied");
      else {
        url.searchParams.set("code", await createAuthCode(deps.db, { clientId: b.clientId, userId: c.var.user.id, redirectUri: b.redirectUri, codeChallenge: b.codeChallenge, scope: b.scope }));
        await audit(deps.db, { actorId: c.var.user.id, action: "oauth_grant", entity: "oauth_client", entityId: client.id, after: { name: client.name, scope: b.scope } });
      }
      if (b.state) url.searchParams.set("state", b.state);
      return c.json({ redirect: url.toString() });
    });
}
