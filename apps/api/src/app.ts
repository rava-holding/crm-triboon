import { Hono } from "hono";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import { sql } from "drizzle-orm";
import type { AppDeps, AppEnv } from "./context";
import { INTERNAL_KEY, runWithContext } from "./lib/request-context";
import { createLoginLimiter } from "./auth/rateLimit";
import { authRoutes } from "./routes/auth";
import { passwordResetRoutes } from "./routes/password-reset";
import { organizationRoutes, userRoutes } from "./routes/users";
import { settingRoutes } from "./routes/settings";
import { supplierRoutes } from "./routes/suppliers";
import { contactRoutes } from "./routes/contacts";
import { callRoutes } from "./routes/calls";
import { dealRoutes } from "./routes/deals";
import { listRoutes } from "./routes/lists";
import { commissionRoutes } from "./routes/commissions";
import { settlementRoutes } from "./routes/settlements";
import { discoveryRoutes } from "./routes/discovery";
import { integrationRoutes } from "./routes/integrations";
import { aiProviderRoutes } from "./routes/ai-providers";
import { auditRoutes } from "./routes/audit";
import { oauthApiRoutes } from "./routes/oauth";
import { tokenRoutes } from "./routes/tokens";
import { reportRoutes } from "./routes/reports";
import { dashboardRoutes } from "./routes/dashboard";
import { requestRoutes } from "./routes/requests";
import { leadRoutes } from "./routes/leads";
import { creditRoutes } from "./routes/credits";
import { catalogRoutes } from "./routes/catalog";
import { avatarRoutes } from "./routes/avatars";
import { siteFaviconRoutes } from "./routes/site-favicon";
import { scoringRoutes } from "./routes/scoring";
import { accountRoutes } from "./routes/accounts";
import { portalRoutes } from "./routes/portal";
import { devRoutes } from "./routes/dev";

export function createApp(deps: AppDeps) {
  const app = new Hono<AppEnv>().basePath("/api");

  // مبدأ درخواست (وب یا MCP) برای audit و تاریخچه؛ فقط با کلید داخلی فرایند معتبر است
  app.use(async (c, next) => {
    const internal = c.req.header("x-internal-key") === INTERNAL_KEY;
    await runWithContext({ via: internal && c.req.header("x-via") === "mcp" ? "mcp" : "web", tool: internal ? c.req.header("x-mcp-tool") ?? null : null }, next);
  });
  app.use(secureHeaders());
  // فرم‌های cross-origin رد می‌شوند؛ JSON هم فقط از همان origin (بدون CORS) فرستاده می‌شود
  app.use(csrf());

  app.get("/health", async (c) => {
    await deps.db.execute(sql`select 1`);
    return c.json({ ok: true });
  });
  app.route("/auth", authRoutes(deps, createLoginLimiter()));
  app.route("/auth", passwordResetRoutes(deps));
  app.route("/users", userRoutes(deps));
  app.route("/organizations", organizationRoutes(deps));
  app.route("/settings", settingRoutes(deps));
  app.route("/suppliers", supplierRoutes(deps));
  app.route("/contacts", contactRoutes(deps));
  app.route("/calls", callRoutes(deps));
  app.route("/deals", dealRoutes(deps));
  app.route("/barter-lists", listRoutes(deps));
  app.route("/credits", creditRoutes(deps));
  app.route("/catalog", catalogRoutes(deps));
  app.route("/avatars", avatarRoutes(deps));
  app.route("/site-favicon", siteFaviconRoutes(deps));
  app.route("/scoring", scoringRoutes(deps));
  app.route("/accounts", accountRoutes(deps));
  app.route("/portal", portalRoutes(deps));
  app.route("/requests", requestRoutes(deps));
  app.route("/dashboard", dashboardRoutes(deps));
  app.route("/reports", reportRoutes(deps));
  app.route("/tokens", tokenRoutes(deps));
  app.route("/oauth", oauthApiRoutes(deps));
  app.route("/audit", auditRoutes(deps));
  app.route("/discovery", discoveryRoutes(deps));
  app.route("/integrations/ai/providers", aiProviderRoutes(deps));
  app.route("/integrations", integrationRoutes(deps));
  app.route("/commissions", commissionRoutes(deps));
  app.route("/settlements", settlementRoutes(deps));
  app.route("/leads", leadRoutes(deps));
  app.route("/dev", devRoutes(deps));

  app.notFound((c) => c.json({ error: "مسیر پیدا نشد" }, 404));
  app.onError((err, c) => {
    if (err instanceof HTTPException) return err.getResponse();
    console.error(err);
    return c.json({ error: "خطای داخلی سرور" }, 500);
  });
  return app;
}
