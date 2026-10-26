import type { Context } from "hono";
import type { Hono } from "hono";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { can } from "@triboon/shared";
import type { AppDeps, SessionUser } from "../context";
import { findBearerUser, mcpEnabled, tokenRateLimited } from "../auth/tokens";
import { argsDigest, signConfirm, verifyConfirm } from "./confirm";
import { internalClient } from "./dispatch";
import { GUIDE_MARKDOWN, SERVER_INSTRUCTIONS } from "./guide";
import { TOOLS, type ToolDef } from "./tools";
import { extraTools } from "./extra";

export interface McpAuth { user: SessionUser; scope: "read" | "write"; bearer: string }

const MAX_CHARS = 60_000;
const text = (v: unknown) => {
  const s = typeof v === "string" ? v : JSON.stringify(v, null, 1);
  return s.length > MAX_CHARS ? `${s.slice(0, MAX_CHARS)}\n…[خروجی کوتاه شد؛ با فیلتر یا صفحه‌بندی محدودتر بخواهید]` : s;
};
const ok = (v: unknown) => ({ content: [{ type: "text" as const, text: text(v) }] });
const err = (v: unknown) => ({ isError: true, content: [{ type: "text" as const, text: text(v) }] });

/** ابزارهای قابل‌دسترس این کاربر: هم از نظر نقش (RBAC) و هم سطح توکن (read فقط ابزارهای فقط‌خواندنی). */
export const visibleTools = (auth: Pick<McpAuth, "user" | "scope">, all: ToolDef[] = [...TOOLS, ...extraTools]) =>
  all.filter((t) => (!t.perm || can(auth.user.role, t.perm)) && (auth.scope === "write" || t.readOnly));

export function buildMcpServer(deps: AppDeps, api: Hono<any>, auth: McpAuth): McpServer {
  const server = new McpServer({ name: "triboon-barter", version: "1.0.0" }, { instructions: SERVER_INSTRUCTIONS });
  for (const def of visibleTools(auth)) {
    server.registerTool(def.name, {
      title: def.title, description: def.description, inputSchema: def.shape,
      annotations: { readOnlyHint: !!def.readOnly, destructiveHint: !!def.destructive, idempotentHint: !!def.readOnly, openWorldHint: false },
    }, async (args: Record<string, any>) => {
      const call = internalClient(api, auth.bearer, def.name);
      try {
        if (def.risk) {
          const summary = await def.risk(args, call);
          if (summary) {
            const expect = { uid: auth.user.id, tool: def.name, digest: argsDigest(args) };
            if (!args.confirm_token) {
              return ok({
                status: "confirmation_required", summary, confirm_token: signConfirm(deps.secretKey, expect),
                instruction: "این اقدام پرریسک است و هنوز اجرا نشده. خلاصه را عیناً به کاربر نشان دهید و تأیید صریح بگیرید؛ فقط بعد از تأیید، همین ابزار را با همان آرگومان‌ها و confirm_token دوباره صدا بزنید.",
              });
            }
            const v = verifyConfirm(deps.secretKey, args.confirm_token, expect);
            if (v !== "ok") return err({ error: v === "expired" ? "توکن تأیید منقضی شده؛ ابزار را بدون confirm_token صدا بزنید تا خلاصهٔ تازه بگیرید." : v === "used" ? "این توکن تأیید قبلاً مصرف شده." : "توکن تأیید با این آرگومان‌ها نمی‌خواند؛ آرگومان‌ها را عوض نکنید یا دوباره تأیید بگیرید." });
          }
        }
        const res = def.run ? await def.run(args, call) : await call(def.method!, def.path!(args), { query: def.query?.(args), body: def.body?.(args) });
        if (res.status >= 400) return err({ status: res.status, ...(typeof res.data === "object" && res.data ? res.data : { error: String(res.data) }) });
        return ok(def.post ? def.post(res.data, args) : res.data);
      } catch (e) {
        return err({ error: e instanceof Error ? e.message : "خطای نامشخص" });
      }
    });
  }
  server.registerResource("guide", "triboon://guide", { title: "راهنمای پلتفرم", description: "مفاهیم، جریان کار و قواعد تأیید", mimeType: "text/markdown" },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: GUIDE_MARKDOWN }] }));
  return server;
}

/** پاسخ ۴۰۱ استاندارد MCP با اشاره به متادیتای منبع محافظت‌شده (برای OAuth). */
const unauthorized = (c: Context, msg: string, publicUrl: string) =>
  c.json({ error: msg }, 401, { "www-authenticate": `Bearer resource_metadata="${publicUrl}/.well-known/oauth-protected-resource"` });

export function mcpHandler(deps: AppDeps, api: Hono<any>, authenticate: (bearer: string) => Promise<{ user: SessionUser; scope: "read" | "write"; limitKey: string } | null>, publicUrl: () => Promise<string>) {
  return async (c: Context) => {
    if (!(await mcpEnabled(deps.db))) return c.json({ error: "MCP در تنظیمات فعال نیست" }, 404);
    const bearer = c.req.header("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!bearer) return unauthorized(c, "توکن لازم است", await publicUrl());
    const a = await authenticate(bearer);
    if (!a) return unauthorized(c, "توکن نامعتبر یا منقضی است", await publicUrl());
    if (tokenRateLimited(`mcp:${a.limitKey}`, 300)) return c.json({ error: "تعداد درخواست‌ها بیش از حد مجاز است" }, 429);
    const server = buildMcpServer(deps, api, { user: a.user, scope: a.scope, bearer });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    const res = await transport.handleRequest(c.req.raw);
    void server.close();
    return res;
  };
}

export const patAuthenticate = (deps: AppDeps) => async (bearer: string) => {
  const t = await findBearerUser(deps.db, bearer);
  return t ? { user: t.user, scope: t.scope, limitKey: `tok:${t.tokenId}` } : null;
};
