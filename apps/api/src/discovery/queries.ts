import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  classifyQueryDimension,
  cleanDiscoveryQueries,
  DISCOVERY_DEFAULT_QUERY_COUNT,
  DISCOVERY_MAX_QUERIES,
  isNearDuplicatePhrase,
  pickNextQueryChannel,
  QUERY_CHANNEL_APPEND_HINT,
  QUERY_PHRASE_DIMENSION_MIX,
  squashKey,
  type QueryDimension,
} from "@triboon/shared";
import type { AppDeps } from "../context";
import { aiConfig, chatJsonDetailed, queryModelOverride } from "../ai/llm";
import { barterRequests, products } from "../db/schema";
import { loadNeed, packNeedForAi, type BriefAnswer, type NeedContext } from "../scoring/need";
import { readSetting } from "../routes/settings";
import { inferNeedSearchProfile, strategyHintForPrompt } from "./need-strategy";
export const MAX_QUERIES = DISCOVERY_MAX_QUERIES;
export const DEFAULT_QUERY_COUNT = DISCOVERY_DEFAULT_QUERY_COUNT;
/** چند عبارت در ترب و ایمالز (انتخاب هوشمند از فهرست) */
export const MARKETPLACE_QUERIES = 2;

/** این‌ها کالا نیستند و جست‌وجو برایشان نتیجهٔ معناداری ندارد */
const NOT_SEARCHABLE = new Set(["نامشخص", "وجه نقد", "نقد", "سایر", "متفرقه"].map(squashKey));

export interface RequestForQuery {
  title: string; product: string | null; category: string | null; description: string | null; searchQueries: string[];
  purpose?: string | null;
  kind?: string | null;
  products?: { name: string; keywords: string[] }[];
  categoryKeywords?: string[];
  brief?: BriefAnswer[];
  torobRef?: string | null; emallsRef?: string | null;
}

export interface QueryPlan {
  queries: string[];
  dimensions?: QueryDimension[];
  specific: boolean;
  reason: string | null;
  /** جزئیات فنی خطای آخرین query_gen (برای UI بازشونده) */
  reasonDetail?: string | null;
  source: "saved" | "ai" | "rule";
  model?: string;
  usageRecordIds?: number[];
  /** فقط در حالت تکمیل: عبارت‌های تازه (بدون ادغام) */
  added?: string[];
}

const QUERY_GEN_TIMEOUT_MS = { replace: 18_000, complement: 16_000, append_one: 20_000 } as const;

export function instantQueryPrefill(
  r: Pick<RequestForQuery, "title" | "product" | "kind" | "description" | "products" | "categoryKeywords">,
  count: number,
): string[] {
  return relevantFallbackQueries(r, count);
}

export async function readDefaultQueryCount(db: AppDeps["db"]): Promise<number> {
  const n = Number(await readSetting(db, "discovery.defaultQueryCount"));
  if (!Number.isFinite(n)) return DEFAULT_QUERY_COUNT;
  return Math.min(MAX_QUERIES, Math.max(3, Math.floor(n)));
}

/** نرمال‌سازی، حذف تکرار لفظی و شباهت غیرضروری (همان بعد)، سقف max */
export const cleanQueries = (list: readonly string[], max = MAX_QUERIES) => cleanDiscoveryQueries(list, max);

export function mergeComplementQueries(existing: string[], fresh: string[]): string[] {
  const cap = MAX_QUERIES - existing.length;
  if (cap <= 0) return existing;
  const added = cleanDiscoveryQueries(fresh, cap).filter((q) => !existing.some((x) => squashKey(x) === squashKey(q) || isNearDuplicatePhrase(q, x)));
  return [...existing, ...added.slice(0, cap)];
}

/** تک‌عبارت: اول ضد تکرار نزدیک؛ اگر مدل فقط نزدیکِ تکراری داد، همان عبارت با تفاوت جزئی پذیرفته می‌شود (سپس retry در appendOneQueryAi). */
export function mergeAppendOneQueries(existing: string[], fresh: string[]): { merged: string[]; added: string[] } {
  const cap = MAX_QUERIES - existing.length;
  if (cap <= 0) return { merged: existing, added: [] };
  const normalized = cleanDiscoveryQueries(fresh, Math.max(1, cap));
  const strict = normalized.filter((q) => !existing.some((x) => squashKey(x) === squashKey(q) || isNearDuplicatePhrase(q, x)));
  let picked = strict.slice(0, 1);
  if (!picked.length) {
    picked = normalized.filter((q) => !existing.some((x) => squashKey(x) === squashKey(q))).slice(0, 1);
  }
  if (!picked.length) return { merged: existing, added: [] };
  const merged = [...existing, ...picked];
  return { merged, added: picked };
}

export const resolveQueries = (r: Pick<RequestForQuery, "title" | "product" | "searchQueries" | "products">): string[] =>
  r.searchQueries.length ? cleanQueries(r.searchQueries)
    : cleanQueries([r.title || r.product || "", ...(r.products ?? []).flatMap((p) => [p.name, ...p.keywords.slice(0, 2)])]);

const COMMERCIAL_ROLES = ["تولید", "عمده‌فروشی", "پخش", "تأمین", "واردات", "فروش"] as const;
const GOODS_SUPPLY_ROLES = ["خرید عمده", "واردکننده", "تأمین‌کننده سازمانی", "فروشگاه تخصصی", "پخش عمده", "فروش شرکتی", "تأمین برای شرکت‌ها"] as const;

/** وقتی query_gen جواب ندهد: عنوان حفظ می‌شود و عبارت‌ها با نوع نیاز هماهنگ می‌شوند. */
export function relevantFallbackQueries(r: Pick<RequestForQuery, "title" | "product"> & Partial<Pick<RequestForQuery, "kind" | "description" | "products" | "categoryKeywords">>, count: number): string[] {
  const title = r.title.trim();
  const product = (r.product ?? "").trim();
  const core = title || product;
  if (!core) return [];
  const profile = inferNeedSearchProfile(r as RequestForQuery, r.kind);
  const roles = profile === "manufacturer"
    ? (["تولیدکننده", "کارخانه", "سازنده"] as const)
    : profile === "organizational" || profile === "wholesale"
      ? GOODS_SUPPLY_ROLES
      : profile === "goods" || profile === "specialized"
        ? GOODS_SUPPLY_ROLES
        : COMMERCIAL_ROLES;
  const list = [core, ...roles.map((role) => (role.endsWith(core) || role.includes(core) ? role : `${role} ${core}`))];
  const coreKey = squashKey(core);
  const productKey = product ? squashKey(product) : "";
  if (productKey && productKey !== coreKey && (productKey.includes(coreKey) || coreKey.includes(productKey))) {
    list.splice(1, 0, product);
  }
  for (const p of r.products ?? []) {
    const name = p.name?.trim();
    if (name && squashKey(name) !== coreKey && !list.some((q) => squashKey(q) === squashKey(name))) list.push(name);
    for (const k of p.keywords.slice(0, 3)) {
      const kw = k?.trim();
      if (!kw) continue;
      const phrase = /[a-zA-Z]/.test(kw) && !kw.includes(core) && coreKey.length > 1 ? `${kw} ${core}` : kw;
      if (!list.some((q) => squashKey(q) === squashKey(phrase))) list.push(phrase);
    }
  }
  for (const kw of r.categoryKeywords ?? []) {
    const t = kw?.trim();
    if (!t || squashKey(t) === coreKey) continue;
    const phrase = t.includes(core) || core.includes(t) ? t : `${t} ${core}`;
    if (!list.some((q) => squashKey(q) === squashKey(phrase))) list.push(phrase);
  }
  const latinInTitle = core.match(/[a-zA-Z][a-zA-Z0-9\s\-]{1,40}/)?.[0]?.trim();
  if (latinInTitle && !list.some((q) => squashKey(q) === squashKey(latinInTitle))) list.push(latinInTitle);
  if (/مک|mac|apple|اپل/i.test(`${core} ${product}`)) {
    for (const extra of ["واردکننده اپل", "فروش سازمانی مک‌بوک", "MacBook B2B Iran"]) {
      const phrase = extra.includes(core) ? extra : `${extra.replace(/مک‌?بوک/i, "").trim()} ${core}`.replace(/\s+/g, " ").trim();
      if (!list.some((q) => squashKey(q) === squashKey(phrase))) list.push(phrase);
    }
  }
  return cleanQueries(list, Math.max(1, count));
}

export function requestForQueryFromNeed(need: NeedContext, searchQueries?: string[]): RequestForQuery {
  const queries = searchQueries ?? need.searchQueries;
  return {
    title: need.title,
    description: need.description,
    searchQueries: queries,
    purpose: need.purposeKey ?? null,
    product: need.products[0]?.name ?? null,
    category: need.category?.name ?? null,
    products: need.products.map((p) => ({ name: p.name, keywords: p.keywords })),
    categoryKeywords: need.categoryExplicit ? (need.category?.keywords ?? []) : (need.category ? [need.category.name] : []),
    torobRef: need.category?.torobRef ?? null,
    emallsRef: need.category?.emallsRef ?? null,
    brief: need.brief,
    kind: need.kind,
  };
}

export async function loadRequestForQuery(
  deps: AppDeps,
  requestId: number,
  opts: { need?: NeedContext } = {},
): Promise<RequestForQuery | null> {
  const [r] = await deps.db.select({ searchQueries: barterRequests.searchQueries, purpose: barterRequests.purpose }).from(barterRequests).where(eq(barterRequests.id, requestId));
  if (!r) return null;
  const need = opts.need ?? await loadNeed(deps.db, requestId);
  const sq = opts.need ? need.searchQueries : r.searchQueries;
  return requestForQueryFromNeed(need, sq);
}

async function ruleVagueReason(deps: AppDeps, r: RequestForQuery): Promise<string | null> {
  const title = squashKey(r.title);
  const answered = !!r.brief?.length;
  if (NOT_SEARCHABLE.has(title) || (r.product && NOT_SEARCHABLE.has(squashKey(r.product)))) return "این نیاز کالای مشخصی ندارد";
  if (answered || !r.product || squashKey(r.product) !== title) return null;
  const [row] = await deps.db.select({ n: sql<number>`count(*)::int` }).from(barterRequests)
    .innerJoin(products, eq(products.id, barterRequests.productId))
    .where(and(eq(products.name, r.product), inArray(barterRequests.status, ["open", "in_progress"]), isNull(barterRequests.archivedAt)));
  return (row?.n ?? 0) >= 2 && !r.description ? `عنوان نیاز همان محصول کلی «${r.product}» است و توضیحی هم ندارد` : null;
}

const QUERY_GEN_BASE = `You help an Iranian barter team discover INDEPENDENT SUPPLIERS for trade and barter cooperation — manufacturers, factories, wholesalers, importers, distributors, brand agents, specialised shops, and service providers with their own business presence. This is NOT casual consumer shopping.

Reply with JSON only: {"queries":["..."],"specific":true|false,"reason":"short Persian sentence"}.

Before writing phrases:
- Infer the EXACT product or service (goods vs service), who buys it, and scale: retail/consumable, bulk wholesale, organisational procurement, or industrial/specialised equipment. Match phrase style to that scale.
- Separate hard requirements in "essentials" from soft "preferences"; never downgrade essentials.
- Do not drift into adjacent product families, look-alike industrial variants, or unrelated services unless title, description, brief, or products explicitly ask for them.
- Choose supplier roles that realistically exist in Iran for this need (تولیدکننده، واردکننده، توزیع‌کننده، عمده‌فروش، فروشگاه تخصصی، پیمانکار/خدمات) — not every role on every request.
- Do not claim «نمایندگی رسمی» unless essentials explicitly state verified official agency.
- Use common Iranian market wording and legitimate synonyms (e.g. عمده، پخش، B2B، کارخانه) when they help discovery; avoid English-only jargon unless standard for the product.
- If essentials include brand, model, technical specs, city/region, quantity, or budgetCap, weave them into some phrases where they sharpen search — but do not put budget/qty on every phrase.

Rules:
- Output exactly TARGET_COUNT phrases unless the need is too vague (then fewer and specific=false).
- Phrases must be DIVERSE along discovery dimensions (core product/service wording, manufacturer, importer, wholesale/distribution, brand agency/dealership, specialised retailer, organisational B2B, installation/service) — use only dimensions that fit THIS need; never pad with unused roles.
- Each phrase must be a genuinely different search intent, not a tiny edit of another phrase.
- Keep the core product or service meaning from the title in every phrase (do not replace it with a broader or different category).
- Do not change the nature of the need across phrases (e.g. cinema/video camera must not become CCTV, LPR, machine-vision, or generic industrial cameras unless the user asked).
- For tangible goods, do not add installation, maintenance, or unrelated use-cases without evidence in title/description/brief.
- Never output near-synonyms, duplicate stems, or empty generics ("فروشگاه اینترنتی", "خرید آنلاین" alone). Avoid low-value catalog spam.
- Mostly natural Persian; English trade terms only when common in Iran (B2B, brand names).
- Do NOT add "خرید" or "فروشگاه" unless essential; never append "تهاتر" to every phrase.
- Honour title, description, products, brief, and explicit user constraints.
- If "category.role" is catalog_hint_only, do not force that catalog path over the product named in essentials.
- searchProfile and strategyHint describe the need type; follow them.

When "existingQueries" is a non-empty array, output ONLY new complementary phrases not overlapping those (no paraphrase).`;

function queryGenSystem(enhanced: boolean, targetCount: number, complement: boolean): string {
  const extra = enhanced
    ? " In at least two phrases, keep exact brand, model, city/region, and hard constraints from essentials; one phrase may target official import/agent channel when plausible."
    : "";
  const comp = complement ? " User already saved phrases are listed in existingQueries — append-only." : "";
  return QUERY_GEN_BASE.replace("TARGET_COUNT", String(targetCount)) + extra + comp;
}

export type SuggestQueriesMode = "replace" | "complement" | "append_one";

/** یک عبارت تازه با همان مدل «کارهای سبک» پنل هوش مصنوعی؛ بدون صف مخزن. */
async function appendOneQueryAi(
  deps: AppDeps,
  requestId: number,
  r: RequestForQuery,
  existing: string[],
  opts: { model?: string; jobId?: number; need?: NeedContext; nonce?: string },
): Promise<QueryPlan> {
  const cfg = await aiConfig(deps);
  if (!cfg) {
    return {
      queries: existing,
      dimensions: existing.map(classifyQueryDimension),
      specific: true,
      reason: "هوش مصنوعی پیکربندی نشده؛ در تنظیمات › هوش مصنوعی کلید و مدل را تنظیم کنید.",
      source: "rule",
      added: [],
    };
  }
  const model = opts.model ?? (await queryModelOverride(deps)) ?? cfg.model;
  const enhancedQ = (await readSetting(deps.db, "discovery.enhancedQueryGen")) === true;
  const profile = inferNeedSearchProfile(r, r.purpose);
  const needCtx = opts.need ?? (await loadNeed(deps.db, requestId));
  const userPayloadBase = {
    ...packNeedForAi(needCtx),
    searchProfile: profile,
    strategyHint: strategyHintForPrompt(profile),
    phraseDimensionMix: QUERY_PHRASE_DIMENSION_MIX,
    targetCount: 1,
    existingQueries: existing,
  };
  const nonce = opts.nonce?.trim() || `append-${Date.now()}`;
  const t0 = Date.now();
  const maxAttempts = 3;
  let lastUsage: Awaited<ReturnType<typeof chatJsonDetailed>>["usage"] | undefined;
  let lastModel = model;
  const usageIds: number[] = [];

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const attemptNonce = `${nonce}-try${attempt}`;
    const nextChannel = pickNextQueryChannel(existing, attempt);
    const payload = {
      ...userPayloadBase,
      appendOneChannel: nextChannel,
      appendOneChannelHint: QUERY_CHANNEL_APPEND_HINT[nextChannel],
      ...(attempt > 0
        ? {
            appendOneRetry: true,
            rejectReason: "previous_phrase_empty_or_duplicate",
            instruction: "Output exactly ONE new Persian supplier-discovery phrase that is NOT a paraphrase of any existingQueries item (different role, channel, or wording).",
          }
        : {}),
    };
    try {
      const { reply, usage } = await chatJsonDetailed(deps, "query_gen",
        queryGenSystem(enhancedQ, 1, true),
        JSON.stringify(payload),
        {
          requestId,
          jobId: opts.jobId,
          timeoutMs: QUERY_GEN_TIMEOUT_MS.append_one,
          model,
          reasoning: { enabled: false },
          budgetIdempotencyKey: `ai|append_one|r${requestId}|${attemptNonce}`.slice(0, 80),
          budgetNonce: attemptNonce,
        });
      lastUsage = usage;
      lastModel = usage.model || model;
      if (usage.recordId) usageIds.push(usage.recordId);
      const out = reply as { queries?: unknown };
      const fresh = cleanQueries(Array.isArray(out.queries) ? out.queries.filter((q): q is string => typeof q === "string") : []);
      const { merged, added } = mergeAppendOneQueries(existing, fresh);
      if (added.length) {
        return {
          queries: merged,
          dimensions: merged.map(classifyQueryDimension),
          specific: true,
          reason: null,
          source: "ai",
          model: lastModel,
          usageRecordIds: usageIds.length ? usageIds : undefined,
          added,
        };
      }
      if (attempt < maxAttempts - 1) continue;
    } catch (e) {
      const why = e instanceof Error ? e.message : "هوش مصنوعی پاسخی نداد";
      if (attempt < maxAttempts - 1 && !/کلید|پیکربندی|هم‌خوان|401|403/.test(why)) continue;
      return {
        queries: existing,
        dimensions: existing.map(classifyQueryDimension),
        specific: true,
        reason: /کلید|پیکربندی|هم‌خوان|401|403/.test(why)
          ? "کلید یا مدل هوش مصنوعی مشکل دارد؛ تنظیمات › هوش مصنوعی را بررسی کنید."
          : "ساخت عبارت با AI الان انجام نشد؛ دوباره تلاش کنید یا دستی بنویسید.",
        reasonDetail: `${why} | elapsedMs=${Date.now() - t0}`,
        source: "rule",
        added: [],
      };
    }
  }

  return {
    queries: existing,
    dimensions: existing.map(classifyQueryDimension),
    specific: true,
    reason: "مدل عبارت جدیدی پیشنهاد نداد؛ دستی بنویسید یا دوباره تلاش کنید.",
    reasonDetail: `ai_empty_or_duplicate_after_${maxAttempts}_attempts`,
    source: "ai",
    model: lastModel,
    usageRecordIds: usageIds.length ? usageIds : undefined,
    added: [],
  };
}

export async function suggestQueries(
  deps: AppDeps,
  requestId: number,
  r: RequestForQuery,
  opts: { model?: string; jobId?: number; mode?: SuggestQueriesMode; existing?: string[]; need?: NeedContext; nonce?: string } = {},
): Promise<QueryPlan> {
  const vague = await ruleVagueReason(deps, r);
  const mode = opts.mode ?? "replace";
  const existing = cleanQueries(opts.existing ?? (mode === "complement" || mode === "append_one" ? r.searchQueries : []));
  if (mode === "append_one") {
    return appendOneQueryAi(deps, requestId, r, existing, {
      model: opts.model,
      jobId: opts.jobId,
      need: opts.need,
      nonce: opts.nonce,
    });
  }
  const defaultCount = await readDefaultQueryCount(deps.db);
  const cfg = await aiConfig(deps);
  if (cfg) {
    const model = opts.model ?? (await queryModelOverride(deps)) ?? cfg.model;
    const enhancedQ = (await readSetting(deps.db, "discovery.enhancedQueryGen")) === true;
    const profile = inferNeedSearchProfile(r, r.purpose);
    const needCtx = opts.need ?? (await loadNeed(deps.db, requestId));
    const complement = mode === "complement";
    const userPayload = {
      ...packNeedForAi(needCtx),
      searchProfile: profile,
      strategyHint: strategyHintForPrompt(profile),
      phraseDimensionMix: QUERY_PHRASE_DIMENSION_MIX,
      targetCount: complement ? Math.min(defaultCount, Math.max(1, MAX_QUERIES - existing.length)) : defaultCount,
      ...(complement && existing.length ? { existingQueries: existing } : {}),
    };
    const target = userPayload.targetCount as number;
    const nonce = opts.nonce?.trim();
    const timeoutMs = QUERY_GEN_TIMEOUT_MS[mode];
    const t0 = Date.now();
    try {
      const { reply, usage } = await chatJsonDetailed(deps, "query_gen",
        queryGenSystem(enhancedQ, target, complement),
        JSON.stringify(userPayload),
        {
          requestId, jobId: opts.jobId, timeoutMs, model,
          ...(nonce ? { budgetIdempotencyKey: `ai|query_gen|r${requestId}|${nonce.slice(0, 40)}` } : {}),
        });
      const effectiveModel = usage.model || model;
      const out = reply as { queries?: unknown; specific?: unknown; reason?: unknown };
      const rawList = Array.isArray(out.queries) ? out.queries.filter((q): q is string => typeof q === "string") : [];
      const fresh = cleanQueries(rawList);
      let queries = complement && existing.length
        ? mergeComplementQueries(existing, fresh)
        : fresh;
      if (mode === "replace" && queries.length < target) {
        queries = mergeComplementQueries(queries, relevantFallbackQueries(r, target));
      }
      const specific = out.specific !== false && !NOT_SEARCHABLE.has(squashKey(r.title));
      const usageRecordIds = usage.recordId ? [usage.recordId] : undefined;
      const added = complement ? queries.slice(existing.length) : undefined;
      if (queries.length || !specific) {
        return {
          queries: queries.length ? queries : relevantFallbackQueries(r, target),
          dimensions: (queries.length ? queries : relevantFallbackQueries(r, target)).map(classifyQueryDimension),
          specific, reason: typeof out.reason === "string" ? out.reason.slice(0, 300) : null, source: "ai", model: effectiveModel, usageRecordIds, added,
        };
      }
    } catch (e) {
      const why = e instanceof Error ? e.message : "هوش مصنوعی پاسخی نداد";
      const elapsedMs = Date.now() - t0;
      const tech = `${why} | elapsedMs=${elapsedMs} | mode=${mode} | providerModel=${model}`;
      const queries = mode === "complement"
        ? existing
        : relevantFallbackQueries(r, target);
      return {
        queries,
        dimensions: queries.map(classifyQueryDimension),
        specific: true,
        reason: mode === "complement"
          ? "تکمیل هوشمند الان انجام نشد؛ عبارت‌های فعلی حفظ شدند."
          : "پیشنهاد مدل ناموفق بود. عبارت‌ها از روی عنوان نیاز ساخته شد.",
        reasonDetail: tech,
        source: "rule",
        added: mode === "complement" ? [] : undefined,
      };
    }
  }
  const fallback = relevantFallbackQueries(r, await readDefaultQueryCount(deps.db));
  return { queries: fallback.length ? fallback : resolveQueries(r), dimensions: (fallback.length ? fallback : resolveQueries(r)).map(classifyQueryDimension), specific: !vague, reason: vague ?? "هوش مصنوعی در دسترس نیست؛ عبارت‌ها از روی عنوان نیاز ساخته شد", source: "rule" };
}

export async function prepareQueries(deps: AppDeps, requestId: number, r: RequestForQuery, force = false, opts: { model?: string; jobId?: number; prefillOnly?: boolean } = {}): Promise<QueryPlan> {
  if (r.searchQueries.length) {
    const q = cleanQueries(r.searchQueries);
    return { queries: q, dimensions: q.map(classifyQueryDimension), specific: true, reason: null, source: "saved" };
  }
  if (opts.prefillOnly) {
    const count = await readDefaultQueryCount(deps.db);
    const rules = instantQueryPrefill(r, count);
    try {
      const { composeInitialPhraseList, unusedPoolEntries } = await import("./phrase-pool.js");
      const { entries, model } = await unusedPoolEntries(deps, requestId, [], { model: opts.model });
      const composed = composeInitialPhraseList(entries, rules, count);
      const queries = composed.queries.length ? composed.queries : rules;
      const source = composed.queries.length ? composed.source : "rule";
      return {
        queries,
        dimensions: queries.map(classifyQueryDimension),
        specific: true,
        reason: null,
        source,
        ...(source === "ai" && model ? { model } : {}),
      };
    } catch {
      return { queries: rules, dimensions: rules.map(classifyQueryDimension), specific: true, reason: null, source: "rule" };
    }
  }
  const plan = await suggestQueries(deps, requestId, r, opts);
  if (plan.source === "ai" && plan.specific) await deps.db.update(barterRequests).set({ searchQueries: plan.queries }).where(eq(barterRequests.id, requestId));
  return force ? { ...plan, specific: true } : plan;
}