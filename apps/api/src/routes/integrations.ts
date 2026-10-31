import { Hono } from "hono";
import { z } from "zod";
import { AiError, aiConfig, chatJson, spentTodayUsd } from "../ai/llm";
import { getCrmAdapter } from "../integrations/crm";
import { MailError, mailStatus, sendMail } from "../integrations/mail";
import { parseBody, type AppDeps, type AppEnv } from "../context";
import { requireAuth, requirePerm } from "../auth/middleware";

const MailTestBody = z.object({ to: z.string().trim().toLowerCase().pipe(z.email("ایمیل نامعتبر است")) });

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

    .post("/crm/test", requirePerm("settings.manage"), async (c) => c.json(await (await getCrmAdapter(deps)).ping()))

    .get("/mail/status", requirePerm("settings.view"), (c) => c.json(mailStatus()))

    /** ایمیل آزمایشی به آدرسی که مدیر می‌دهد. */
    .post("/mail/test", requirePerm("settings.manage"), async (c) => {
      const { to } = await parseBody(c, MailTestBody);
      const started = Date.now();
      try {
        await sendMail({ to, subject: "ایمیل آزمایشی CRM تریبون", text: "این یک ایمیل آزمایشی از سامانه CRM تریبون است. اگر آن را می‌بینید، ارسال ایمیل درست کار می‌کند." });
        return c.json({ ok: true, message: `ایمیل به ${to} ارسال شد`, ms: Date.now() - started });
      } catch (e) {
        return c.json({ ok: false, message: e instanceof MailError ? e.message : "خطای نامشخص", ms: Date.now() - started });
      }
    });
}
