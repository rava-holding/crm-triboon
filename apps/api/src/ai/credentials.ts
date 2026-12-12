import { eq } from "drizzle-orm";
import type { AppDeps } from "../context";
import { isProduction } from "../env";
import { tryDecryptPayload } from "../lib/secrets";
import { aiProviders, settings } from "../db/schema";

const ENV_SECRET: Record<string, string> = {
  "ai.openrouterApiKey": "AI_OPENROUTER_API_KEY",
};

/** مقدار secret از env برای توسعهٔ محلی وقتی DB قدیمی است؛ در production استفاده نمی‌شود. */
export function secretEnvFallback(settingKey: string): string | null {
  if (isProduction()) return null;
  const envName = ENV_SECRET[settingKey];
  const v = envName ? process.env[envName]?.trim() : "";
  return v || null;
}

async function ciphertextFor(deps: AppDeps, key: string): Promise<string | null> {
  const [row] = await deps.db.select({ ct: settings.secretCiphertext }).from(settings).where(eq(settings.key, key));
  return row?.ct ?? null;
}

/** آیا حداقل یک مسیر هوش مصنوعی (OpenRouter یا ارائه‌دهندهٔ فعال) قابل استفاده است؟ */
export async function aiCredentialsHealth(deps: AppDeps): Promise<"ready" | "stale" | "unset"> {
  let sawStale = false;

  const orCt = await ciphertextFor(deps, "ai.openrouterApiKey");
  if (orCt) {
    const d = tryDecryptPayload(orCt, deps.secretKey);
    if (d.ok) return "ready";
    sawStale = true;
  } else if (secretEnvFallback("ai.openrouterApiKey")) return "ready";

  const [prov] = await deps.db.select({ ct: aiProviders.secretCiphertext }).from(aiProviders).where(eq(aiProviders.status, "active")).limit(1);
  if (prov?.ct) {
    const d = tryDecryptPayload(prov.ct, deps.secretKey);
    if (d.ok) return "ready";
    sawStale = true;
  }

  if (sawStale) return "stale";
  return "unset";
}