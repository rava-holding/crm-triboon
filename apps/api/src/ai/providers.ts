import { and, eq } from "drizzle-orm";
import type { AppDeps } from "../context";
import { aiProviders } from "../db/schema";
import { audit } from "../lib/audit";
import { decryptSecret } from "../lib/secrets";

/** نقش‌های مدل در ارائه‌دهندهٔ سفارشی؛ نقش خالی به main برمی‌گردد */
export const PROVIDER_ROLES = ["main", "light", "suggest", "search"] as const;
export type ProviderRole = (typeof PROVIDER_ROLES)[number];

export interface AiProviderRoute {
  id: number; name: string; baseUrl: string; key: string;
  models: Partial<Record<ProviderRole, string>>;
  webSearch: "tools" | "none";
  balancePath: string | null;
}

/** هر کار هوش مصنوعی از کدام نقش مدل استفاده می‌کند */
export function roleForPurpose(purpose: string): ProviderRole {
  switch (purpose) {
    case "query_gen": case "clarify": case "company_profile": case "catalog_tag": return "light";
    case "request_suggest": return "suggest";
    case "ai_search": return "search";
    default: return "main";
  }
}

export const providerModel = (p: Pick<AiProviderRoute, "models">, role: ProviderRole) => p.models[role]?.trim() || p.models.main?.trim() || "";

/** ارائه‌دهندهٔ فعال با کلید رمزگشایی‌شده؛ null اگر هیچ‌کدام فعال نیست یا کلید/مدل اصلی ندارد */
export async function activeProvider(deps: AppDeps): Promise<AiProviderRoute | null> {
  const [row] = await deps.db.select().from(aiProviders).where(eq(aiProviders.status, "active")).limit(1);
  if (!row?.secretCiphertext) return null;
  const route: AiProviderRoute = {
    id: row.id, name: row.name, baseUrl: row.baseUrl.replace(/\/+$/, ""), key: decryptSecret(row.secretCiphertext, deps.secretKey),
    models: row.models, webSearch: row.webSearch === "none" ? "none" : "tools", balancePath: row.balancePath,
  };
  return providerModel(route, "main") ? route : null;
}

/** اعتبار ارائه‌دهنده تمام شده: غیرفعال و دلیلش ثبت می‌شود (فقط یک بار، حتی با درخواست‌های هم‌زمان) */
export async function markProviderExhausted(deps: AppDeps, id: number, reason: string) {
  const done = await deps.db.update(aiProviders)
    .set({ status: "exhausted", statusReason: reason.slice(0, 300), statusAt: new Date() })
    .where(and(eq(aiProviders.id, id), eq(aiProviders.status, "active")))
    .returning({ id: aiProviders.id });
  if (done.length) await audit(deps.db, { actorId: null, action: "ai_provider_exhausted", entity: "ai_provider", entityId: String(id), after: { reason } });
}

/** موجودی را از balancePath می‌خواند؛ اولین عدد با نامی شبیه balance/credit/remaining. null یعنی خوانده نشد. */
export async function fetchProviderBalance(p: Pick<AiProviderRoute, "baseUrl" | "key" | "balancePath">): Promise<number | null> {
  if (!p.balancePath) return null;
  try {
    const res = await fetch(`${p.baseUrl}/${p.balancePath.replace(/^\/+/, "")}`, { headers: { authorization: `Bearer ${p.key}` }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const data = await res.json() as unknown;
    const find = (o: unknown, depth = 0): number | null => {
      if (!o || typeof o !== "object" || depth > 3) return null;
      for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
        if (typeof v === "number" && /balance|credit|remain|quota/i.test(k)) return v;
      }
      for (const v of Object.values(o as Record<string, unknown>)) { const r = find(v, depth + 1); if (r !== null) return r; }
      return null;
    };
    return find(data);
  } catch { return null; }
}

/** لینک‌های داخل متن پاسخ (مارک‌داون یا آدرس خام) به‌عنوان منبع وب؛ برای سرویس‌هایی که annotations نمی‌دهند */
export function citationsFromText(text: string): { url: string; title?: string }[] {
  const out = new Map<string, { url: string; title?: string }>();
  for (const m of text.matchAll(/\[([^\]]{0,200})\]\((https?:\/\/[^\s)]+)\)/g)) {
    const url = m[2].replace(/[.,;]+$/, "");
    if (!out.has(url)) out.set(url, { url, ...(m[1].trim() ? { title: m[1].trim() } : {}) });
  }
  for (const m of text.matchAll(/https?:\/\/[^\s)\]>"'`]+/g)) {
    const url = m[0].replace(/[.,;]+$/, "");
    if (!out.has(url)) out.set(url, { url });
  }
  return [...out.values()];
}
