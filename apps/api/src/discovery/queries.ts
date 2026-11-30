import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { squashKey } from "@triboon/shared";
import type { AppDeps } from "../context";
import { aiConfig, chatJsonDetailed, queryModelOverride } from "../ai/llm";
import { barterRequests, products } from "../db/schema";
import { loadNeed, type BriefAnswer } from "../scoring/need";
import { readSetting } from "../routes/settings";
import { inferNeedSearchProfile } from "./need-strategy";

/** سقف عبارت‌های جست‌وجوی یک نیاز؛ هر عبارت یک اعتبار جست‌وجوی وب مصرف می‌کند (سقف کلی اعتبار در تنظیمات است). */
export const MAX_QUERIES = 12;
/** چند عبارت اول در ترب و ایمالز زده می‌شود؛ هر عبارت چند درخواست می‌سازد و کشف نباید از سقف زمانی رد شود */
export const MARKETPLACE_QUERIES = 2;

/** این‌ها کالا نیستند و جست‌وجو برایشان نتیجهٔ معناداری ندارد */
const NOT_SEARCHABLE = new Set(["نامشخص", "وجه نقد", "نقد", "سایر", "متفرقه"].map(squashKey));

export interface RequestForQuery {
  title: string; product: string | null; category: string | null; description: string | null; searchQueries: string[];
  purpose?: string | null;
  /** همهٔ محصولات نیاز با کلیدواژه‌هایشان و کلیدواژهٔ دسته؛ ورودی عبارت‌های کشف */
  products?: { name: string; keywords: string[] }[]; categoryKeywords?: string[];
  /** پاسخ سوال‌های روشن‌ساز؛ با وجود آن نیاز «مبهم» حساب نمی‌شود */
  brief?: BriefAnswer[];
  /** شناسهٔ دسته در بازارها (از خود دسته یا والدش) */
  torobRef?: string | null; emallsRef?: string | null;
}
export interface QueryPlan { queries: string[]; specific: boolean; reason: string | null; source: "saved" | "ai" | "rule"; /** مدلی که عبارت‌ها را ساخت (فقط source=ai) */ model?: string; /** ردیف‌های ai_usage همین فراخوانی برای اتصال به job */ usageRecordIds?: number[] }

export const cleanQueries = (list: readonly string[]) =>
  [...new Map(list.map((q) => q.replace(/\s+/g, " ").trim()).filter((q) => q.length >= 2).map((q) => [squashKey(q), q.slice(0, 120)])).values()].slice(0, MAX_QUERIES);

/** عبارت جست‌وجو: اول عبارت‌های ثبت‌شده؛ وگرنه عنوان نیاز و بعد نام و کلیدواژهٔ محصولات نیاز (تا سقف MAX_QUERIES). */
export const resolveQueries = (r: Pick<RequestForQuery, "title" | "product" | "searchQueries" | "products">): string[] =>
  r.searchQueries.length ? cleanQueries(r.searchQueries)
    : cleanQueries([r.title || r.product || "", ...(r.products ?? []).flatMap((p) => [p.name, ...p.keywords.slice(0, 2)])]);

export async function loadRequestForQuery(deps: AppDeps, requestId: number): Promise<RequestForQuery | null> {
  const [r] = await deps.db.select({ searchQueries: barterRequests.searchQueries, purpose: barterRequests.purpose }).from(barterRequests).where(eq(barterRequests.id, requestId));
  if (!r) return null;
  const need = await loadNeed(deps.db, requestId);
  return {
    title: need.title, description: need.description, searchQueries: r.searchQueries, purpose: r.purpose ?? null,
    product: need.products[0]?.name ?? null, category: need.category?.name ?? null,
    products: need.products.map((p) => ({ name: p.name, keywords: p.keywords })), categoryKeywords: need.category?.keywords ?? [],
    torobRef: need.category?.torobRef ?? null, emallsRef: need.category?.emallsRef ?? null,
    brief: need.brief,
  };
}

/** قاعدهٔ بدون AI: کالا نیست، یا عنوان همان محصول کلی است که چند نیاز باز دارد. */
async function ruleVagueReason(deps: AppDeps, r: RequestForQuery): Promise<string | null> {
  const title = squashKey(r.title);
  // کاربر خودش سوال‌های روشن‌ساز را جواب داده؛ دیگر مبهم نیست (مگر نیاز اصلاً کالا نباشد)
  const answered = !!r.brief?.length;
  if (NOT_SEARCHABLE.has(title) || (r.product && NOT_SEARCHABLE.has(squashKey(r.product)))) return "این نیاز کالای مشخصی ندارد";
  if (answered || !r.product || squashKey(r.product) !== title) return null;
  const [row] = await deps.db.select({ n: sql<number>`count(*)::int` }).from(barterRequests)
    .innerJoin(products, eq(products.id, barterRequests.productId))
    .where(and(eq(products.name, r.product), inArray(barterRequests.status, ["open", "in_progress"]), isNull(barterRequests.archivedAt)));
  return (row?.n ?? 0) >= 2 && !r.description ? `عنوان نیاز همان محصول کلی «${r.product}» است و توضیحی هم ندارد` : null;
}

const QUERY_GEN_LEGACY =
  'You turn a barter team\'s purchase need into web and price-comparison search phrases for Iranian online stores. Reply with JSON only: {"queries":["..."],"specific":true|false,"reason":"short Persian sentence"}. Give 3 to 8 concrete, DIVERSE product phrases, mostly Persian, English or Latin model names only when common in the Iranian market. Make them different searches, never synonyms of each other: 1) the exact product or model from the title FIRST, 2) the exact model plus the required condition or variant from the brief as ONE phrase only (never one phrase per synonym such as stock, used, second-hand), 3) close alternative models or sibling products a buyer would also accept (other models of the same class or brand), 4) a broader phrase a real shopper would type for this kind of product. Never add words like "buy" or "خرید" or "فروشگاه". Base them on the title and description; the products, keywords and category are context for synonyms and variants, not search phrases by themselves. When a "brief" is given, it holds the answers the requester gave to clarifying questions: honour it (seller type, scale, specs, region) in the phrases. When the need is a broad but well-known category (for example stationery, office supplies, cleaning products), do NOT refuse: expand it into its 2 to 4 most typical sellable items (stationery becomes pens, notebooks, pencils, A4 paper) and set specific=true. Set specific=false only when no sellable item can be inferred at all (for example "unknown", "miscellaneous", cash), and then explain what is missing.';

const QUERY_GEN_ENHANCED =
  `${QUERY_GEN_LEGACY} Classify the need mentally as goods, service, wholesale, organisational, or manufacturer-led and phrase accordingly (for example service: installation/repair terms; wholesale: volume supply). Always keep brand, model number, city or region, and specs from the title and brief in at least one phrase. Never drop or rewrite user-stated constraints.`;

/** عبارت‌های خرید را از روی مشخصات نیاز می‌سازد و می‌گوید نیاز آن‌قدر مشخص هست که جست‌وجو معنا داشته باشد یا نه. ذخیره نمی‌کند. */
export async function suggestQueries(deps: AppDeps, requestId: number, r: RequestForQuery, opts: { model?: string; jobId?: number } = {}): Promise<QueryPlan> {
  const vague = await ruleVagueReason(deps, r);
  const cfg = await aiConfig(deps);
  if (cfg) {
    const model = opts.model ?? (await queryModelOverride(deps)) ?? cfg.model;
    const enhancedQ = (await readSetting(deps.db, "discovery.enhancedQueryGen")) === true;
    const profile = inferNeedSearchProfile(r, r.purpose);
    try {
      const { reply, usage } = await chatJsonDetailed(deps, "query_gen",
        enhancedQ ? QUERY_GEN_ENHANCED : QUERY_GEN_LEGACY,
        JSON.stringify({ title: r.title, description: r.description, brief: r.brief?.length ? r.brief : undefined, product: r.product, category: r.category, products: r.products?.map((p) => ({ name: p.name, keywords: p.keywords.slice(0, 8) })), categoryKeywords: r.categoryKeywords?.slice(0, 8), ...(enhancedQ ? { searchProfile: profile } : {}) }), { requestId, jobId: opts.jobId, timeoutMs: 30_000, model });
      const out = reply as { queries?: unknown; specific?: unknown; reason?: unknown };
      const queries = cleanQueries(Array.isArray(out.queries) ? out.queries.filter((q): q is string => typeof q === "string") : []);
      const specific = out.specific !== false && !NOT_SEARCHABLE.has(squashKey(r.title));
      const usageRecordIds = usage.recordId ? [usage.recordId] : undefined;
      if (queries.length || !specific) return { queries: queries.length ? queries : resolveQueries(r), specific, reason: typeof out.reason === "string" ? out.reason.slice(0, 300) : null, source: "ai", model, usageRecordIds };
    } catch { /* AI در دسترس نیست؛ قاعدهٔ ساده کافی است */ }
  }
  return { queries: resolveQueries(r), specific: !vague, reason: vague, source: "rule" };
}

/** برنامهٔ جست‌وجوی یک اجرا: عبارت ذخیره‌شده بدون پرسش از AI؛ در غیر این صورت می‌سازد و اگر مشخص بود برای اجراهای بعد ذخیره می‌کند. */
export async function prepareQueries(deps: AppDeps, requestId: number, r: RequestForQuery, force = false, opts: { model?: string; jobId?: number } = {}): Promise<QueryPlan> {
  if (r.searchQueries.length) return { queries: cleanQueries(r.searchQueries), specific: true, reason: null, source: "saved" };
  const plan = await suggestQueries(deps, requestId, r, opts);
  if (plan.source === "ai" && plan.specific) await deps.db.update(barterRequests).set({ searchQueries: plan.queries }).where(eq(barterRequests.id, requestId));
  return force ? { ...plan, specific: true } : plan;
}
