import { Hono } from "hono";
import type { AppDeps } from "./context";
import { createApp } from "./app";
import { patAuthenticate, mcpHandler } from "./mcp/server";
import { readSetting } from "./routes/settings";

/** سرور کامل: API وب زیر /api به‌علاوهٔ MCP روی /mcp. */
export function createServer(deps: AppDeps) {
  const api = createApp(deps);
  const app = new Hono();
  app.route("/", api);
  const publicUrl = async () => String((await readSetting(deps.db, "app.publicUrl")) ?? "").replace(/\/+$/, "");
  app.all("/mcp", mcpHandler(deps, api, patAuthenticate(deps), publicUrl));
  return { app, api };
}
