import { and, eq, sql } from "drizzle-orm";
import type { AppDeps } from "../context";
import { aiProviders } from "../db/schema";
import { audit } from "../lib/audit";
import { tryDecryptPayload } from "../lib/secrets";

/** نقش‌های مدل در ارائه‌دهندهٔ سفارشی؛ نقش خالی به main برمی‌گردد */
export const PROVIDER_ROLES = ["main", "light", "suggest", "search"] as const;
export type ProviderRole = (typeof PROVIDER_ROLES)[number];

export interface AiProviderRoute {
  id: number; name: string; baseUrl: string; key: string;
  models: Partial<Record<ProviderRole, string>>;
  webSearch: "tools" | "none";
  balancePath: string | null;
  /** قیمت دلاری هر ۱ میلیون واحد اعتبار؛ null = نامعلوم */
  usdPerMillion: number | null;
  reasoningEffort: "low" | "medium" | "high" | null;
}

/** هر کار هوش مصنوعی از کدام نقش مدل استفاده می‌کند */
export function roleForPurpose(purpose: string): ProviderRole {
  switch (purpose) {
    case "query_gen": case "clarify": case "company_profile": case "catalog_tag":
    case "seo_insights": case "sales_brief": case "technical_seo": case "discovery_estimate": return "light";
    case "request_suggest": return "suggest";
    case "ai_search": return "search";
    default: return "main";
  }
}

export const providerModel = (p: Pick<AiProviderRoute, "models">, role: ProviderRole) => p.models[role]?.trim() || p.models.main?.trim() || "";

/** موجودی ذخیره‌شدهٔ ارائه‌دهندهٔ فعال، برای کارت هزینه؛ کلید را نمی‌خواند و سرویس را صدا نمی‌زند. */
export async function storedProviderCard(deps: AppDeps): Promise<{ name: string; balance: number | null; balancePeak: number | null; balancePct: number | null; unitsEstimate: number; priced: boolean } | null> {
  const [row] = await deps.db.select({
    name: aiProviders.name,
    balance: aiProviders.lastBalance,
    peak: aiProviders.balancePeak,
    usd: aiProviders.usdPerMillion,
  }).from(aiProviders).where(eq(aiProviders.status, "active")).limit(1);
  if (!row) return null;
  const balance = row.balance == null ? null : Number(row.balance);
  const peak = row.peak == null ? null : Number(row.peak);
  const balancePct = balance != null && peak != null && peak > 0 ? Math.max(0, Math.min(100, Math.round((balance / peak) * 100))) : null;
  return { name: row.name, balance, balancePeak: peak, balancePct, unitsEstimate: 0, priced: row.usd != null && Number(row.usd) > 0 };
}

/** ارائه‌دهندهٔ فعال با کلید رمزگشایی‌شده؛ null اگر هیچ‌کدام فعال نیست یا کلید/مدل اصلی ندارد */
export async function activeProvider(deps: AppDeps): Promise<AiProviderRoute | null> {
  const [row] = await deps.db.select().from(aiProviders).where(eq(aiProviders.status, "active")).limit(1);
  if (!row?.secretCiphertext) return null;
  const dec = tryDecryptPayload(row.secretCiphertext, deps.secretKey);
  if (!dec.ok) return null;
  const route: AiProviderRoute = {
    id: row.id, name: row.name, baseUrl: row.baseUrl.replace(/\/+$/, ""), key: dec.plain,
    models: row.models, webSearch: row.webSearch === "none" ? "none" : "tools", balancePath: row.balancePath,
    usdPerMillion: row.usdPerMillion === null ? null : Number(row.usdPerMillion),
    reasoningEffort: row.reasoningEffort === "low" || row.reasoningEffort === "medium" || row.reasoningEffort === "high" ? row.reasoningEffort : null,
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
export async function fetchProviderBalance(p: Pick<AiProviderRoute, "baseUrl" | "key" | "balancePath">, timeoutMs = 10_000): Promise<number | null> {
  if (!p.balancePath) return null;
  try {
    const res = await fetch(`${p.baseUrl}/${p.balancePath.replace(/^\/+/, "")}`, { headers: { authorization: `Bearer ${p.key}` }, signal: AbortSignal.timeout(timeoutMs) });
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

/** موجودی را می‌خواند و ذخیره می‌کند؛ بیشترین موجودی دیده‌شده (balance_peak) با هر شارژ بالا می‌رود. در خطا null. */
export async function refreshProviderBalance(deps: AppDeps, p: Pick<AiProviderRoute, "id" | "baseUrl" | "key" | "balancePath">, timeoutMs = 10_000): Promise<number | null> {
  const bal = await fetchProviderBalance(p, timeoutMs);
  if (bal !== null) {
    await deps.db.update(aiProviders)
      .set({ lastBalance: String(bal), lastBalanceAt: new Date(), balancePeak: sql`greatest(coalesce(${aiProviders.balancePeak}, 0), ${String(bal)}::numeric)` })
      .where(eq(aiProviders.id, p.id));
  }
  return bal;
}

/** ضریب مدل‌ها از GET /models همان سرویس (فیلد multiplier)؛ موجودی به اندازهٔ توکن × ضریب کم می‌شود. ۶ ساعت کش. */
const multCache = new Map<string, { at: number; byModel: Map<string, number> }>();
const MULT_TTL = 6 * 3_600_000;
export const resetMultiplierCache = () => multCache.clear();
export async function modelMultiplier(p: Pick<AiProviderRoute, "baseUrl" | "key">, model: string): Promise<number> {
  const hit = multCache.get(p.baseUrl);
  if (!hit || Date.now() - hit.at > MULT_TTL) {
    const byModel = new Map<string, number>();
    try {
      const res = await fetch(`${p.baseUrl}/models`, { headers: { authorization: `Bearer ${p.key}` }, signal: AbortSignal.timeout(8_000) });
      if (res.ok) {
        const data = await res.json() as { data?: { id?: unknown; multiplier?: unknown }[] };
        for (const m of data.data ?? []) if (typeof m.id === "string" && typeof m.multiplier === "number" && m.multiplier > 0) byModel.set(m.id, m.multiplier);
      }
    } catch { /* ضریب ۱ فرض می‌شود */ }
    // فهرست خالی (خطا) فقط کوتاه کش می‌شود تا دوباره امتحان کنیم
    multCache.set(p.baseUrl, { at: byModel.size ? Date.now() : Date.now() - MULT_TTL + 60_000, byModel });
    return byModel.get(model) ?? 1;
  }
  return hit.byModel.get(model) ?? 1;
}

/** واحد اعتباری که این مصرف از ارائه‌دهنده کم می‌کند = توکن × ضریب مدل */
export const creditUnits = (tokens: number, multiplier: number) => tokens * multiplier;
/** هزینهٔ دلاری از واحد اعتبار؛ بدون قیمت صفر */
export const unitsToUsd = (p: Pick<AiProviderRoute, "usdPerMillion">, units: number) => (p.usdPerMillion ? (units * p.usdPerMillion) / 1e6 : 0);
export async function providerCostUsd(p: Pick<AiProviderRoute, "baseUrl" | "key" | "usdPerMillion">, model: string, tokens: number): Promise<number> {
  if (!p.usdPerMillion) return 0;
  return unitsToUsd(p, creditUnits(tokens, await modelMultiplier(p, model)));
}
