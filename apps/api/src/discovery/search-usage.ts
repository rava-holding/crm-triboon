import { desc, gte, sql } from "drizzle-orm";
import { can, faNum, serperFuelBlocked, SERPER_LOW_BALANCE_THRESHOLD, type Role } from "@triboon/shared";
import type { AppDeps } from "../context";
import type { Db } from "../db/client";
import { searchUsage } from "../db/schema";
import { readSecret, readSetting } from "../routes/settings";
import type { SearchErrorKind } from "./search-error";

/** اعتبار هر جست‌وجوی موفق: Serper، SerpAPI و Google CSE برای ≤۱۰ نتیجه یک اعتبار حساب می‌کنند. */
export const CREDITS_PER_SEARCH = 1;

/** سقف اعتبار (۰ = بدون سقف) و تاریخ شروع شمارش. */
export async function searchBudget(deps: AppDeps): Promise<{ cap: number; from: Date | null }> {
  const cap = Number(await readSetting(deps.db, "discovery.searchCreditCap"));
  const raw = String(await readSetting(deps.db, "discovery.searchCreditsFrom") ?? "").trim();
  const from = raw && !Number.isNaN(Date.parse(raw)) ? new Date(raw) : null;
  return { cap: Number.isFinite(cap) && cap > 0 ? Math.floor(cap) : 0, from };
}

export async function creditsUsed(db: Db, from: Date | null): Promise<number> {
  const [r] = await db.select({ n: sql<string>`coalesce(sum(${searchUsage.credits}), 0)::text` }).from(searchUsage).where(from ? gte(searchUsage.at, from) : undefined);
  return Number(r?.n ?? 0);
}

/** اگر سقف اعتبار پر است خطای روشن می‌دهد (پیش از هر جست‌وجوی پولی). */
export async function assertSearchBudget(deps: AppDeps): Promise<void> {
  const { cap, from } = await searchBudget(deps);
  if (!cap) return;
  const used = await creditsUsed(deps.db, from);
  if (used >= cap) throw new Error(`سقف اعتبار جست‌وجوی وب (${faNum(cap)}) پر شده؛ در تنظیمات سقف را بالا ببرید یا «شمارش از نو» بزنید`);
}

export async function recordSearch(db: Db, row: {
  provider: string;
  purpose: string;
  query: string;
  ok: boolean;
  requestId?: number | null;
  jobId?: number | null;
  errorKind?: SearchErrorKind | null;
  httpStatus?: number | null;
  cacheHit?: boolean;
  /** اعتبار مصرف‌شده؛ پیش‌فرض ok و بدون cache_hit = یک اعتبار */
  credits?: number;
}): Promise<void> {
  try {
    const cacheHit = row.cacheHit === true;
    const credits = row.credits ?? (cacheHit ? 0 : row.ok ? CREDITS_PER_SEARCH : 0);
    await db.insert(searchUsage).values({
      provider: row.provider,
      purpose: row.purpose,
      query: row.query.slice(0, 200),
      credits,
      ok: row.ok,
      errorKind: row.errorKind ?? null,
      httpStatus: row.httpStatus ?? null,
      cacheHit,
      requestId: row.requestId ?? null,
      jobId: row.jobId ?? null,
    });
  } catch { /* ثبت مصرف نباید جست‌وجو را بشکند */ }
}

export interface SearchUsageSummary {
  used: number; cap: number; from: string | null; pct: number | null;
  today: number; month: number;
  provider: string;
  /** موجودی حساب Serper از API خود سرویس؛ برای سایر ارائه‌دهندگان null */
  balance: number | null;
  byPurpose: { purpose: string; searches: number; credits: number }[];
  recent: { at: string; purpose: string; provider: string; query: string; ok: boolean; credits: number; cacheHit: boolean; errorKind: string | null; requestId: number | null }[];
}

/** گزارش مصرف: امروز و ماه تقویمی (به وقت تهران)، از تاریخ شروع شمارش، تفکیک کاربرد، و آخرین جست‌وجوها. */
export async function searchUsageSummary(deps: AppDeps): Promise<SearchUsageSummary> {
  const { db } = deps;
  const provider = String(await readSetting(deps.db, "discovery.webSearchProvider"));
  const balance = provider === "serper" ? await serperBalance(deps) : null;
  const { cap, from } = await searchBudget(deps);
  const used = await creditsUsed(db, from);
  const [t] = await db.execute<{ today: string; month: string }>(sql`
    select coalesce(sum(s.credits) filter (where (s.at at time zone 'Asia/Tehran')::date = (now() at time zone 'Asia/Tehran')::date), 0)::text as today,
           coalesce(sum(s.credits) filter (where date_trunc('month', s.at at time zone 'Asia/Tehran') = date_trunc('month', now() at time zone 'Asia/Tehran')), 0)::text as month
    from search_usage s`);
  const by = await db.execute<{ purpose: string; searches: number; credits: string }>(sql`
    select purpose, count(*)::int searches, coalesce(sum(credits), 0)::text credits from search_usage
    ${from ? sql`where "at" >= ${from.toISOString()}::timestamptz` : sql``} group by purpose order by 3 desc`);
  const recent = await db.select().from(searchUsage).orderBy(desc(searchUsage.at)).limit(15);
  return {
    used, cap, from: from ? from.toISOString() : null, pct: cap ? Math.min(100, Math.round((used / cap) * 100)) : null,
    today: Number(t?.today ?? 0), month: Number(t?.month ?? 0), provider, balance,
    byPurpose: by.map((r) => ({ purpose: r.purpose, searches: r.searches, credits: Number(r.credits) })),
    recent: recent.map((r) => ({
      at: r.at.toISOString(), purpose: r.purpose, provider: r.provider, query: r.query, ok: r.ok, credits: r.credits,
      cacheHit: r.cacheHit, errorKind: r.errorKind ?? null, requestId: r.requestId,
    })),
  };
}

/* ---------- اعتبار باقی‌ماندهٔ خود Serper (best-effort؛ endpoint حساب) ---------- */
let balanceCache: { at: number; value: number | null } | null = null;
export const resetSerperBalanceCache = () => { balanceCache = null; };

/** `GET /account` با همان کلید و رله؛ اگر پاسخی با موجودی نیامد null (چیزی حدس زده نمی‌شود). */
export async function serperBalance(deps: AppDeps): Promise<number | null> {
  if (balanceCache && Date.now() - balanceCache.at < 5 * 60_000) return balanceCache.value;
  let value: number | null = null;
  try {
    if (String(await readSetting(deps.db, "discovery.webSearchProvider")) === "serper") {
      const key = await readSecret(deps, "discovery.webSearchKey");
      if (key) {
        const relay = String(await readSetting(deps.db, "discovery.searchRelayUrl") ?? "").trim().replace(/\/+$/, "");
        const res = await fetch(relay ? `${relay}/serper/account` : "https://google.serper.dev/account", { headers: { "X-API-KEY": key }, signal: AbortSignal.timeout(8_000) });
        if (res.ok) {
          const d = (await res.json().catch(() => null)) as { balance?: unknown; credits?: unknown } | null;
          const n = Number(d?.balance ?? d?.credits);
          if (d && (d.balance != null || d.credits != null) && Number.isFinite(n)) value = n;
        }
      }
    }
  } catch { /* بدون موجودی ادامه می‌دهیم */ }
  balanceCache = { at: Date.now(), value };
  return value;
}

export type SearchCreditsEstimateDto = {
  estimate: number;
  remaining: number | null;
  provider: string;
  discovery: number;
  offpage: number;
  visibility: number;
  brand: number;
  retry: number;
  providerBalance: number | null;
  lowBalanceThreshold: number;
  serperBlockedForUser: boolean;
};

/** تخمین اعتبار Serper همین اجرا: عبارت‌های گوگل به‌علاوهٔ آف‌پیج، دیده شدن و یک retry. */
export async function searchCreditsEstimate(
  deps: AppDeps,
  plan: { serper: number; discovery: number; offpage: number; visibility: number; brand: number; retry: number },
  opts?: { googleSource?: boolean; userRole?: string },
): Promise<SearchCreditsEstimateDto | null> {
  const provider = String(await readSetting(deps.db, "discovery.webSearchProvider"));
  if (provider === "none" || plan.serper <= 0) return null;
  const { cap, from } = await searchBudget(deps);
  const providerBalance = provider === "serper" ? await serperBalance(deps) : null;
  const role = opts?.userRole;
  const isAdmin = role != null && can(role as Role, "settings.manage");
  const serperBlockedForUser = serperFuelBlocked({
    googleEnabled: opts?.googleSource ?? true,
    provider,
    estimate: plan.serper,
    providerBalance,
    isAdmin,
  });
  return {
    estimate: plan.serper,
    discovery: plan.discovery,
    offpage: plan.offpage,
    visibility: plan.visibility,
    brand: plan.brand,
    retry: plan.retry,
    remaining: cap ? Math.max(0, cap - (await creditsUsed(deps.db, from))) : null,
    provider,
    providerBalance,
    lowBalanceThreshold: SERPER_LOW_BALANCE_THRESHOLD,
    serperBlockedForUser,
  };
}

export const SERPER_FUEL_BLOCK_MESSAGE =
  "موجودی Serper برای این کشف کافی نیست (یا زیر سقف امنیت است). حساب را در serper.dev شارژ کنید یا مدیر سیستم از طرف شما ادامه دهد.";
