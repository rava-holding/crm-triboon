import { randomUUID } from "node:crypto";
import { and, eq, gte, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { aiUsage, budgetReservations } from "../db/schema";
import type { AppDeps } from "../context";
import { secretEnvFallback } from "./credentials";
import { readSecret, readSetting } from "../routes/settings";
import { activeProvider, citationsFromText, markProviderExhausted, providerCostUsd, providerModel, roleForPurpose, type AiProviderRoute } from "./providers";

export class AiError extends Error {
  /** درخواست پیش از رسیدن به مدل رد شد (دیوار آتش جلوی سرویس، معمولاً به‌خاطر محتوای متن) */
  /** خطای گذرا (پاسخ خالی، ۵۰۲/۵۰۳/۵۰۴): تکرار همان پرسش معمولاً جواب می‌دهد */
  retryable = false;
  /** مهلت پرسش تمام شد (نه لغو از بیرون)؛ فقط یک بار تکرار می‌شود چون هر تلاش مهلت کامل می‌خورد */
  timedOut = false;
  /** ثانیه‌های پیشنهادی Retry-After برای ۴۲۹ */
  retryAfterMs?: number;
  constructor(message: string, public blocked = false, public status?: number) { super(message); }
}
export const DEFAULT_BASE = "https://openrouter.ai/api/v1";

export interface AiConfig { key: string; model: string; fallbackModel: string; baseUrl: string; capUsd: number; /** پر است وقتی ارائه‌دهندهٔ سفارشی فعال است */ provider?: AiProviderRoute }

/** تنظیمات هوش مصنوعی؛ null یعنی هنوز کلید یا مدل تنظیم نشده و ویژگی‌های AI خاموش‌اند. با ارائه‌دهندهٔ سفارشی فعال، مدل اصلی و آدرس او برمی‌گردد. */
export async function aiConfig(deps: AppDeps): Promise<AiConfig | null> {
  const or = await openRouterConfig(deps);
  const provider = await activeProvider(deps);
  if (!provider) return or;
  return { key: provider.key, model: providerModel(provider, "main"), fallbackModel: "", baseUrl: provider.baseUrl, capUsd: or?.capUsd ?? Number(await readSetting(deps.db, "ai.dailyCostCapUsd")), provider };
}

/** تنظیمات خود OpenRouter (پشتیبانِ ارائه‌دهندهٔ سفارشی و منبع فهرست مدل‌ها) */
export async function openRouterConfig(deps: AppDeps): Promise<AiConfig | null> {
  const key = (await readSecret(deps, "ai.openrouterApiKey")) ?? secretEnvFallback("ai.openrouterApiKey");
  const model = String(await readSetting(deps.db, "ai.model") ?? "").trim();
  if (!key || !model) return null;
  const relay = String(await readSetting(deps.db, "ai.relayUrl") ?? "").trim().replace(/\/+$/, "");
  const fallbackModel = String(await readSetting(deps.db, "ai.fallbackModel") ?? "").trim();
  return { key, model, fallbackModel: fallbackModel === model ? "" : fallbackModel, baseUrl: relay || DEFAULT_BASE, capUsd: Number(await readSetting(deps.db, "ai.dailyCostCapUsd")) };
}

/** مدل مخصوص ساخت عبارت‌ها و سوال‌های روشن‌ساز (ai.queryModel)؛ undefined یعنی همان مدل اصلی. */
export async function queryModelOverride(deps: AppDeps): Promise<string | undefined> {
  return String(await readSetting(deps.db, "ai.queryModel") ?? "").trim() || undefined;
}

/** مدل دکمهٔ «پیشنهاد هوشمند» در فرم نیاز (ai.suggestModel)؛ خالی = کارهای سبک، باز هم خالی = مدل اصلی. */
export async function suggestModelOverride(deps: AppDeps): Promise<string | undefined> {
  const dedicated = String(await readSetting(deps.db, "ai.suggestModel") ?? "").trim();
  if (dedicated) return dedicated;
  const light = await queryModelOverride(deps);
  if (light) return light;
  const main = String(await readSetting(deps.db, "ai.model") ?? "").trim();
  return main || undefined;
}

/** خطای سرویس هوش مصنوعی را به پیام فارسیِ قابل‌اقدام تبدیل می‌کند؛ متن فنی ته پیام می‌ماند. */
export function friendlyAiError(status: number, model: string, detail: string, service = "OpenRouter"): string {
  const tail = detail ? ` (${detail})` : "";
  switch (status) {
    case 401: return `کلید ${service} معتبر نیست؛ آن را در تنظیمات هوش مصنوعی بررسی کنید${tail}`;
    case 402: return `اعتبار حساب ${service} تمام شده؛ حساب را شارژ کنید${tail}`;
    case 403: return `مدل «${model}» از این سرور در دسترس نیست (۴۰۳: محدودیت منطقه یا سیاست امنیتی). مدل دیگری انتخاب کنید (مثلاً از OpenAI) یا رلهٔ خارج از ایران را در تنظیمات هوش مصنوعی بگذارید${tail}`;
    case 404: return /batch|chat\/completions/i.test(detail)
      ? `مدل «${model}» نسخهٔ ناهم‌زمان (batch) است و برای جست‌وجوی زنده کار نمی‌کند؛ همان مدل را بدون «:batch» انتخاب کنید${tail}`
      : `مدل «${model}» پیدا نشد؛ شناسه را بررسی کنید یا مدل دیگری انتخاب کنید${tail}`;
    case 429: return `تعداد درخواست‌ها به سقف رسید؛ کمی بعد دوباره تلاش کنید${tail}`;
    default: return `خطای سرویس هوش مصنوعی ${status} برای مدل «${model}»${tail}`;
  }
}

export async function spentTodayUsd(db: Db): Promise<number> {
  const start = new Date(); start.setUTCHours(0, 0, 0, 0);
  // نمایش مصرف OpenRouter؛ سقف روزانهٔ اجرا از spentTodayAllProvidersUsd استفاده می‌کند
  const [r] = await db.select({ total: sql<string>`coalesce(sum(${aiUsage.costUsd}), 0)::text` }).from(aiUsage).where(and(gte(aiUsage.at, start), isNull(aiUsage.providerId)));
  return Number(r.total);
}

/** هزینهٔ ثبت‌شدهٔ امروز برای همهٔ ارائه‌دهنده‌ها، از جمله Starimg. */
export async function spentTodayAllProvidersUsd(db: Db): Promise<number> {
  const start = new Date(); start.setUTCHours(0, 0, 0, 0);
  const [r] = await db.select({ total: sql<string>`coalesce(sum(${aiUsage.costUsd}), 0)::text` }).from(aiUsage).where(gte(aiUsage.at, start));
  return Number(r.total);
}

/** رزروهای AI که هنوز نهایی نشده‌اند؛ ردیف completed دوباره با ai_usage جمع نمی‌شود. */
export async function pendingAiReservationUsd(db: Db, exceptKey?: string): Promise<number> {
  const where = and(
    eq(budgetReservations.scope, "job_ai"),
    eq(budgetReservations.status, "in_progress"),
    exceptKey ? ne(budgetReservations.idempotencyKey, exceptKey) : undefined,
  );
  const [r] = await db.select({ total: sql<string>`coalesce(sum(${budgetReservations.reservedUsd}), 0)::text` })
    .from(budgetReservations)
    .where(where);
  return Number(r?.total ?? 0);
}

const LIGHT_AI_PURPOSES = new Set(["request_suggest", "query_gen", "clarify", "catalog_tag", "discovery_estimate"]);
/** جست‌وجوی وب با AI؛ fallback ناگهانی به مدل OpenRouter بدون وب‌سرچ ممنوع */
const WEB_SEARCH_PURPOSES = new Set(["ai_search"]);
/** امتیازدهی کشف؛ سوئیچ به OpenRouter/Haiku پس از خطای Provider ممنوع */
const PROVIDER_STICKY_PURPOSES = new Set(["discovery_score", "model_compare"]);

/** JSON را از پاسخ مدل بیرون می‌کشد (با یا بدون ‎```json). */
export function parseJsonReply(text: string): unknown {
  const m = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = (m ? m[1] : text).trim();
  const start = raw.search(/[{[]/);
  if (start < 0) throw new AiError("پاسخ مدل JSON نبود");
  try { return JSON.parse(raw.slice(start)); } catch { throw new AiError("پاسخ مدل JSON معتبر نبود"); }
}

/** منبع‌هایی که مدل با وب‌سرچ به آن‌ها استناد کرده (OpenRouter: message.annotations[].url_citation) */
export interface Citation { url: string; title?: string }
export interface ChatOpts {
  timeoutMs?: number; model?: string; requestId?: number;
  /** سقف توکن خروجی برای پاسخ کوتاه (مثلاً یک عبارت JSON) */
  maxCompletionTokens?: number;
  /** کشفی که این پرسش برایش است (برای هزینهٔ واقعی هر کشف) */
  jobId?: number;
  /** لغو از بیرون (لغو کشف) */
  signal?: AbortSignal;
  /** افزونه‌های OpenRouter، مثلاً [{ id: "web", max_results: 8 }] برای وب‌سرچ */
  plugins?: unknown[];
  /** false: response_format فرستاده نمی‌شود (بعضی مدل‌ها با وب‌سرچ سازگار نیستند) و فقط متن پاسخ پارس می‌شود */
  jsonMode?: boolean;
  /** تنظیم «تفکر» مدل‌های استدلالی در OpenRouter؛ برای کارهای ساده {enabled:false} تا پاسخ سریع و بدون توکن تفکر بیاید */
  reasoning?: { enabled?: boolean; effort?: "low" | "medium" | "high" };
  /** کلید idempotent رزرو بودجه؛ در نبود، از purpose+job+اثرانگشت پیام ساخته می‌شود */
  budgetIdempotencyKey?: string;
  /** ارائه‌دهندهٔ متفاوت همان متن را دوباره اجرا می‌کند؛ نتیجهٔ OpenRouter جای Starimg را نمی‌گیرد */
  budgetScope?: string;
  /** برای تست اتصال: هر بار کلید تازه، بدون قاطی شدن fallback با همان رزرو */
  budgetNonce?: string;
}

export interface ChatUsage { model: string; promptTokens: number; completionTokens: number; costUsd: number; ms: number; /** شناسهٔ ردیف ai_usage برای اتصال دقیق به job */ recordId?: number }

/** یک پرسش با پاسخ JSON؛ مصرف و هزینه در ai_usage ثبت و سقف روزانه رعایت می‌شود. با opts.model مدل همین پرسش عوض می‌شود (مقایسهٔ مدل‌ها). */
type ChatResult = { reply: unknown; usage: ChatUsage; citations: Citation[] };

/** مهلت پیش‌فرض یک پرسش به ارائه‌دهندهٔ سفارشی (سرچ وب مهلت خودش را می‌دهد) */
const PROVIDER_DEFAULT_MS = 45_000;

function resolveProviderChatModel(p: AiProviderRoute, purpose: string, opts: ChatOpts): string {
  const roleModel = providerModel(p, roleForPurpose(purpose));
  const wanted = opts.model?.trim();
  if (!wanted) return roleModel;
  const pool = new Set<string>([roleModel, ...Object.values(p.models).filter((m): m is string => !!m?.trim())]);
  return pool.has(wanted) ? wanted : roleModel;
}

async function noteAiProviderFailure(
  deps: AppDeps,
  p: AiProviderRoute,
  purpose: string,
  model: string,
  opts: ChatOpts,
  elapsedMs: number,
  detail: string,
) {
  try {
    await deps.db.insert(aiUsage).values({
      purpose,
      model: `${model}#fail`,
      promptTokens: 0,
      completionTokens: 0,
      costUsd: "0",
      requestId: opts.requestId ?? null,
      jobId: opts.jobId ?? null,
      providerId: p.id,
    });
  } catch { /* best-effort */ }
  const { audit } = await import("../lib/audit");
  await audit(deps.db, {
    actorId: null,
    action: "ai_provider_call_failed",
    entity: "ai_usage",
    entityId: purpose,
    after: { provider: p.name, model, elapsedMs, detail: detail.slice(0, 400), requestId: opts.requestId ?? null },
  }).catch(() => undefined);
}
export async function chatJsonDetailed(deps: AppDeps, purpose: string, system: string, user: string, opts: ChatOpts = {}): Promise<ChatResult> {
  if (purpose === "test" && !opts.budgetNonce) opts = { ...opts, budgetNonce: randomUUID() };
  const provider = await activeProvider(deps);
  if (!provider) return withRetries(() => chatJsonOnce(deps, purpose, system, user, opts), opts);
  // کارهای کوتاه (پیشنهاد نیاز و عبارت) روی همان مدل ارائه‌دهنده می‌مانند؛ fallback به مدل دیگر هم کند است هم مدل را عوض می‌کند
  if (LIGHT_AI_PURPOSES.has(purpose)) return chatJsonCompatible(deps, provider, purpose, system, user, opts);
  // با OpenRouter در دسترس، کندی یا قطعی ارائه‌دهنده دوباره روی خودش امتحان نمی‌شود (هر تلاش ۴۰ تا ۶۰ ثانیه می‌سوزاند)؛ همان‌جا به OpenRouter می‌رویم
  const hasBackup = !!(await openRouterConfig(deps));
  try { return await (hasBackup ? chatJsonCompatible(deps, provider, purpose, system, user, opts) : withRetries(() => chatJsonCompatible(deps, provider, purpose, system, user, opts), opts)); }
  catch (e) {
    if (!(e instanceof AiError) || opts.signal?.aborted) throw e;
    // بدون OpenRouter جایی برای برگشت نیست؛ خطای خود ارائه‌دهنده را می‌بینیم
    if (!(await openRouterConfig(deps))) throw e;
    // اعتبار یا کلید ارائه‌دهنده تمام شده: غیرفعالش می‌کنیم تا درخواست‌های بعدی مستقیم سراغ OpenRouter بروند
    if (e.status === 401 || e.status === 402 || (e.status === 403 && /credit|quota|balance|insufficient|اعتبار/i.test(e.message))) await markProviderExhausted(deps, provider.id, e.message);
    const { noteProviderCircuitFailure } = await import("./provider-circuit");
    await noteProviderCircuitFailure(deps, provider.id, purpose, e.status, e.message);
    if (WEB_SEARCH_PURPOSES.has(purpose) && (e.blocked || e.status === 403 || e.status === 401)) throw e;
    if (e.timedOut) throw e;
    if (PROVIDER_STICKY_PURPOSES.has(purpose)) throw e;
    // همین درخواست بدون وقفه با OpenRouter تکرار می‌شود (opts.model اگر باشد شناسهٔ OpenRouter است)
    // opts.model اگر شناسهٔ خود ارائه‌دهنده است (مثل gpt-6-luna) روی OpenRouter وجود ندارد؛ در این حالت مدل پیش‌فرض OpenRouter استفاده می‌شود
    const fb = opts.model && Object.values(provider.models).includes(opts.model) ? { ...opts, model: undefined } : opts;
    return withRetries(() => chatJsonOnce(deps, purpose, system, user, fb), fb);
  }
}

function webPluginResultsCount(opts: ChatOpts): number {
  const webMax = opts.plugins?.find((p): p is { id: string; max_results?: number } => typeof p === "object" && p != null && "id" in p && (p as { id: string }).id === "web")?.max_results;
  return webMax ?? (opts.plugins?.length ? 8 : 0);
}

function aiBudgetFingerprint(system: string, user: string, model?: string): string {
  return `${model ?? ""}\u0000${system}\u0000${user}`;
}

async function withPaidAiBudget(
  deps: AppDeps,
  purpose: string,
  system: string,
  user: string,
  opts: ChatOpts,
  call: () => Promise<ChatResult>,
): Promise<ChatResult> {
  const {
    AI_BUDGET_RESULT_V,
    awaitBudgetReservationOrThrowUncertain,
    beginPaidAiCall,
    markBudgetReservationProviderDispatched,
    parseStoredAiChatResult,
  } = await import("../discovery/paid-budget-hub");
  let lease;
  try {
    lease = await beginPaidAiCall(deps, {
      purpose,
      jobId: opts.jobId,
      requestId: opts.requestId,
      webPluginResults: webPluginResultsCount(opts),
      idempotencyKey: opts.budgetIdempotencyKey,
      fingerprint: aiBudgetFingerprint(system, user, opts.model) + (opts.budgetScope ? `\u0000${opts.budgetScope}` : "") + (opts.budgetNonce ? `\u0000${opts.budgetNonce}` : ""),
    });
  } catch (e) {
    throw new AiError(e instanceof Error ? e.message : "سقف بودجه");
  }

  if (lease.cachedResult) {
    const c = lease.cachedResult;
    return { reply: c.reply, usage: c.usage, citations: c.citations };
  }
  if (lease.completedDuplicate && !lease.cachedResult) {
    throw new AiError("نتیجهٔ کش‌شدهٔ این درخواست در دسترس نیست؛ دوباره با کلید جدید تلاش کنید");
  }
  if (lease.inProgressDuplicate) {
    try {
      const raw = await awaitBudgetReservationOrThrowUncertain(deps, lease.idempotencyKey, { timeoutMs: 10_000, pollMs: 20 });
      const stored = parseStoredAiChatResult(raw);
      if (stored) {
        return { reply: stored.reply, usage: stored.usage, citations: stored.citations };
      }
    } catch (e) {
      throw new AiError(e instanceof Error ? e.message : "نتیجهٔ Provider نامشخص است");
    }
    throw new AiError("درخواست هم‌نام هنوز در حال اجراست؛ بدون محافظت تکرار نمی‌شود");
  }
  if (lease.replay && lease.ledger) {
    throw new AiError("رزرو تکراری بدون مالکیت فعال");
  }

  let dispatched = false;
  try {
    if (lease.ledger && lease.owner) {
      dispatched = await markBudgetReservationProviderDispatched(deps, lease.idempotencyKey, lease.leaseToken);
      if (!dispatched) {
        throw new AiError("رزرو هم‌نام به Provider رسیده؛ فراخوانی مجدد متوقف شد");
      }
    }
    const result = await call();
    if (lease.ledger && lease.owner) {
      const stored = {
        v: AI_BUDGET_RESULT_V,
        reply: result.reply,
        usage: result.usage,
        citations: result.citations,
      };
      await lease.finalize(result.usage.costUsd, stored);
    }
    return result;
  } catch (e) {
    const hold = lease.ledger && lease.owner && (dispatched || (e instanceof AiError && e.timedOut));
    if (lease.ledger && lease.owner && !hold) await lease.release().catch(() => undefined);
    throw e;
  }
}

/** پاسخ خالی یا قطعی گذرای ارائه‌دهنده (که هزینه‌ای هم ندارد) تا ۲ بار با تأخیر تکرار می‌شود */
async function withRetries(call: () => Promise<ChatResult>, opts: ChatOpts): Promise<ChatResult> {
  const maxAttempts = 2;
  for (let attempt = 0; ; attempt++) {
    try { return await call(); }
    catch (e) {
      const cap = e instanceof AiError && e.timedOut ? 1 : maxAttempts;
      if (attempt >= cap - 1 || !(e instanceof AiError && e.retryable) || opts.signal?.aborted) throw e;
      const delay = e instanceof AiError && e.status === 429 && e.retryAfterMs
        ? Math.min(e.retryAfterMs, process.env.NODE_ENV === "test" ? 10 : 30_000)
        : (process.env.NODE_ENV === "test" ? 5 : e instanceof AiError && !e.timedOut && !e.status ? 3000 : 1200) * (attempt + 1);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}

/** یک پرسش روی ارائه‌دهندهٔ سفارشی (سازگار با OpenAI): فقط پارامترهای استاندارد؛ بدون plugins/reasoning/usage مخصوص OpenRouter و بدون هزینهٔ دلاری */
async function chatJsonCompatible(deps: AppDeps, p: AiProviderRoute, purpose: string, system: string, user: string, opts: ChatOpts): Promise<ChatResult> {
  // افزونهٔ دلاری OpenRouter برای ارائه‌دهندهٔ سازگار صورتحساب نمی‌شود؛ tools جداست
  const billOpts = { ...opts, plugins: undefined, budgetScope: opts.budgetScope ?? `provider:${p.id}` };
  return withPaidAiBudget(deps, purpose, system, user, billOpts, async () => {
  const wantsWeb = !!opts.plugins?.length;
  if (wantsWeb && p.webSearch === "none") throw new AiError(`«${p.name}» جست‌وجوی وب ندارد`);
  const model = resolveProviderChatModel(p, purpose, opts);
  const started = Date.now();
  const effort = purpose === "query_gen" ? null : LIGHT_AI_PURPOSES.has(purpose) ? "low" : p.reasoningEffort;
  let res: Response;
  try {
    res = await fetch(`${p.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${p.key}` },
      body: JSON.stringify({
        model, temperature: 0.2,
        ...(effort ? { reasoning_effort: effort } : {}),
        ...(opts.maxCompletionTokens ? { max_tokens: opts.maxCompletionTokens } : {}),
        ...(opts.jsonMode === false || wantsWeb ? {} : { response_format: { type: "json_object" } }),
        ...(wantsWeb ? { tools: [{ type: "web_search" }] } : {}),
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
      }),
      signal: opts.signal ? AbortSignal.any([opts.signal, AbortSignal.timeout(opts.timeoutMs ?? PROVIDER_DEFAULT_MS)]) : AbortSignal.timeout(opts.timeoutMs ?? PROVIDER_DEFAULT_MS),
    });
  } catch (e) {
    const elapsedMs = Date.now() - started;
    const cause = e instanceof Error && e.cause instanceof Error ? ((e.cause as NodeJS.ErrnoException).code ?? e.cause.message) : "";
    const err = new AiError(`اتصال به «${p.name}» برقرار نشد (${e instanceof Error ? e.message : "خطا"}${cause ? `: ${cause}` : ""}; ${elapsedMs}ms; model=${model})`);
    const aborted = !!opts.signal?.aborted;
    err.timedOut = !aborted && e instanceof Error && /timeout|timed out/i.test(`${e.name} ${e.message}`);
    err.retryable = err.timedOut || (!aborted && /fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|UND_ERR|socket|network/i.test(`${e instanceof Error ? e.message : ""} ${cause}`));
    if (err.timedOut || err.retryable) void noteAiProviderFailure(deps, p, purpose, model, opts, elapsedMs, err.message);
    throw err;
  }
  const raw = await res.text().catch(() => "");
  const data = (() => { try { return JSON.parse(raw); } catch { return null; } })() as {
    model?: string; choices?: { finish_reason?: string; message?: { content?: string; annotations?: { type?: string; url_citation?: { url?: string; title?: string } }[] } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number }; error?: { message?: string } | string;
  } | null;
  const errMsg = typeof data?.error === "string" ? data.error : data?.error?.message;
  if (!res.ok) {
    const detail = errMsg ?? raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
    const err = new AiError(friendlyAiError(res.status, model, detail, p.name), res.status === 403, res.status);
    err.retryable = res.status === 502 || res.status === 503 || res.status === 504 || res.status === 429;
    if (res.status === 429) {
      const ra = Number(res.headers.get("retry-after"));
      if (Number.isFinite(ra) && ra > 0) err.retryAfterMs = ra * 1000;
    }
    throw err;
  }
  const promptTokens = data?.usage?.prompt_tokens ?? 0, completionTokens = data?.usage?.completion_tokens ?? 0;
  // هزینهٔ دلاری = توکن × ضریب مدل (از /models) × قیمت هر واحد که در تنظیمات ارائه‌دهنده است؛ بدون قیمت صفر
  const costUsd = await providerCostUsd(p, model, promptTokens + completionTokens);
  const usage: ChatUsage = { model: data?.model ?? model, promptTokens, completionTokens, costUsd, ms: Date.now() - started };
  const [ins] = await deps.db.insert(aiUsage).values({ purpose, model: usage.model, promptTokens: usage.promptTokens, completionTokens: usage.completionTokens, costUsd: costUsd.toFixed(6), requestId: opts.requestId ?? null, jobId: opts.jobId ?? null, providerId: p.id }).returning({ id: aiUsage.id });
  usage.recordId = ins?.id;
  const text = data?.choices?.[0]?.message?.content;
  if (!text) {
    const finish = data?.choices?.[0]?.finish_reason;
    const err = new AiError(`پاسخ خالی از مدل «${model}» (${errMsg ?? (finish ? `finish_reason=${finish}` : "بدنهٔ پاسخ خالی")})`);
    err.retryable = true;
    throw err;
  }
  const annotated = (data?.choices?.[0]?.message?.annotations ?? [])
    .filter((a) => a.type === "url_citation" && a.url_citation?.url)
    .map((a) => ({ url: a.url_citation!.url!, ...(a.url_citation!.title ? { title: a.url_citation!.title } : {}) }));
  const citations = wantsWeb ? (annotated.length ? annotated : citationsFromText(text)) : annotated;
  return { reply: parseJsonReply(text), usage, citations };
  });
}

export async function chatJsonOnce(deps: AppDeps, purpose: string, system: string, user: string, opts: ChatOpts = {}): Promise<ChatResult> {
  const cfg = await openRouterConfig(deps);
  if (!cfg) throw new AiError("کلید یا مدل هوش مصنوعی در تنظیمات وارد نشده است");
  return withPaidAiBudget(deps, purpose, system, user, { ...opts, budgetScope: opts.budgetScope ?? "openrouter" }, async () => {
  const model = opts.model ?? cfg.model;
  // مدل پشتیبان را خود OpenRouter در صورت خطا یا قطعی مدل اصلی امتحان می‌کند
  const fallback = !opts.model && cfg.fallbackModel ? { models: [cfg.model, cfg.fallbackModel] } : {};
  const started = Date.now();
  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${cfg.key}` },
      body: JSON.stringify({
        model, ...fallback, temperature: 0.2, usage: { include: true }, ...(opts.jsonMode === false ? {} : { response_format: { type: "json_object" } }), ...(opts.plugins?.length ? { plugins: opts.plugins } : {}), ...(opts.reasoning ? { reasoning: opts.reasoning } : {}),
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
      }),
      signal: opts.signal ? AbortSignal.any([opts.signal, AbortSignal.timeout(opts.timeoutMs ?? 60_000)]) : AbortSignal.timeout(opts.timeoutMs ?? 60_000),
    });
  } catch (e) {
    // «fetch failed» تنها دلیل واقعی را در cause دارد (ECONNRESET، ENOTFOUND، …)؛ هم در پیام می‌آید هم برای تشخیص گذرا بودن
    const cause = e instanceof Error && e.cause instanceof Error ? ((e.cause as NodeJS.ErrnoException).code ?? e.cause.message) : "";
    const err = new AiError(`اتصال به سرویس هوش مصنوعی برقرار نشد (${e instanceof Error ? e.message : "خطا"}${cause ? `: ${cause}` : ""})`);
    const aborted = !!opts.signal?.aborted;
    // مهلت خودِ پرسش (نه لغو کشف) تمام شده: یک بار دیگر امتحان می‌کنیم
    err.timedOut = !aborted && e instanceof Error && /timeout|timed out/i.test(`${e.name} ${e.message}`);
    // قطعی گذرای شبکه (ری‌استارت سرور، رلهٔ لحظه‌ای در دسترس نبود): چند بار با تأخیر تکرار می‌شود
    err.retryable = err.timedOut || (!aborted && /fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|UND_ERR|socket|network/i.test(`${e instanceof Error ? e.message : ""} ${cause}`));
    throw err;
  }
  const raw = await res.text().catch(() => "");
  const data = (() => { try { return JSON.parse(raw); } catch { return null; } })() as {
    model?: string; choices?: { message?: { content?: string; annotations?: { type?: string; url_citation?: { url?: string; title?: string } }[] } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number }; error?: { message?: string };
  } | null;
  if (!res.ok) {
    const detail = data?.error?.message ?? raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
    const err = new AiError(friendlyAiError(res.status, model, detail), res.status === 403 && !data?.error?.message, res.status);
    err.retryable = res.status === 502 || res.status === 503 || res.status === 504 || res.status === 429;
    if (res.status === 429) {
      const ra = Number(res.headers.get("retry-after"));
      if (Number.isFinite(ra) && ra > 0) err.retryAfterMs = ra * 1000;
    }
    throw err;
  }
  const usage: ChatUsage = { model: data?.model ?? model, promptTokens: data?.usage?.prompt_tokens ?? 0, completionTokens: data?.usage?.completion_tokens ?? 0, costUsd: Number(data?.usage?.cost ?? 0), ms: Date.now() - started };
  const [ins] = await deps.db.insert(aiUsage).values({ purpose, model: usage.model, promptTokens: usage.promptTokens, completionTokens: usage.completionTokens, costUsd: String(usage.costUsd), requestId: opts.requestId ?? null, jobId: opts.jobId ?? null }).returning({ id: aiUsage.id });
  usage.recordId = ins?.id;
  const text = data?.choices?.[0]?.message?.content;
  if (!text) {
    // دلیل را ثبت می‌کنیم تا از لاگ و پیام خطا معلوم شود مشکل از مدل، ارائه‌دهنده یا رله است
    const finish = (data?.choices?.[0] as { finish_reason?: string } | undefined)?.finish_reason;
    const why = data?.error?.message ?? (finish ? `finish_reason=${finish}` : raw.trim() ? raw.replace(/\s+/g, " ").slice(0, 120) : "بدنهٔ پاسخ خالی");
    const err = new AiError(`پاسخ خالی از مدل «${model}» (${why})`);
    err.retryable = true;
    throw err;
  }
  const citations = (data?.choices?.[0]?.message?.annotations ?? [])
    .filter((a) => a.type === "url_citation" && a.url_citation?.url)
    .map((a) => ({ url: a.url_citation!.url!, ...(a.url_citation!.title ? { title: a.url_citation!.title } : {}) }));
  return { reply: parseJsonReply(text), usage, citations };
  });
}

export async function chatJson(deps: AppDeps, purpose: string, system: string, user: string, opts: ChatOpts = {}): Promise<unknown> {
  return (await chatJsonDetailed(deps, purpose, system, user, opts)).reply;
}
