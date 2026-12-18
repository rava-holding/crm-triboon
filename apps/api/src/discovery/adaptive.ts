import {
  classifyQueryDimension,
  squashKey,
  type QueryDimension,
} from "@triboon/shared";
import type { FoundShop } from "./sources";
import { isForeignDomain, isMarketplace } from "./sources";
import { formatGoogleSearchPhrase, reachSearchPhrases } from "./query-phrases";
import type { NeedSearchProfile } from "./need-strategy";
import { MAX_QUERIES } from "./queries";

/** علت توقف تکمیلی برای گزارش به کاربر (نه ادعای اکتشاف کامل بازار). */
export type AdaptiveStopCode =
  | "target_met"
  | "budget"
  | "deadline"
  | "time_reserve"
  | "round_cap"
  | "yield_collapsed"
  | "no_paths"
  | "user_cancel"
  | "search_credit"
  | "provider_error"
  | "save_error";

export interface AdaptiveProgressMeta {
  ephemeralQueries: string[];
  complementCount: number;
  supplementRound: number;
  supplementMax: number;
  stopCode?: AdaptiveStopCode;
  stopMessage?: string;
}

export interface PhraseYield {
  phrase: string;
  /** عبارت فقط همین job (مکمل AI) */
  ephemeral: boolean;
  dimension: QueryDimension;
  /** در جست‌وجوی اصلی امتحان شده */
  triedMain: boolean;
  /** تعداد دورهای تکمیلی که این عین عبارت زده شده */
  triedSupplement: number;
  /** دامنهٔ تازهٔ قابل‌پردازش منسوب‌شده (بدون شمارش مضاعف بین عبارات) */
  freshStorable: number;
  /** دامنه‌هایی که از این عبارت ذخیره شدند */
  savedStorable: number;
  /** بازنویسی هدفمند امتحان‌شده (متن متفاوت) */
  rewriteTried: boolean;
}

/** سقف عبارات مکمل موقت بر اساس سهمیه (طبق جدول طراحی). */
export function complementCapForQuota(maxResults: number, userQueryCount: number): number {
  const table =
    maxResults <= 10 ? 2 : maxResults <= 15 ? 3 : maxResults <= 30 ? 5 : 8;
  return Math.max(0, Math.min(MAX_QUERIES - userQueryCount, table));
}

/** تخمین دورهای تکمیلی برای محاسبهٔ هزینه. */
export function supplementRoundCap(maxResults: number): number {
  if (maxResults <= 10) return 4;
  if (maxResults <= 15) return 5;
  if (maxResults <= 30) return 7;
  return 8;
}

/** دورهای مؤثر پیشنهادی با توجه به کسری (قبل از بودجه/زمان). */
export function suggestedSupplementRounds(maxResults: number, gap: number): number {
  if (gap <= 0) return 0;
  const cap = supplementRoundCap(maxResults);
  // کسری ۱–۲: حداقل چند تلاش برای drain، pagination و عبارت تکمیلی (نه فقط یک دور)
  const byGap = gap <= 2 ? 3 : Math.max(2, Math.ceil(gap / 2));
  return Math.min(cap, byGap);
}

/** کسری «قابل‌توجه» برای تولید مکمل دیرهنگام (کشف اول). */
export function significantShortage(saved: number, requested: number): boolean {
  if (requested <= 0) return false;
  const gap = requested - saved;
  return gap >= 3 || saved < requested * 0.55;
}

export function preScoreCap(maxResults: number): number {
  const hard = maxResults > 30 ? 60 : 40;
  return Math.min(hard, Math.max(10, Math.ceil(maxResults * 1.5)));
}

/**
 * سقف تحلیل عمیق با توجه به کسری و نرخ پذیرش اخیر؛ بدون عبور از سقف ثابت preScoreCap.
 * @param acceptanceRate نسبت qualified به fresh در همین اجرا (۰–۱)؛ اگر نامعلوم باشد محافظه‌کارانه فرض می‌شود.
 */
export function effectivePreScoreCap(
  maxResults: number,
  gap: number,
  freshPool: number,
  acceptanceRate: number | null,
): number {
  const hard = preScoreCap(maxResults);
  if (freshPool <= 0) return 0;
  if (gap <= 0) return Math.min(hard, freshPool);
  const rate = acceptanceRate != null && acceptanceRate > 0.05 ? acceptanceRate : 0.28;
  const needed = Math.ceil(gap / rate) + Math.min(8, gap);
  return Math.min(hard, freshPool, Math.max(Math.min(hard, needed), 10));
}

/** حداکثر صفحهٔ اضافه (۲ به بعد) برای هر عبارت در یک اجرا — بدون افزایش سقف اعتبار کل. */
export const MAX_GOOGLE_EXTRA_PAGES_PER_PHRASE = 2;

export function paginationPageKey(phrase: string, page: number): string {
  return `${squashKey(phrase)}@p${page}`;
}

/** عبارت با بازدهٔ مناسب برای صفحهٔ بعدی گوگل؛ null اگر مسیر یا بودجهٔ صفحه نمانده. */
export function pickNextGooglePagination(
  yields: Map<string, PhraseYield>,
  triedPages: Set<string>,
  gap: number,
  dryPages = new Map<string, number>(),
  maxPage = 1 + MAX_GOOGLE_EXTRA_PAGES_PER_PHRASE,
): { phrase: string; page: number; reason: string } | null {
  if (gap <= 0) return null;
  const quality = (y: PhraseYield) => (3 * y.savedStorable + y.freshStorable) /
    (1 + (dryPages.get(y.phrase) ?? 0) * 2);
  const candidates = [...yields.values()].filter(y => y.triedMain && (dryPages.get(y.phrase) ?? 0) < 3);
  const productive = candidates.filter(y => quality(y) > 0);
  const list = (productive.length ? productive : candidates).sort((a,b) => quality(b) - quality(a));
  for (let page = 2; page <= maxPage; page++) {
    for (const y of list) {
      if (triedPages.has(paginationPageKey(y.phrase, page))) continue;
      return { phrase: y.phrase, page, reason: productive.length ? "اولویت بر اساس فروشندگان ذخیره‌شده و بازده صفحات قبلی" : "بررسی دامنه‌های تازه در صفحهٔ بعد" };
    }
  }
  return null;
}

const TIME_RESERVE_MS = 95_000;

export function hasTimeForSupplementRound(jobStartedAt: number, deadlineMs: number): boolean {
  const elapsed = Date.now() - jobStartedAt;
  return deadlineMs - elapsed > TIME_RESERVE_MS;
}

/** منسوب کردن هر دامنه به اولین عبارتی که آن را آورده (جلوگیری از شمارش مضاعف). */
export function attributeFreshDomains(
  shops: FoundShop[],
  knownDomains: Set<string>,
  alreadyAttributed: Set<string>,
): Map<string, Set<string>> {
  const byPhrase = new Map<string, Set<string>>();
  const add = (phrase: string, domain: string) => {
    const k = squashKey(phrase);
    let set = [...byPhrase.entries()].find(([p]) => squashKey(p) === k)?.[1];
    if (!set) {
      set = new Set();
      byPhrase.set(phrase, set);
    }
    set.add(domain);
  };
  for (const s of shops) {
    const domain = s.domain;
    if (!domain || isMarketplace(domain) || isForeignDomain(domain) || knownDomains.has(domain)) continue;
    if (alreadyAttributed.has(domain)) continue;
    const qs = s.queries?.length ? s.queries : [""];
    const phrase = qs[0] ?? "";
    if (!phrase) continue;
    alreadyAttributed.add(domain);
    add(phrase, domain);
  }
  return byPhrase;
}

export function initPhraseYields(runQueries: string[], ephemeral: Set<string>): Map<string, PhraseYield> {
  const m = new Map<string, PhraseYield>();
  for (const phrase of runQueries) {
    m.set(phrase, {
      phrase,
      ephemeral: ephemeral.has(phrase),
      dimension: classifyQueryDimension(phrase),
      triedMain: false,
      triedSupplement: 0,
      freshStorable: 0,
      savedStorable: 0,
      rewriteTried: false,
    });
  }
  return m;
}

function findYield(yields: Map<string, PhraseYield>, phrase: string): PhraseYield | undefined {
  return yields.get(phrase) ?? [...yields.values()].find((x) => squashKey(x.phrase) === squashKey(phrase));
}

/** پس از امتیازدهی: فقط کاندید واجد شرایط؛ هر دامنه یک‌بار. */
export function applyRankedFreshYields(
  ranked: { raw: { domain: string; foundBy?: { query: string }[] }; excluded?: boolean; score: number }[],
  yields: Map<string, PhraseYield>,
  minScore: number,
): void {
  const seen = new Set<string>();
  for (const t of ranked) {
    if (t.excluded || t.score < minScore) continue;
    const domain = t.raw.domain;
    if (seen.has(domain)) continue;
    seen.add(domain);
    const phrase = t.raw.foundBy?.[0]?.query;
    if (!phrase) continue;
    const y = findYield(yields, phrase);
    if (y) y.freshStorable += 1;
  }
}

/** پس از insert: چند کاندید از هر عبارت ذخیره شد */
export function applySavedYields(
  saved: { raw: { domain: string; foundBy?: { query: string }[] } }[],
  yields: Map<string, PhraseYield>,
): void {
  const seen = new Set<string>();
  for (const t of saved) {
    if (seen.has(t.raw.domain)) continue;
    seen.add(t.raw.domain);
    const phrase = t.raw.foundBy?.[0]?.query;
    if (!phrase) continue;
    const y = findYield(yields, phrase);
    if (y) y.savedStorable += 1;
  }
}

export interface AdaptiveCheckpoint {
  complementGenerated: boolean;
  ephemeralQueries: string[];
  supplementRound: number;
  staleYieldRounds: number;
  triedSupplement: string[];
  triedPagination?: string[];
  deepScoredDomains?: string[];
}

export function serializeAdaptiveCheckpoint(args: {
  complementGenerated: boolean;
  ephemeralQueries: string[];
  supplementRound: number;
  staleYieldRounds: number;
  triedSupplementKeys: Set<string>;
  triedPaginationKeys?: Set<string>;
  deepScoredDomains?: Set<string>;
}): AdaptiveCheckpoint {
  return {
    complementGenerated: args.complementGenerated,
    ephemeralQueries: [...args.ephemeralQueries],
    supplementRound: args.supplementRound,
    staleYieldRounds: args.staleYieldRounds,
    triedSupplement: [...args.triedSupplementKeys],
    triedPagination: args.triedPaginationKeys ? [...args.triedPaginationKeys] : undefined,
    deepScoredDomains: args.deepScoredDomains ? [...args.deepScoredDomains] : undefined,
  };
}

export function markMainSearchTried(yields: Map<string, PhraseYield>, aiPhrases: string[]): void {
  for (const p of aiPhrases) {
    const y = yields.get(p) ?? [...yields.values()].find((x) => squashKey(x.phrase) === squashKey(p));
    if (y) y.triedMain = true;
  }
}

/** بازنویسی کم‌هزینه بدون فراخوانی AI. */
export function rewriteLowYieldPhrase(phrase: string, profile: NeedSearchProfile): string | null {
  const alts = reachSearchPhrases(phrase, profile);
  for (const a of alts) {
    if (/^(فروشگاه|خرید|فروش|خدمات|عمده|پخش|شرکت) +\1(?: |$)/u.test(a)) continue;
    if (squashKey(a) !== squashKey(phrase)) return a;
  }
  const g = formatGoogleSearchPhrase(phrase, profile);
  if (squashKey(g) !== squashKey(phrase)) return g;
  return null;
}

export interface PickPhraseResult { phrase: string; reason: string; isRewrite?: boolean }

/**
 * انتخاب عبارت بعدی برای تکمیلی — ترتیب تأییدشده:
 * 1) جدید/امتحان‌نشده  2) مکمل با بعد متفاوت  3) پربازده قبلی
 * 4) بازنویسی کم‌بازده  5) تکرار عین با دلیل
 */
export function pickNextSupplementPhrase(
  yields: Map<string, PhraseYield>,
  triedKeys: Set<string>,
  needProfile: NeedSearchProfile,
  gap: number,
  allowRepeat = true,
): PickPhraseResult | null {
  const tried = new Set([...triedKeys].map(p => squashKey(p)));
  const list = [...yields.values()].filter(y => !tried.has(squashKey(y.phrase)));
  const untried = list.filter((y) => !y.triedMain && y.triedSupplement === 0);
  if (untried.length) {
    const eph = untried.filter((y) => y.ephemeral);
    if (eph.length) {
      const dimsTried = new Set(list.filter((y) => y.triedMain || y.savedStorable > 0).map((y) => y.dimension));
      const diverse = eph.find((y) => !dimsTried.has(y.dimension)) ?? eph[0];
      return { phrase: diverse.phrase, reason: "عبارت مکمل امتحان‌نشده با مسیر تأمین متفاوت" };
    }
    const u = untried.sort((a, b) => (a.ephemeral === b.ephemeral ? 0 : a.ephemeral ? -1 : 1))[0];
    return { phrase: u.phrase, reason: "عبارت امتحان‌نشده در این اجرا" };
  }

  const triedDims = new Set(list.filter((y) => y.triedMain).map((y) => y.dimension));
  const complementLeft = list.filter(
    (y) => y.ephemeral && !y.triedMain && y.triedSupplement === 0 && !triedDims.has(y.dimension),
  );
  if (complementLeft.length) {
    return { phrase: complementLeft[0].phrase, reason: "عبارت مکمل با کانال تأمین جدید" };
  }

  const high = list
    .filter((y) => y.freshStorable > 0 || y.savedStorable > 0)
    .filter((y) => y.triedSupplement < 1)
    .sort((a, b) => b.savedStorable + b.freshStorable - (a.savedStorable + a.freshStorable));
  if (allowRepeat && high.length) {
    return { phrase: high[0].phrase, reason: "عبارت پربازده قبلی با حذف دامنه‌های شناخته‌شده" };
  }

  const low = list
    .filter((y) => y.triedMain && y.freshStorable === 0 && y.savedStorable === 0 && !y.rewriteTried)
    .sort((a, b) => a.triedSupplement - b.triedSupplement);
  for (const y of low) {
    const alt = rewriteLowYieldPhrase(y.phrase, needProfile);
    if (alt && !tried.has(squashKey(alt)) && !list.some(x => squashKey(x.phrase) === squashKey(alt))) {
      y.rewriteTried = true;
      yields.set(alt, {
        phrase: alt,
        ephemeral: false,
        dimension: classifyQueryDimension(alt),
        triedMain: false,
        triedSupplement: 0,
        freshStorable: 0,
        savedStorable: 0,
        rewriteTried: true,
      });
      return { phrase: alt, reason: "بازنویسی هدفمند عبارت کم‌بازده", isRewrite: true };
    }
  }

  if (allowRepeat && gap >= 3) {
    const repeat = list
      .filter((y) => y.triedMain && y.triedSupplement === 0 && (y.freshStorable > 0 || y.savedStorable > 0))
      .sort((a, b) => b.freshStorable - a.freshStorable)[0];
    if (repeat) {
      return { phrase: repeat.phrase, reason: "تکرار عبارت پربازده چون هنوز به سهمیه نرسیده‌ایم و مسیر دیگری مانده نبود" };
    }
  }
  return null;
}

export function hasUntriedPaths(yields: Map<string, PhraseYield>, profile: NeedSearchProfile): boolean {
  return pickNextSupplementPhrase(yields, new Set(), profile, 999) != null;
}

export function stopMessageFa(code: AdaptiveStopCode, extra?: { saved: number; requested: number }): string {
  switch (code) {
    case "target_met":
      return "به تعداد درخواستی رسیدیم";
    case "budget":
      return "به سقف بودجهٔ تأییدشده رسیدیم؛ احتمالاً هنوز تأمین‌کنندهٔ دیگری در وب باشد";
    case "deadline":
    case "time_reserve":
      return "به‌خاطر محدودیت زمانی عملیات، تکمیلی متوقف شد؛ همهٔ تأمین‌کنندگان بازار پیدا نشده‌اند";
    case "round_cap":
      return extra
        ? `به سقف تلاش تکمیلی رسیدیم؛ ${extra.saved} از ${extra.requested} ذخیره شد`
        : "به سقف تلاش تکمیلی رسیدیم";
    case "yield_collapsed":
      return "چند دور پیاپی نتیجهٔ تازهٔ قابل‌ذخیره نداد؛ جست‌وجوی مفید دیگری در دسترس نبود";
    case "no_paths":
      return "مسیر جست‌وجوی جدید یا عبارت امتحان‌نشده‌ای باقی نماند";
    case "user_cancel":
      return "کشف لغو شد";
    case "search_credit":
      return "سقف اعتبار جست‌وجوی وب پر شد؛ احتمالاً هنوز تأمین‌کنندهٔ دیگری در وب باشد";
    case "provider_error":
      return "خطای سرویس جست‌وجو مانع ادامه شد؛ همهٔ تأمین‌کنندگان بازار پیدا نشده‌اند";
    case "save_error":
      return "ذخیرهٔ بخشی از کاندیدها ناموفق بود؛ تعداد درخواستی تکمیل نشد";
    default:
      return "عملیات با کسری نسبت به هدف تمام شد";
  }
}

/** چند دور پیاپی بی‌بازده قبل از توقف (نه یک دور تنها). */
export const STALE_YIELD_ROUNDS_BEFORE_STOP = 2;

/** برآورد دور تکمیلی و احتمال یک query_gen برای estimate */
/** پیش از فراخوانی AI: آیا سقف نرم job با یک فراخوانی میانگین دیگر رد می‌شود؟ */
export function marginalAiBreachesBudget(spent: number, budgetUsd: number, marginalUsd: number): boolean {
  return budgetUsd > 0 && spent + marginalUsd > budgetUsd;
}

export function estimateAdaptiveCalls(
  maxResults: number,
  knownCount: number,
  queryCount: number,
): { complementCalls: number; supplementAiCalls: number; supplementNote: string } {
  const cap = complementCapForQuota(maxResults, queryCount);
  const complementCalls = cap > 0 && (knownCount > 0 || maxResults >= 15) ? 1 : 0;
  const rounds = suggestedSupplementRounds(maxResults, Math.ceil(maxResults * 0.45));
  return {
    complementCalls,
    supplementAiCalls: rounds,
    supplementNote: knownCount > 0 ? "کشف مجدد" : "کشف اول",
  };
}