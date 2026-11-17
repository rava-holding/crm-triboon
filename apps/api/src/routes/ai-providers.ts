import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { AI_PROVIDER_ROLES, type AiProviderDto } from "@triboon/shared";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { aiProviders } from "../db/schema";
import { audit } from "../lib/audit";
import { encryptSecret } from "../lib/secrets";
import { requireAuth, requirePerm } from "../auth/middleware";
import { providerModel, refreshProviderBalance, type AiProviderRoute } from "../ai/providers";
import { decryptSecret } from "../lib/secrets";

type Row = typeof aiProviders.$inferSelect;

const toDto = (r: Row): AiProviderDto => ({
  id: r.id, name: r.name, baseUrl: r.baseUrl, isKeySet: !!r.secretCiphertext, models: r.models,
  webSearch: r.webSearch === "none" ? "none" : "tools", balancePath: r.balancePath,
  status: r.status === "active" ? "active" : r.status === "exhausted" ? "exhausted" : "inactive",
  statusReason: r.statusReason, statusAt: r.statusAt?.toISOString() ?? null,
  lastBalance: r.lastBalance === null ? null : Number(r.lastBalance), lastBalanceAt: r.lastBalanceAt?.toISOString() ?? null,
  usdPerMillion: r.usdPerMillion === null ? null : Number(r.usdPerMillion), reasoningEffort: r.reasoningEffort === "low" || r.reasoningEffort === "medium" || r.reasoningEffort === "high" ? r.reasoningEffort : null, balancePeak: r.balancePeak === null ? null : Number(r.balancePeak),
});

/** آدرس پایه: فقط https و نه آدرس داخلی شبکه (SSRF)؛ در تست و توسعه localhost هم مجاز است */
export function validateBaseUrl(raw: string): string {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { fail(400, "آدرس نامعتبر است", { baseUrl: "آدرس نامعتبر است" }); }
  const dev = process.env.NODE_ENV !== "production";
  const host = u.hostname.toLowerCase();
  const isLocal = host === "localhost" || host === "[::1]" || /^127\./.test(host);
  if (u.protocol !== "https:" && !(dev && isLocal && u.protocol === "http:")) fail(400, "آدرس باید با https شروع شود", { baseUrl: "فقط https" });
  const internal = isLocal || /^(10|0)\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^\[(fc|fd|fe80)/i.test(host) || host.endsWith(".local") || host.endsWith(".internal");
  if (internal && !(dev && isLocal)) fail(400, "آدرس داخلی شبکه مجاز نیست", { baseUrl: "آدرس داخلی مجاز نیست" });
  return `${u.origin}${u.pathname}`.replace(/\/+$/, "");
}

const Models = z.object(Object.fromEntries(AI_PROVIDER_ROLES.map((r) => [r, z.string().trim().max(120).regex(/^[\w.\-:/@]*$/, "شناسهٔ مدل نامعتبر است").optional()]))).partial();
const ApiKey = z.string().trim().regex(/^[\x21-\x7e]+$/, "کلید نامعتبر است؛ باید کامل و بدون فاصله یا حرف فارسی باشد").max(500);
const Create = z.object({
  name: z.string().trim().min(1, "نام را وارد کنید").max(80),
  baseUrl: z.string().trim().min(1, "آدرس را وارد کنید").max(300),
  apiKey: ApiKey,
  models: Models.refine((m) => !!m.main, "مدل اصلی را وارد کنید"),
  webSearch: z.enum(["tools", "none"]).default("tools"),
  balancePath: z.string().trim().max(100).regex(/^[\w\-./]*$/, "مسیر نامعتبر است").optional(),
  usdPerMillion: z.number().positive("قیمت باید بیشتر از صفر باشد").max(100_000).nullable().optional(),
  reasoningEffort: z.enum(["low", "medium", "high"]).nullable().optional(),
});
const Patch = z.object({
  name: Create.shape.name.optional(), baseUrl: Create.shape.baseUrl.optional(),
  apiKey: ApiKey.or(z.literal("")).optional(), models: Models.optional(),
  webSearch: z.enum(["tools", "none"]).optional(), reasoningEffort: z.enum(["low", "medium", "high"]).nullable().optional(), balancePath: z.string().trim().max(100).regex(/^[\w\-./]*$/).nullable().optional(), usdPerMillion: z.number().positive("قیمت باید بیشتر از صفر باشد").max(100_000).nullable().optional(),
});

function route(deps: AppDeps, r: Row): AiProviderRoute {
  return { id: r.id, name: r.name, baseUrl: r.baseUrl, key: r.secretCiphertext ? decryptSecret(r.secretCiphertext, deps.secretKey) : "", models: r.models, webSearch: r.webSearch === "none" ? "none" : "tools", balancePath: r.balancePath, usdPerMillion: r.usdPerMillion === null ? null : Number(r.usdPerMillion), reasoningEffort: r.reasoningEffort === "low" || r.reasoningEffort === "medium" || r.reasoningEffort === "high" ? r.reasoningEffort : null };
}

export function aiProviderRoutes(deps: AppDeps) {
  const { db } = deps;
  const get = async (id: string) => {
    const n = Number(id);
    const [row] = Number.isInteger(n) ? await db.select().from(aiProviders).where(eq(aiProviders.id, n)) : [];
    if (!row) fail(404, "ارائه‌دهنده پیدا نشد");
    return row;
  };
  return new Hono<AppEnv>()
    .use(requireAuth(deps))
    // نوشتن (به‌ویژه کلید) فقط از داخل پنل؛ توکن Bearer/MCP نمی‌تواند
    .use(async (c, next) => { if (c.req.method !== "GET" && c.var.token) fail(403, "ارائه‌دهندهٔ هوش مصنوعی فقط از داخل پنل تغییر می‌کند"); await next(); })

    .get("/", requirePerm("settings.view"), async (c) => {
      const rows = await db.select().from(aiProviders).orderBy(aiProviders.id);
      return c.json(rows.map(toDto));
    })

    .post("/", requirePerm("settings.manage"), async (c) => {
      const b = await parseBody(c, Create);
      const baseUrl = validateBaseUrl(b.baseUrl);
      const [row] = await db.insert(aiProviders).values({
        name: b.name, baseUrl, secretCiphertext: encryptSecret(b.apiKey, deps.secretKey), models: b.models as Record<string, string>,
        webSearch: b.webSearch, balancePath: b.balancePath || null, usdPerMillion: b.usdPerMillion == null ? null : String(b.usdPerMillion), reasoningEffort: b.reasoningEffort ?? null, updatedBy: c.var.user.id,
      }).returning();
      await audit(db, { actorId: c.var.user.id, action: "create", entity: "ai_provider", entityId: String(row.id), after: { name: b.name, baseUrl, models: b.models } });
      return c.json(toDto(row), 201);
    })

    .patch("/:id", requirePerm("settings.manage"), async (c) => {
      const before = await get(c.req.param("id"));
      const b = await parseBody(c, Patch);
      const set: Partial<typeof aiProviders.$inferInsert> = { updatedBy: c.var.user.id };
      if (b.name !== undefined) set.name = b.name;
      if (b.baseUrl !== undefined) set.baseUrl = validateBaseUrl(b.baseUrl);
      if (b.apiKey) set.secretCiphertext = encryptSecret(b.apiKey, deps.secretKey);
      if (b.models !== undefined) {
        const models = { ...before.models, ...b.models } as Record<string, string>;
        for (const k of Object.keys(models)) if (!models[k]) delete models[k];
        if (!models.main) fail(400, "مدل اصلی را وارد کنید", { models: "مدل اصلی لازم است" });
        set.models = models;
      }
      if (b.webSearch !== undefined) set.webSearch = b.webSearch;
      if (b.balancePath !== undefined) set.balancePath = b.balancePath || null;
      if (b.reasoningEffort !== undefined) set.reasoningEffort = b.reasoningEffort;
      if (b.usdPerMillion !== undefined) set.usdPerMillion = b.usdPerMillion === null ? null : String(b.usdPerMillion);
      // کلید یا آدرس عوض شد و ارائه‌دهنده «اعتبار تمام شد» بود: دوباره غیرفعال معمولی (کاربر خودش فعال می‌کند)
      if ((b.apiKey || b.baseUrl) && before.status === "exhausted") { set.status = "inactive"; set.statusReason = null; set.statusAt = null; }
      const [row] = await db.update(aiProviders).set(set).where(eq(aiProviders.id, before.id)).returning();
      await audit(db, { actorId: c.var.user.id, action: "update", entity: "ai_provider", entityId: String(before.id), before: { name: before.name, baseUrl: before.baseUrl, models: before.models }, after: { name: row.name, baseUrl: row.baseUrl, models: row.models, keyChanged: !!b.apiKey } });
      return c.json(toDto(row));
    })

    .delete("/:id", requirePerm("settings.manage"), async (c) => {
      const row = await get(c.req.param("id"));
      await db.delete(aiProviders).where(eq(aiProviders.id, row.id));
      await audit(db, { actorId: c.var.user.id, action: "delete", entity: "ai_provider", entityId: String(row.id), before: { name: row.name, baseUrl: row.baseUrl } });
      return c.json({ ok: true });
    })

    .post("/:id/activate", requirePerm("settings.manage"), async (c) => {
      const row = await get(c.req.param("id"));
      if (!row.secretCiphertext || !row.models.main) fail(400, "کلید و مدل اصلی لازم است");
      const out = await db.transaction(async (tx) => {
        // اول فعال قبلی را کنار می‌گذاریم تا شاخص یکتای «یک فعال» نشکند
        await tx.update(aiProviders).set({ status: "inactive", statusReason: null, statusAt: new Date() }).where(eq(aiProviders.status, "active"));
        const [r] = await tx.update(aiProviders).set({ status: "active", statusReason: null, statusAt: new Date(), updatedBy: c.var.user.id }).where(eq(aiProviders.id, row.id)).returning();
        return r;
      });
      await audit(db, { actorId: c.var.user.id, action: "ai_provider_activate", entity: "ai_provider", entityId: String(row.id), after: { name: row.name } });
      return c.json(toDto(out));
    })

    .post("/:id/deactivate", requirePerm("settings.manage"), async (c) => {
      const row = await get(c.req.param("id"));
      const [out] = await db.update(aiProviders).set({ status: "inactive", statusReason: null, statusAt: new Date() }).where(eq(aiProviders.id, row.id)).returning();
      await audit(db, { actorId: c.var.user.id, action: "ai_provider_deactivate", entity: "ai_provider", entityId: String(row.id), after: { name: row.name } });
      return c.json(toDto(out));
    })

    // تست اتصال با یک پیام ساده و مدل اصلی؛ روی ارائه‌دهندهٔ غیرفعال هم کار می‌کند
    .post("/:id/test", requirePerm("settings.manage"), async (c) => {
      const row = await get(c.req.param("id"));
      const p = route(deps, row);
      const model = providerModel(p, "main");
      const started = Date.now();
      const done = (status: string, message: string, ok = false) => c.json({ ok, status, message, ms: Date.now() - started });
      if (!p.key || !model) return done("error", "کلید یا مدل اصلی وارد نشده است");
      try {
        const res = await fetch(`${p.baseUrl}/chat/completions`, {
          method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${p.key}` },
          body: JSON.stringify({ model, temperature: 0, max_tokens: 30, messages: [{ role: "user", content: "Reply with the word ok" }] }),
          signal: AbortSignal.timeout(30_000),
        });
        if (res.ok) {
          await refreshProviderBalance(deps, p);
          return done("ok", "اتصال برقرار است", true);
        }
        const raw = await res.text().catch(() => "");
        const detail = raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
        const status = res.status === 401 ? "key" : res.status === 402 ? "credit" : res.status === 404 ? "notfound" : res.status === 403 ? "blocked" : "error";
        return done(status, `خطای ${res.status}${detail ? ` (${detail})` : ""}`);
      } catch (e) { return done("error", `اتصال برقرار نشد (${e instanceof Error ? e.message : "خطا"})`); }
    })

    .get("/:id/models", requirePerm("settings.manage"), async (c) => {
      const row = await get(c.req.param("id"));
      const p = route(deps, row);
      try {
        const res = await fetch(`${p.baseUrl}/models`, { headers: { authorization: `Bearer ${p.key}` }, signal: AbortSignal.timeout(15_000) });
        if (!res.ok) return c.json([]);
        const data = await res.json() as { data?: { id?: string; display_name?: string; name?: string }[] };
        return c.json((data.data ?? []).filter((m): m is { id: string; display_name?: string; name?: string } => typeof m.id === "string").map((m) => ({ id: m.id, name: m.display_name ?? m.name ?? m.id })));
      } catch { return c.json([]); }
    })

    .get("/:id/balance", requirePerm("settings.view"), async (c) => {
      const row = await get(c.req.param("id"));
      const bal = await refreshProviderBalance(deps, route(deps, row));
      return c.json({ balance: bal });
    });
}
