import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { settingByKey, SETTINGS, validateSettingValue, type SettingDto } from "@triboon/shared";
import type { Db } from "../db/client";
import { settings } from "../db/schema";
import { fail, parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { tryDecryptPayload } from "../lib/secrets";
import { encryptSecret } from "../lib/secrets";
import { secretEnvFallback } from "../ai/credentials";
import { requireAuth, requirePerm } from "../auth/middleware";

/** مقدار یک تنظیم غیرمحرمانه، یا مقدار پیش‌فرض. */
export async function readSetting(db: Db, key: string) {
  const def = settingByKey(key);
  if (!def || def.type === "secret") throw new Error(`unknown or secret setting: ${key}`);
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key));
  return (row?.value as SettingDto["value"] | undefined) ?? def.default;
}

/** مقدار رمزگشایی‌شدهٔ یک secret برای استفادهٔ داخلی سرور؛ هرگز به کلاینت برنمی‌گردد. */
export async function readSecret(deps: AppDeps, key: string): Promise<string | null> {
  if (settingByKey(key)?.type !== "secret") throw new Error(`not a secret setting: ${key}`);
  const [row] = await deps.db.select({ ct: settings.secretCiphertext }).from(settings).where(eq(settings.key, key));
  if (row?.ct) {
    const d = tryDecryptPayload(row.ct, deps.secretKey);
    if (d.ok) return d.plain;
  }
  return secretEnvFallback(key);
}

const PutBody = z.object({ value: z.unknown() });

export function settingRoutes(deps: AppDeps) {
  const { db } = deps;
  return new Hono<AppEnv>()
    .use(requireAuth(deps))
    .get("/", requirePerm("settings.view"), async (c) => {
      const rows = await db.select().from(settings);
      const byKey = new Map(rows.map((r) => [r.key, r]));
      const out: SettingDto[] = SETTINGS.map((def) => {
        const row = byKey.get(def.key);
        if (def.type === "secret") {
          const ct = row?.secretCiphertext ?? null;
          const dec = tryDecryptPayload(ct, deps.secretKey);
          const secretStale = !!ct && !dec.ok;
          const envFallback = secretEnvFallback(def.key);
          return {
            def,
            value: null,
            isSet: dec.ok || (!!envFallback && !ct),
            secretStale: secretStale || undefined,
            updatedAt: row?.updatedAt.toISOString() ?? null,
          };
        }
        return {
          def, value: (row?.value as SettingDto["value"] | undefined) ?? def.default,
          isSet: !!row, updatedAt: row?.updatedAt.toISOString() ?? null,
        };
      });
      return c.json(out);
    })
    .put("/:key", requirePerm("settings.manage"), async (c) => {
      const def = settingByKey(c.req.param("key"));
      if (!def) fail(404, "تنظیم پیدا نشد");
      if (def.type === "secret" && c.var.token) fail(403, "کلیدهای محرمانه فقط از داخل پنل تغییر می‌کنند");
      const { value } = await parseBody(c, PutBody);
      const v = validateSettingValue(def, value);
      if (!v.ok) fail(400, v.error, { value: v.error });
      // کلید API با فاصله یا کاراکتر فارسی به هدر Authorization نمی‌رسد و خطای گنگ می‌دهد؛ همین‌جا رد می‌شود
      const asciiSecrets = new Set([
        "ai.openrouterApiKey",
        "seo.openPageRankKey",
        "seo.ahrefsApiKey",
        "seo.pageSpeedApiKey",
        "seo.cruxApiKey",
      ]);
      if (asciiSecrets.has(def.key) && v.value !== null) {
        const key = String(v.value).trim();
        if (!/^[\x21-\x7e]+$/.test(key)) fail(400, "کلید نامعتبر است؛ باید کامل و بدون فاصله یا حرف فارسی باشد", { value: "نامعتبر" });
        v.value = key;
      }

      const [before] = await db.select().from(settings).where(eq(settings.key, def.key));
      const isSecret = def.type === "secret";
      const row = isSecret
        ? { value: null, secretCiphertext: v.value === null ? null : encryptSecret(String(v.value), deps.secretKey) }
        : { value: v.value, secretCiphertext: null };

      await db.insert(settings)
        .values({ key: def.key, ...row, updatedBy: c.var.user.id, updatedAt: new Date() })
        .onConflictDoUpdate({ target: settings.key, set: { ...row, updatedBy: c.var.user.id, updatedAt: new Date() } });

      // مقدار secret هرگز در audit نمی‌رود؛ فقط «تنظیم شد/پاک شد»
      const mask = (set: boolean) => (set ? "«تنظیم‌شده»" : null);
      await audit(db, {
        actorId: c.var.user.id, action: "update", entity: "setting", entityId: def.key,
        before: isSecret ? mask(!!before?.secretCiphertext) : (before?.value ?? null),
        after: isSecret ? mask(v.value !== null) : v.value,
      });
      return c.json({ ok: true });
    });
}
