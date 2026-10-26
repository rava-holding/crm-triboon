import { Hono } from "hono";
import { AiError, aiConfig, chatJson, spentTodayUsd } from "../ai/llm";
import { getCrmAdapter } from "../integrations/crm";
import type { AppDeps, AppEnv } from "../context";
import { requireAuth, requirePerm } from "../auth/middleware";

export function integrationRoutes(deps: AppDeps) {
  return new Hono<AppEnv>()
    .use(requireAuth(deps))

    .get("/ai/usage", requirePerm("settings.view"), async (c) => {
      const cfg = await aiConfig(deps);
      return c.json({ configured: !!cfg, model: cfg?.model ?? null, spentTodayUsd: await spentTodayUsd(deps.db), capUsd: cfg?.capUsd ?? null });
    })

    /** تست اتصال: یک پرسش کوتاه؛ نتیجه (و هزینه) در ai_usage ثبت می‌شود. */
    .post("/ai/test", requirePerm("settings.manage"), async (c) => {
      const started = Date.now();
      try {
        const reply = await chatJson(deps, "test", "Reply with JSON only: {\"ok\":true}", "ping", { timeoutMs: 30_000 }) as { ok?: boolean };
        return c.json({ ok: reply.ok === true, message: reply.ok === true ? "اتصال برقرار است" : "پاسخ غیرمنتظره", ms: Date.now() - started });
      } catch (e) {
        return c.json({ ok: false, message: e instanceof AiError ? e.message : "خطای نامشخص", ms: Date.now() - started });
      }
    })

    .post("/crm/test", requirePerm("settings.manage"), async (c) => c.json(await (await getCrmAdapter(deps)).ping()));
}
