import { isRelatedListing } from "./product-intent";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  normalizeFa, classifyQueryDimension,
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
  r: Pick<RequestForQuery, "title" | "product" | "kind" | "purpose" | "brief" | "description" | "products" | "categoryKeywords">,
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

const GENERIC_PHRASES = new Set([
  "فروشگاه اینترنتی", "خرید آنلاین", "خرید اینترنتی", "فروشگاه", "قیمت", "خرید", "فروش",
  "تأمین‌کننده", "تولیدکننده", "عمده فروشی", "خدمات", "واردکننده", "بهترین قیمت",
].map(squashKey));

/** فقط خروجی مدل را پالایش می‌کنیم. عبارت‌های ذخیره‌شدهٔ کاربر دست‌نخورده می‌مانند. */
export function cleanGeneratedQueries(raw: string[]): string[] {
  return cleanQueries(raw
    .map((q) => q.trim().replace(/^(?:[-*•]\s+|[۰-۹٠-٩0-9]{1,2}[.)،]\s+)/u, "").trim())
    .filter((q) => /\p{L}/u.test(q) && !/(?:https?:\/\/|www\.|\bsite:)/i.test(q)
      && !GENERIC_PHRASES.has(squashKey(q)) && !NOT_SEARCHABLE.has(squashKey(q))));
}

export function mergeComplementQueries(existing: string[], fresh: string[]): string[] {
  const cap = MAX_QUERIES - existing.length;
  if (cap <= 0) return existing;
  const added = cleanDiscoveryQueries(fresh, MAX_QUERIES).filter((q) => !existing.some((x) => squashKey(x) === squashKey(q) || isNearDuplicatePhrase(q, x)));
  return [...existing, ...added.slice(0, cap)];
}

/** تک‌عبارت: اول ضد تکرار نزدیک؛ اگر مدل فقط نزدیکِ تکراری داد، همان عبارت با تفاوت جزئی پذیرفته می‌شود (سپس retry در appendOneQueryAi). */
export function mergeAppendOneQueries(existing: string[], fresh: string[]): { merged: string[]; added: string[] } {
  const cap = MAX_QUERIES - existing.length;
  if (cap <= 0) return { merged: existing, added: [] };
  const normalized = cleanDiscoveryQueries(fresh, MAX_QUERIES);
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

const COMMERCIAL_ROLES = ["نمایندگی فروش", "خرید عمده", "پخش", "فروش مستقیم", "تولیدکننده", "واردکننده"] as const;
const GOODS_SUPPLY_ROLES = ["خرید عمده", "واردکننده", "تأمین‌کننده سازمانی", "فروشگاه تخصصی", "پخش عمده", "فروش شرکتی", "مرکز فروش"] as const;

/** وقتی query_gen جواب ندهد: عنوان حفظ می‌شود و عبارت‌ها با نوع نیاز هماهنگ می‌شوند. */
export function relevantFallbackQueries(r: Pick<RequestForQuery, "title" | "product"> & Partial<Pick<RequestForQuery, "kind" | "purpose" | "brief" | "description" | "products" | "categoryKeywords">>, count: number): string[] {
  const title = r.title.trim();
  const product = (r.product ?? "").trim();
  const core = title || product;
  if (!core) return [];
  if (/^گیفت?[ ‌]*کارت/u.test(core)) {
    return [core, "خرید " + core, "فروش " + core, "قیمت " + core, "فروشگاه آنلاین " + core,
      "خرید عمده " + core + " با تحویل فوری", "تأمین " + core + " برای شرکت ها"].slice(0, count);
  }
  const profile = inferNeedSearchProfile(r as RequestForQuery, r.purpose ?? r.kind);
  const roles = profile === "service"
    ? ["پیمانکار", "شرکت تخصصی", "مرکز تخصصی", "سفارش", "ارائه‌دهنده خدمات", "تیم متخصص"]
    : profile === "manufacturer"
      ? ["تولیدکننده", "کارخانه", "سازنده", "واحد تولیدی", "سفارش ساخت"]
      : /[0-9۰-۹a-z]|آیفون|سامسونگ|اپل/i.test(core) ? ["نمایندگی فروش", "واردکننده", "خرید عمده", "فروش مستقیم", "پخش عمده"]
      : profile === "general" ? COMMERCIAL_ROLES : GOODS_SUPPLY_ROLES;
  const coreKey = squashKey(core);
  const service = profile === "service";
  const item = core.replace(/^(?:خرید|قیمت|فروش) +/, "");
  const list = [
    core,
    service ? `سفارش ${core}` : core === item ? `خرید ${item}` : `فروشگاه ${item}`,
    service ? `شرکت تخصصی ${core}` : `فروشگاه تخصصی ${item}`,
    service ? `شرکت ارائه دهنده خدمات ${core} برای سازمان ها` : `قیمت و خرید آنلاین ${item}`,
  ];
  const add = (word: string) => {
    const key = squashKey(word);
    if (!key || coreKey.includes(key)) return;
    list.push(key.includes(coreKey) ? word : word + " " + item);
  };
  // Preserve the model, location and other title qualifiers even for broader catalog aliases.
  roles.slice(0, 2).forEach(add);
  for (const p of r.products ?? []) {
    if (squashKey(p.name).includes(coreKey)) add(p.name);
    for (const keyword of p.keywords.slice(0, 2)) add(keyword);
  }
  roles.slice(2).forEach(add);
  if (product && squashKey(product).includes(coreKey)) add(product);
  for (const kw of r.categoryKeywords ?? []) add(kw);
  // Only expand a large requested list. Preserve the subject instead of inventing sizes or locations.
  if (!service && count >= 15) {
    // A bare product and its explicit buy phrase use the same Google query.
    if (item === core) list.splice(1, 1);
    if (profile === "manufacturer" || !/[0-9۰-۹a-z]|آیفون|سامسونگ|اپل/i.test(item)) {
      for (const prefix of ["تولیدکننده", "خرید از تولیدی", "کارخانه", "کارگاه ساخت"]) add(prefix);
    }
    for (const prefix of ["فروش اینترنتی", "فروشگاه آنلاین", "فروش مستقیم", "نمایندگی فروش", "استعلام قیمت",
      "قیمت روز", "خرید آنلاین", "خرید از فروشگاه", "مرکز فروش", "عرضه کننده", "فروشنده",
      "سفارش اینترنتی", "لیست قیمت", "فروش عمده", "مرکز پخش", "توزیع کننده", "تامین کننده",
      "قیمت عمده", "خرید مستقیم", "سفارش عمده", "بازرگانی", "خرید شرکتی", "فروش سازمانی",
      "خرید عمده از تامین کننده", "قیمت همکاری"]) {
      add(prefix);
    }
  }
  return cleanQueries(service ? list : list.filter(q => q === core || isRelatedListing(core, q)), Math.max(1, count));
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
- Mix lengths: include a concise direct phrase (e.g. خرید مبلمان اداری), a medium supplier phrase and a longer specific phrase. Preserve mandatory qualifiers. Never invent locations, quantities or specifications.
- Rank by precision. Start with the concrete need plus the required model and location if supplied. Keep mandatory compatibility constraints throughout. Never invent cities, brands, certifications or models.
- For services, target qualified providers and contractors for the exact task. Avoid shopping, price lists, tutorials and comparison queries.
- Honour title, description, products, brief, and explicit user constraints.
- If "category.role" is catalog_hint_only, do not force that catalog path over the product named in essentials.
- searchProfile and strategyHint describe the need type; follow them.

When "existingQueries" is a non-empty array, output ONLY new complementary phrases not overlapping those (no paraphrase).`;

/** Keep strong model phrases, filling missing lengths relative to the required subject. */
export function balanceSearchPhrases(title: string, generated: string[], rules: string[], count: number) {
  const size = (s: string) => normalizeFa(s).trim().split(/\s+/).length;
  const base = size(title);
  const pool = cleanQueries([...generated, ...rules], generated.length + rules.length);
  if (count < 3) return pool.slice(0, count);
  const anchors = [
    pool.find(q => size(q) <= base + 1 && /^(خرید|سفارش) /.test(q)) ?? pool.find(q => size(q) <= base + 1),
    pool.find(q => size(q) >= base + 2 && size(q) <= base + 3),
    pool.find(q => size(q) >= base + 4),
  ].filter((q): q is string => !!q);
  const selected = new Set(cleanQueries([...anchors, ...pool], count));
  return pool.filter(q => selected.has(q));
}

function matchesQueryIntent(r: RequestForQuery, q: string) {
  if (inferNeedSearchProfile(r, r.purpose) === "service") return true;
  if (/[۰-۹0-9]/.test(r.title) && /^(تولید|کارخانه)/.test(q) && !/تولید|کارخانه/.test(r.title)) return false;
  return isRelatedListing(r.title, q);
}

function queryGenSystem(enhanced: boolean, targetCount: number, complement: boolean): string {
  const extra = enhanced
    ? " In at least two phrases, keep exact brand, model, city/region, and hard constraints from essentials; one phrase may target official import/agent channel when plausible."
    : "";
  const comp = complement ? " User already saved phrases are listed in existingQueries — append-only." : "";
  return QUERY_GEN_BASE.replace("TARGET_COUNT", String(targetCount)) + " Preserve the requested product and model in every phrase. Vary seller channels. Avoid accessories, repair, reviews and directories unless explicitly requested." + extra + comp;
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
      lastModel = usage.model || model;
      if (usage.recordId) usageIds.push(usage.recordId);
      const out = reply as { queries?: unknown };
      const fresh = cleanGeneratedQueries(Array.isArray(out.queries) ? out.queries.filter((q): q is string => typeof q === "string") : []).filter(q => matchesQueryIntent(r, q));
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
      const fresh = cleanGeneratedQueries(rawList).filter(q =>
        matchesQueryIntent(r, q) && !/چیست|کاربردهای|آموزش استفاده|راهنمای استفاده/u.test(q)
        && (!/گیفت?[ ‌]*کارت/u.test(r.title) || !/پیمانکار|خدمات|شرکت تخصصی/u.test(q)));
      let queries = complement && existing.length
        ? mergeComplementQueries(existing, fresh)
        : fresh;
      if (mode === "replace" && out.specific !== false) {
        queries = balanceSearchPhrases(r.title, queries, relevantFallbackQueries(r, Math.max(7, target)), target);
      }
      queries = queries.slice(0, complement ? existing.length + target : target);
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
    const reason = await ruleVagueReason(deps, r);
    if (reason && !force) return { queries: resolveQueries(r), specific: false, reason, source: "rule" };
    const count = await readDefaultQueryCount(deps.db);
    const rules = instantQueryPrefill(r, count);
    try {
      const { composeInitialPhraseList, unusedPoolEntries } = await import("./phrase-pool.js");
      const { entries, model } = await unusedPoolEntries(deps, requestId, [], { model: opts.model });
      const composed = composeInitialPhraseList(entries.filter(e => matchesQueryIntent(r, e.text)), rules, count);
      const queries = composed.queries.length ? balanceSearchPhrases(r.title, composed.queries, rules, count) : rules;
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