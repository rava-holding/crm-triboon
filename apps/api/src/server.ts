import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import type { AppDeps } from "./context";
import { createApp } from "./app";
import { patAuthenticate, mcpHandler } from "./mcp/server";
import { oauthRoutes } from "./routes/oauth";
import { readSetting } from "./routes/settings";
import { registerSiteCache } from "./scoring/site";

/** سرور کامل: API وب زیر /api به‌علاوهٔ MCP روی /mcp. */
export function createServer(deps: AppDeps) {
  registerSiteCache(deps.db);
  const api = createApp(deps);
  const app = new Hono();
  app.route("/", api);
  app.route("/", oauthRoutes(deps));
  const publicUrl = async () => String((await readSetting(deps.db, "app.publicUrl")) ?? "").replace(/\/+$/, "");
  app.use("/mcp", cors({ origin: "*", allowHeaders: ["authorization", "content-type", "accept", "mcp-session-id", "mcp-protocol-version"], exposeHeaders: ["www-authenticate", "mcp-session-id"] }));
  app.use("/mcp", bodyLimit({ maxSize: 1024 * 1024, onError: (c) => c.json({ error: "بدنهٔ درخواست بیش از ۱ مگابایت است" }, 413) }));
  app.all("/mcp", mcpHandler(deps, api, patAuthenticate(deps), publicUrl));
  // همان MCP با توکن شخصی داخل آدرس (مثل پیگیر): برای Claude Code بدون OAuth و کانکتورهای بدون احراز
  const secretUrl = "/mcp/t/:token";
  app.use(secretUrl, cors({ origin: "*", allowHeaders: ["content-type", "accept", "mcp-session-id", "mcp-protocol-version"], exposeHeaders: ["mcp-session-id"] }));
  app.use(secretUrl, bodyLimit({ maxSize: 1024 * 1024, onError: (c) => c.json({ error: "بدنهٔ درخواست بیش از ۱ مگابایت است" }, 413) }));
  app.all(secretUrl, mcpHandler(deps, api, patAuthenticate(deps), publicUrl));
  return { app, api };
}
