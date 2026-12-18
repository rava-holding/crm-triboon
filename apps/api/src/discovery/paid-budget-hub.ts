import { createHash, randomUUID } from "node:crypto";
import { and, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import {
  PAID_BUDGET_SETTING_KEYS,
  OPEN_PAGE_RANK_USD_FLOOR,
  OPENROUTER_WEB_PLUGIN_USD_FLOOR,
  REACH_SEARCH_CREDIT_EQUIVALENT,
  conservativeSearchReserveUsd,
  mergeAcceptedUsdIntoEstimate,
  parsePaidBudgetPolicy,
  paidSearchBlockedWithoutTariff,
  resolveJobBudgetCapUsd,
  searchTariffReady,
  type PaidBudgetPolicy,
} from "@triboon/shared";
import type { BudgetReservationScope } from "@triboon/shared";
import type { AppDeps } from "../context";
import { budgetReservations, discoveryJobs, searchUsage } from "../db/schema";
import { readSetting } from "../routes/settings";
import { assertSearchBudget, creditsUsed, searchBudget } from "./search-usage";
import { jobCostBreakdown, jobSpendUsd } from "./job-cost";
import { pendingAiReservationUsd, spentTodayAllProvidersUsd, spentTodayUsd } from "../ai/llm";

export { mergeAcceptedUsdIntoEstimate };

export class BudgetLedgerUnavailableError extends Error {
  constructor(message = "دفترچهٔ بودجه (migration 0061) در دسترس نیست؛ عملیات پولی متوقف شد") {
    super(message);
    this.name = "BudgetLedgerUnavailableError";
  }
}

let ledgerProbe: boolean | null = null;

export async function probeBudgetLedger(deps: AppDeps): Promise<boolean> {
  if (ledgerProbe != null) return ledgerProbe;
  try {
    await deps.db.select({ k: budgetReservations.idempotencyKey }).from(budgetReservations).limit(1);
    ledgerProbe = true;
  } catch {
    ledgerProbe = false;
  }
  return ledgerProbe;
}

export function clearBudgetLedgerProbe(): void {
  ledgerProbe = null;
}

/** وقتی تعرفه مشخص است یا عملیات پولی روشن است، ledger اجباری است */
export async function assertBudgetLedgerReady(deps: AppDeps, policy: PaidBudgetPolicy, credits: number): Promise<void> {
  if (credits <= 0 && !policy.paidOperationsEnabled) return;
  if (credits > 0 && searchTariffReady(policy)) {
    if (!(await probeBudgetLedger(deps))) throw new BudgetLedgerUnavailableError();
  }
  if (policy.paidOperationsEnabled && !(await probeBudgetLedger(deps))) {
    throw new BudgetLedgerUnavailableError();
  }
}

const STALE_RESERVE_MS = 2 * 3600_000;
const ACTIVE_LEASE_MS = 30 * 60_000;

export type BudgetReservationStatus = "in_progress" | "completed" | "released";

export type ReserveAcquireResult =
  | { kind: "owner"; leaseToken: string }
  | { kind: "duplicate"; state: "in_progress" | "completed"; resultJson?: unknown | null };

export function isBudgetReserveOwner(r: ReserveAcquireResult): r is { kind: "owner"; leaseToken: string } {
  return r.kind === "owner";
}

/** سازگاری با call siteهای قدیمی */
export function reserveAcquireReplay(r: ReserveAcquireResult): boolean {
  return r.kind === "duplicate";
}

export async function releaseStaleBudgetReservations(deps: AppDeps): Promise<number> {
  if (!(await probeBudgetLedger(deps))) return 0;
  const cutoff = new Date(Date.now() - STALE_RESERVE_MS);
  try {
    const rows = await deps.db.update(budgetReservations).set({
      status: "released",
      finalizedAt: new Date(),
    }).where(and(
      eq(budgetReservations.status, "in_progress"),
      isNull(budgetReservations.providerDispatchedAt),
      sql`coalesce(${budgetReservations.leaseExpiresAt}, ${budgetReservations.createdAt}) < ${cutoff}`,
    )).returning({ idempotencyKey: budgetReservations.idempotencyKey });
    return rows.length;
  } catch {
    return 0;
  }
}

export async function loadPaidBudgetPolicy(deps: AppDeps): Promise<PaidBudgetPolicy> {
  const [paidOperationsEnabled, usdRaw, dailySearchUsdCap, enrichmentMax, searchCreditCap] = await Promise.all([
    readSetting(deps.db, PAID_BUDGET_SETTING_KEYS.paidOperationsEnabled),
    readSetting(deps.db, PAID_BUDGET_SETTING_KEYS.usdPerSearchCredit),
    readSetting(deps.db, PAID_BUDGET_SETTING_KEYS.dailySearchUsdCap),
    readSetting(deps.db, PAID_BUDGET_SETTING_KEYS.enrichmentMaxUsdPerCandidate),
    readSetting(deps.db, "discovery.searchCreditCap"),
  ]);
  return parsePaidBudgetPolicy({
    paidOperationsEnabled: paidOperationsEnabled === true,
    usdPerSearchCredit: usdRaw,
    dailySearchUsdCap: Number(dailySearchUsdCap),
    enrichmentMaxUsdPerCandidate: Number(enrichmentMax),
    searchCreditCap: Number(searchCreditCap),
  });
}

async function jobUsdCap(deps: AppDeps, jobId: number): Promise<number> {
  const [job] = await deps.db.select({ estimate: discoveryJobs.estimate }).from(discoveryJobs).where(eq(discoveryJobs.id, jobId));
  return resolveJobBudgetCapUsd((job?.estimate as { usdMax?: number; acceptedUsd?: number } | null) ?? null);
}

/** حداقل فرض هزینهٔ یک فراخوانی AI با web plugin (همان منطق assertPaidAiCallAllowed). */
export function paidAiMarginalUsdFloor(webPluginResults?: number): number {
  const webN = webPluginResults ?? 0;
  return webN > 0 ? OPENROUTER_WEB_PLUGIN_USD_FLOOR * Math.min(webN, 10) : 0.000002;
}

/** هزینهٔ هر فراخوانی جست‌وجوی AI از همان آیتم برآوردی که کاربر دیده؛ وگرنه null. */
export function aiSearchPerCallFromEstimate(estimate: unknown): number | null {
  const items = (estimate as { items?: { step?: string; usd?: number; calls?: number }[] } | null)?.items;
  const ai = items?.find((i) => typeof i.step === "string" && i.step.startsWith("ai_search"));
  const usd = Number(ai?.usd);
  const calls = Number(ai?.calls);
  if (!(usd > 0) || !(calls > 0)) return null;
  return usd / calls;
}

/** آیا یک فراخوانی با هزینهٔ marginal همان سقف تأییدشدهٔ job را رد می‌کند؟ */
export async function jobWouldExceedBudgetCap(deps: AppDeps, jobId: number, marginalUsd: number): Promise<boolean> {
  const cap = await jobUsdCap(deps, jobId);
  if (cap <= 0 || marginalUsd <= 0) return false;
  const spent = await jobSpendUsd(deps.db, jobId);
  return spent + marginalUsd > cap + 1e-12;
}

export function isDiscoveryJobBudgetError(message: string): boolean {
  return /سقف بودجهٔ تأییدشده/.test(message);
}

function dayStartUtc(): Date {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  return start;
}

/** سقف دلاری جست‌وجو فقط اعتبار جست‌وجو است؛ AI و OPR جدا حساب می‌شوند. */
const SEARCH_LEDGER_SCOPES: BudgetReservationScope[] = ["daily_search", "job_search", "reach_search"];

async function searchLedgerUsdTx(
  tx: AppDeps["db"],
  statuses: Array<"in_progress" | "completed">,
): Promise<number> {
  const start = dayStartUtc();
  const [r] = await tx
    .select({ t: sql<string>`coalesce(sum(${budgetReservations.reservedUsd}), 0)::text` })
    .from(budgetReservations)
    .where(and(
      gte(budgetReservations.createdAt, start),
      inArray(budgetReservations.status, statuses),
      inArray(budgetReservations.scope, SEARCH_LEDGER_SCOPES),
    ));
  return Number(r?.t ?? 0);
}

/** رزرو باز به‌علاوهٔ بیشینهٔ مصرف ثبت‌شده و رزرو تمام‌شده؛ تا یک جست‌وجو دو بار به سقف نخورد. */
async function searchUsdTowardDailyCap(
  tx: AppDeps["db"],
  deps: AppDeps,
  policy: PaidBudgetPolicy,
): Promise<number> {
  const spent = await spentTodaySearchUsd({ ...deps, db: tx }, policy);
  const open = await searchLedgerUsdTx(tx, ["in_progress"]);
  const done = await searchLedgerUsdTx(tx, ["completed"]);
  return Math.max(spent, done) + open;
}

async function reservedTodaySearchUsdTx(tx: AppDeps["db"]): Promise<number> {
  const open = await searchLedgerUsdTx(tx, ["in_progress"]);
  const done = await searchLedgerUsdTx(tx, ["completed"]);
  return open + done;
}

async function jobSearchSpendUsdTx(tx: AppDeps["db"], jobId: number, policy: PaidBudgetPolicy): Promise<number> {
  if (!policy.usdPerSearchCredit) return 0;
  const [r] = await tx
    .select({ c: sql<string>`coalesce(sum(${searchUsage.credits}), 0)::text` })
    .from(searchUsage)
    .where(eq(searchUsage.jobId, jobId));
  return Number(r?.c ?? 0) * policy.usdPerSearchCredit;
}

async function jobBudgetUsedUsdTx(
  tx: AppDeps["db"],
  policy: PaidBudgetPolicy,
  jobId: number,
): Promise<number> {
  const aiSpend = await jobSpendUsd(tx, jobId);
  const searchSpend = await jobSearchSpendUsdTx(tx, jobId, policy);
  const rows = await tx.select({
    scope: budgetReservations.scope,
    status: budgetReservations.status,
    usd: budgetReservations.reservedUsd,
  }).from(budgetReservations).where(and(
    eq(budgetReservations.jobId, jobId),
    inArray(budgetReservations.status, ["in_progress", "completed"]),
  ));
  let openSearch = 0;
  let doneSearch = 0;
  let openOther = 0;
  let doneOther = 0;
  for (const row of rows) {
    const usd = Number(row.usd ?? 0);
    const search = (SEARCH_LEDGER_SCOPES as readonly string[]).includes(row.scope);
    if (search && row.status === "in_progress") openSearch += usd;
    else if (search) doneSearch += usd;
    else if (row.status === "in_progress") openOther += usd;
    else if (row.scope !== "job_ai") doneOther += usd;
  }
  return aiSpend + Math.max(searchSpend, doneSearch) + openSearch + openOther + doneOther;
}

async function assertJobCapInReserveTx(
  tx: AppDeps["db"],
  deps: AppDeps,
  policy: PaidBudgetPolicy,
  jobId: number,
  reserveUsd: number,
): Promise<void> {
  const cap = await jobUsdCap({ ...deps, db: tx as unknown as AppDeps["db"] }, jobId);
  if (cap <= 0 || reserveUsd <= 0) return;
  const used = await jobBudgetUsedUsdTx(tx, policy, jobId);
  if (used + reserveUsd > cap + 1e-9) {
    throw new Error("سقف بودجهٔ تأییدشدهٔ این کشف (شامل جست‌وجو) تمام شده است");
  }
}

async function spentTodaySearchUsd(deps: AppDeps, policy: PaidBudgetPolicy): Promise<number> {
  if (!policy.usdPerSearchCredit) return 0;
  const start = dayStartUtc();
  const [r] = await deps.db
    .select({ c: sql<string>`coalesce(sum(${searchUsage.credits}), 0)::text` })
    .from(searchUsage)
    .where(gte(searchUsage.at, start));
  return Number(r?.c ?? 0) * policy.usdPerSearchCredit;
}

export interface PaidSearchGateMeta {
  jobId?: number | null;
  requestId?: number | null;
  credits?: number;
  idempotencyKey?: string;
}

async function assertDailyAndJobSearchCap(
  deps: AppDeps,
  policy: PaidBudgetPolicy,
  marginalUsd: number | null,
  credits: number,
  jobId?: number | null,
): Promise<void> {
  await assertBudgetLedgerReady(deps, policy, credits);
  if (paidSearchBlockedWithoutTariff(policy, credits)) {
    throw new Error("تعرفهٔ جست‌وجوی وب نامشخص است؛ مصرف پولی مجاز نیست");
  }
  const reserveUsd = marginalUsd ?? (credits > 0 ? null : 0);
  if (credits > 0 && reserveUsd == null) {
    if (!policy.paidOperationsEnabled) return;
    throw new Error("هزینهٔ احتمالی جست‌وجو نامشخص است؛ رزرو محافظه‌کارانه ممکن نیست");
  }
  if (policy.dailySearchUsdCap > 0 && reserveUsd != null && reserveUsd > 0) {
    const used = await searchUsdTowardDailyCap(deps.db, deps, policy);
    if (used + reserveUsd > policy.dailySearchUsdCap + 1e-9) {
      throw new Error("سقف دلاری روزانهٔ جست‌وجوی وب تمام شده است");
    }
  }
  if (jobId && reserveUsd != null && reserveUsd > 0) {
    const cap = await jobUsdCap(deps, jobId);
    if (cap > 0) {
      const breakdown = await jobCostBreakdown(deps, jobId);
      const searchUsd = (breakdown.searchCredits + credits) * (policy.usdPerSearchCredit ?? 0);
      const aiSpend = breakdown.budgetAiUsd;
      if (aiSpend + searchUsd > cap + 1e-9) {
        throw new Error("سقف بودجهٔ تأییدشدهٔ این کشف (شامل جست‌وجو) تمام شده است");
      }
    }
  }
}

function leaseExpiresAt(): Date {
  return new Date(Date.now() + ACTIVE_LEASE_MS);
}

function leaseExpiryMs(value: Date | string | null | undefined): number | null {
  if (value == null) return null;
  const t = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(t) ? t : null;
}

async function assertCapBeforeReserveTx(
  tx: AppDeps["db"],
  txDeps: AppDeps,
  deps: AppDeps,
  policy: PaidBudgetPolicy,
  row: { scope: BudgetReservationScope; reservedUsd: number; jobId?: number | null; idempotencyKey?: string },
): Promise<void> {
  const searchScope = (SEARCH_LEDGER_SCOPES as readonly string[]).includes(row.scope);
  if (policy.dailySearchUsdCap > 0 && row.reservedUsd > 0 && searchScope) {
    const used = await searchUsdTowardDailyCap(tx, txDeps, policy);
    if (used + row.reservedUsd > policy.dailySearchUsdCap + 1e-9) {
      throw new Error("سقف دلاری روزانهٔ جست‌وجوی وب تمام شده است");
    }
  }
  if (row.jobId) {
    await assertJobCapInReserveTx(tx, deps, policy, row.jobId, row.reservedUsd);
  }
  if (row.scope === "job_ai" && row.reservedUsd > 0) {
    const cfgCap = Number(await readSetting(txDeps.db, "ai.dailyCostCapUsd"));
    if (cfgCap > 0) {
      const spentAi = await spentTodayAllProvidersUsd(tx);
      const reservedAi = await pendingAiReservationUsd(tx, row.idempotencyKey);
      if (spentAi + reservedAi + row.reservedUsd >= cfgCap) {
        throw new Error("سقف هزینهٔ روزانهٔ هوش مصنوعی پر شده است");
      }
    }
  }
}

async function readReservationForUpdate(tx: AppDeps["db"], idempotencyKey: string) {
  const [row] = await tx.select({
    status: budgetReservations.status,
    leaseGeneration: budgetReservations.leaseGeneration,
    leaseExpiresAt: budgetReservations.leaseExpiresAt,
    providerDispatchedAt: budgetReservations.providerDispatchedAt,
    resultJson: budgetReservations.resultJson,
  }).from(budgetReservations).where(eq(budgetReservations.idempotencyKey, idempotencyKey)).for("update");
  return row ?? null;
}

/** بلافاصله قبل از fetch خارجی؛ پس از آن بازیابی lease منقضی مجاز نیست. */
export async function markBudgetReservationProviderDispatched(
  deps: AppDeps,
  idempotencyKey: string,
  leaseToken: string,
): Promise<boolean> {
  if (!(await probeBudgetLedger(deps))) return false;
  const rows = await deps.db.update(budgetReservations).set({ providerDispatchedAt: new Date() }).where(and(
    eq(budgetReservations.idempotencyKey, idempotencyKey),
    eq(budgetReservations.leaseToken, leaseToken),
    eq(budgetReservations.status, "in_progress"),
    isNull(budgetReservations.providerDispatchedAt),
  )).returning({ idempotencyKey: budgetReservations.idempotencyKey });
  return rows.length > 0;
}

export function budgetReservationOutcomeUncertain(row: {
  status: string;
  providerDispatchedAt?: Date | string | null;
  resultJson?: unknown | null;
} | null | undefined): boolean {
  if (!row || row.status !== "in_progress") return false;
  return row.providerDispatchedAt != null && row.resultJson == null;
}

function duplicateFromRow(row: { status: string; resultJson?: unknown | null }): ReserveAcquireResult {
  if (row.status === "completed") {
    return { kind: "duplicate", state: "completed", resultJson: row.resultJson ?? null };
  }
  return { kind: "duplicate", state: "in_progress", resultJson: row.resultJson ?? null };
}

export async function reserveBudgetReservation(
  deps: AppDeps,
  row: {
    idempotencyKey: string;
    scope: BudgetReservationScope;
    reservedUsd: number;
    credits?: number;
    jobId?: number | null;
    candidateId?: number | null;
  },
): Promise<ReserveAcquireResult> {
  const policy = await loadPaidBudgetPolicy(deps);
  await assertBudgetLedgerReady(deps, policy, row.credits ?? (row.reservedUsd > 0 ? 1 : 0));

  const txDeps = { ...deps, db: undefined as unknown as AppDeps["db"] };
  return deps.db.transaction(async (tx) => {
    const budgetTx = tx as unknown as AppDeps["db"];
    txDeps.db = budgetTx;
    await budgetTx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('triboon_budget_daily'))`);
    if (row.jobId) {
      await budgetTx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('triboon_budget_job:' || ${row.jobId}::text))`);
    }
    await budgetTx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('triboon_budget_idem:' || ${row.idempotencyKey}))`);

    for (let attempt = 0; attempt < 5; attempt++) {
      const leaseToken = randomUUID();
      const expires = leaseExpiresAt();
      let existing = await readReservationForUpdate(budgetTx, row.idempotencyKey);

      if (!existing) {
        await assertCapBeforeReserveTx(budgetTx, txDeps, deps, policy, row);
        const [inserted] = await budgetTx.insert(budgetReservations).values({
          idempotencyKey: row.idempotencyKey,
          scope: row.scope,
          jobId: row.jobId ?? null,
          candidateId: row.candidateId ?? null,
          reservedUsd: String(row.reservedUsd),
          credits: row.credits ?? 0,
          status: "in_progress",
          leaseToken,
          leaseGeneration: 1,
          leaseExpiresAt: expires,
          resultJson: null,
        }).onConflictDoNothing().returning({ leaseToken: budgetReservations.leaseToken });
        if (inserted?.leaseToken) return { kind: "owner", leaseToken: inserted.leaseToken };
        continue;
      }

      if (existing.status === "completed") {
        return duplicateFromRow(existing);
      }

      if (existing.status === "in_progress") {
        const expMs = leaseExpiryMs(existing.leaseExpiresAt);
        const expired = expMs != null && expMs < Date.now();
        if (expired && existing.resultJson == null && existing.providerDispatchedAt == null) {
          await assertCapBeforeReserveTx(budgetTx, txDeps, deps, policy, row);
          const [stolen] = await budgetTx.update(budgetReservations).set({
            leaseToken,
            leaseGeneration: existing.leaseGeneration + 1,
            leaseExpiresAt: expires,
            providerDispatchedAt: null,
            scope: row.scope,
            jobId: row.jobId ?? null,
            candidateId: row.candidateId ?? null,
            reservedUsd: String(row.reservedUsd),
            credits: row.credits ?? 0,
            spentUsd: "0",
            resultJson: null,
            finalizedAt: null,
            createdAt: new Date(),
          }).where(and(
            eq(budgetReservations.idempotencyKey, row.idempotencyKey),
            eq(budgetReservations.status, "in_progress"),
            eq(budgetReservations.leaseGeneration, existing.leaseGeneration),
            sql`${budgetReservations.leaseExpiresAt} < now()`,
          )).returning({ leaseToken: budgetReservations.leaseToken });
          if (stolen?.leaseToken) return { kind: "owner", leaseToken: stolen.leaseToken };
          continue;
        }
        return duplicateFromRow(existing);
      }

      if (existing.status === "released") {
        await assertCapBeforeReserveTx(budgetTx, txDeps, deps, policy, row);
        const [reacquired] = await budgetTx.update(budgetReservations).set({
          status: "in_progress",
          scope: row.scope,
          jobId: row.jobId ?? null,
          candidateId: row.candidateId ?? null,
          reservedUsd: String(row.reservedUsd),
          credits: row.credits ?? 0,
          spentUsd: "0",
          resultJson: null,
          finalizedAt: null,
          providerDispatchedAt: null,
          leaseToken,
          leaseGeneration: sql`${budgetReservations.leaseGeneration} + 1`,
          leaseExpiresAt: expires,
          createdAt: new Date(),
        }).where(and(
          eq(budgetReservations.idempotencyKey, row.idempotencyKey),
          eq(budgetReservations.status, "released"),
        )).returning({ leaseToken: budgetReservations.leaseToken });
        if (reacquired?.leaseToken) return { kind: "owner", leaseToken: reacquired.leaseToken };
        continue;
      }
    }

    const fallback = await readReservationForUpdate(budgetTx, row.idempotencyKey);
    if (fallback) return duplicateFromRow(fallback);
    throw new Error("رزرو بودجه پس از تلاش هم‌زمان ناموفق بود");
  });
}

export async function waitForBudgetReservationComplete(
  deps: AppDeps,
  idempotencyKey: string,
  opts: { timeoutMs?: number; pollMs?: number } = {},
): Promise<unknown | null> {
  const timeoutMs = opts.timeoutMs ?? 120_000;
  const pollMs = opts.pollMs ?? 30;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await deps.db.select({
      status: budgetReservations.status,
      resultJson: budgetReservations.resultJson,
    }).from(budgetReservations).where(eq(budgetReservations.idempotencyKey, idempotencyKey));
    if (row?.status === "completed" && row.resultJson != null) return row.resultJson;
    if (row?.status === "released") return null;
    await new Promise((r) => setTimeout(r, pollMs));
  }
  return null;
}

export async function finalizeBudgetReservation(
  deps: AppDeps,
  idempotencyKey: string,
  spentUsd: number,
  leaseToken: string,
  resultJson?: unknown,
): Promise<boolean> {
  if (!(await probeBudgetLedger(deps))) throw new BudgetLedgerUnavailableError();
  const rows = await deps.db.update(budgetReservations).set({
    spentUsd: String(spentUsd),
    status: "completed",
    finalizedAt: new Date(),
    reservedUsd: sql`greatest(${budgetReservations.reservedUsd}, ${String(spentUsd)})`,
    ...(resultJson !== undefined ? { resultJson } : {}),
  }).where(and(
    eq(budgetReservations.idempotencyKey, idempotencyKey),
    eq(budgetReservations.leaseToken, leaseToken),
    eq(budgetReservations.status, "in_progress"),
  )).returning({ idempotencyKey: budgetReservations.idempotencyKey });
  return rows.length > 0;
}

/** فقط حالت in_progress؛ بدون تسویه یا آزادسازی — برای وضعیت مالی نامشخص پس از dispatch. */
export async function annotateBudgetReservationReconciliation(
  deps: AppDeps,
  idempotencyKey: string,
  leaseToken: string,
  patch: Record<string, unknown>,
): Promise<boolean> {
  if (!(await probeBudgetLedger(deps))) return false;
  const rows = await deps.db.update(budgetReservations).set({
    resultJson: sql`coalesce(${budgetReservations.resultJson}, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb`,
  }).where(and(
    eq(budgetReservations.idempotencyKey, idempotencyKey),
    eq(budgetReservations.leaseToken, leaseToken),
    eq(budgetReservations.status, "in_progress"),
    sql`${budgetReservations.providerDispatchedAt} is not null`,
  )).returning({ idempotencyKey: budgetReservations.idempotencyKey });
  return rows.length > 0;
}

export async function releaseBudgetReservation(
  deps: AppDeps,
  idempotencyKey: string,
  leaseToken: string,
): Promise<boolean> {
  if (!(await probeBudgetLedger(deps))) return false;
  const rows = await deps.db.update(budgetReservations).set({
    status: "released",
    finalizedAt: new Date(),
  }).where(and(
    eq(budgetReservations.idempotencyKey, idempotencyKey),
    eq(budgetReservations.leaseToken, leaseToken),
    eq(budgetReservations.status, "in_progress"),
    isNull(budgetReservations.providerDispatchedAt),
  )).returning({ idempotencyKey: budgetReservations.idempotencyKey });
  return rows.length > 0;
}

export type PaidWebSearchGate = {
  key: string;
  reserveUsd: number;
  acquire: ReserveAcquireResult;
  ledger: boolean;
};

export async function assertPaidWebSearchAllowed(
  deps: AppDeps,
  meta: PaidSearchGateMeta = {},
): Promise<PaidWebSearchGate | null> {
  await assertSearchBudget(deps);
  const policy = await loadPaidBudgetPolicy(deps);
  const credits = meta.credits ?? 1;
  if (credits <= 0) return null;

  const marginalUsd = conservativeSearchReserveUsd(credits, policy);
  if (!searchTariffReady(policy) && !policy.paidOperationsEnabled) {
    await assertDailyAndJobSearchCap(deps, policy, marginalUsd, credits, meta.jobId);
    return null;
  }
  if (marginalUsd == null && credits > 0) {
    throw new Error("هزینهٔ احتمالی جست‌وجو نامشخص است؛ رزرو محافظه‌کارانه ممکن نیست");
  }

  const key = meta.idempotencyKey ?? `web|${meta.jobId ?? "x"}|c${credits}|${Date.now()}`;
  const acquire = await reserveBudgetReservation(deps, {
    idempotencyKey: key,
    scope: "job_search",
    reservedUsd: marginalUsd ?? 0,
    credits,
    jobId: meta.jobId ?? null,
  });
  return { key, reserveUsd: marginalUsd ?? 0, acquire, ledger: true };
}

export async function assertPaidReachSearchAllowed(
  deps: AppDeps,
  meta: PaidSearchGateMeta = {},
): Promise<void> {
  await assertSearchBudget(deps);
  const policy = await loadPaidBudgetPolicy(deps);
  const credits = meta.credits ?? REACH_SEARCH_CREDIT_EQUIVALENT;
  if (credits <= 0) return;
  const marginalUsd = conservativeSearchReserveUsd(credits, policy);
  await assertDailyAndJobSearchCap(deps, policy, marginalUsd, credits, meta.jobId);
}

export function buildOpenPageRankIdempotencyKey(domains: string[], jobId?: number | null, explicit?: string | null): string {
  const trimmed = explicit?.trim();
  if (trimmed) return trimmed.slice(0, 200);
  const sorted = [...new Set(domains.map((d) => d.toLowerCase().replace(/^www\./, "")))].sort().slice(0, 100).join("\n");
  const fp = createHash("sha256").update(sorted).digest("hex").slice(0, 16);
  return `opr|${jobId ?? "x"}|${fp}`;
}

export const OPR_BUDGET_RESULT_V = 1 as const;

export type StoredOpenPageRankResult = {
  v: typeof OPR_BUDGET_RESULT_V;
  httpStatus?: number;
  scores: Record<string, number>;
};

export function parseStoredOpenPageRankResult(raw: unknown): StoredOpenPageRankResult | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as StoredOpenPageRankResult;
  if (o.v !== OPR_BUDGET_RESULT_V || typeof o.scores !== "object" || o.scores == null) return null;
  return o;
}

export function openPageRankScoresToMap(stored: StoredOpenPageRankResult): Map<string, number> {
  return new Map(Object.entries(stored.scores));
}

export interface PaidOpenPageRankLease {
  idempotencyKey: string;
  leaseToken: string;
  reservedUsd: number;
  owner: boolean;
  replay: boolean;
  inProgressDuplicate: boolean;
  completedDuplicate: boolean;
  cachedResult: StoredOpenPageRankResult | null;
  ledger: boolean;
  finalize(spentUsd: number, stored?: StoredOpenPageRankResult): Promise<void>;
  release(): Promise<void>;
}

const noopOprLease = (key = ""): PaidOpenPageRankLease => ({
  idempotencyKey: key,
  leaseToken: "",
  reservedUsd: 0,
  owner: true,
  replay: false,
  inProgressDuplicate: false,
  completedDuplicate: false,
  cachedResult: null,
  ledger: false,
  finalize: async () => undefined,
  release: async () => undefined,
});

/** @deprecated از beginPaidOpenPageRank استفاده کنید */
export async function assertPaidOpenPageRankAllowed(deps: AppDeps, meta: { jobId?: number | null; idempotencyKey?: string; domains?: string[] } = {}): Promise<void> {
  const lease = await beginPaidOpenPageRank(deps, {
    jobId: meta.jobId,
    idempotencyKey: meta.idempotencyKey,
    domains: meta.domains ?? [],
  });
  if (lease.ledger && lease.owner) await lease.release();
}

export async function beginPaidOpenPageRank(
  deps: AppDeps,
  meta: { jobId?: number | null; idempotencyKey?: string | null; domains: string[] },
): Promise<PaidOpenPageRankLease> {
  const idempotencyKey = buildOpenPageRankIdempotencyKey(meta.domains, meta.jobId, meta.idempotencyKey);
  const policy = await loadPaidBudgetPolicy(deps);
  const ledgerOn = (policy.paidOperationsEnabled || searchTariffReady(policy)) && await probeBudgetLedger(deps);
  if (!ledgerOn) return noopOprLease(idempotencyKey);

  await assertBudgetLedgerReady(deps, policy, 1);
  const acquired = await reserveBudgetReservation(deps, {
    idempotencyKey,
    scope: "open_pagerank",
    reservedUsd: OPEN_PAGE_RANK_USD_FLOOR,
    jobId: meta.jobId ?? null,
  });
  const owner = isBudgetReserveOwner(acquired);
  const completedDuplicate = acquired.kind === "duplicate" && acquired.state === "completed";
  const inProgressDuplicate = acquired.kind === "duplicate" && acquired.state === "in_progress";
  const cachedResult = completedDuplicate ? parseStoredOpenPageRankResult(acquired.resultJson) : null;
  const leaseToken = owner ? acquired.leaseToken : "";

  return {
    idempotencyKey,
    leaseToken,
    reservedUsd: OPEN_PAGE_RANK_USD_FLOOR,
    owner,
    replay: !owner,
    inProgressDuplicate,
    completedDuplicate,
    cachedResult,
    ledger: true,
    finalize: async (spentUsd: number, stored?: StoredOpenPageRankResult) => {
      await finalizeBudgetReservation(deps, idempotencyKey, Math.max(spentUsd, 0), leaseToken, stored);
    },
    release: async () => {
      await releaseBudgetReservation(deps, idempotencyKey, leaseToken);
    },
  };
}

export async function awaitBudgetReservationOrThrowUncertain(
  deps: AppDeps,
  idempotencyKey: string,
  opts: { timeoutMs?: number; pollMs?: number; uncertainMessage?: string } = {},
): Promise<unknown | null> {
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const pollMs = opts.pollMs ?? 25;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await deps.db.select({
      status: budgetReservations.status,
      resultJson: budgetReservations.resultJson,
      providerDispatchedAt: budgetReservations.providerDispatchedAt,
    }).from(budgetReservations).where(eq(budgetReservations.idempotencyKey, idempotencyKey));
    if (row?.status === "completed" && row.resultJson != null) return row.resultJson;
    if (row?.status === "released") return null;
    if (budgetReservationOutcomeUncertain(row)) {
      throw new Error(opts.uncertainMessage ?? "نتیجهٔ Provider نامشخص است؛ فراخوانی مجدد بدون محافظت انجام نمی‌شود");
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  const [row] = await deps.db.select({
    status: budgetReservations.status,
    resultJson: budgetReservations.resultJson,
    providerDispatchedAt: budgetReservations.providerDispatchedAt,
  }).from(budgetReservations).where(eq(budgetReservations.idempotencyKey, idempotencyKey));
  if (budgetReservationOutcomeUncertain(row)) {
    throw new Error(opts.uncertainMessage ?? "نتیجهٔ Provider نامشخص است؛ فراخوانی مجدد بدون محافظت انجام نمی‌شود");
  }
  return null;
}

export interface PaidAiGateMeta {
  jobId?: number | null;
  requestId?: number | null;
  marginalUsdFloor?: number;
  webPluginResults?: number;
  idempotencyKey?: string;
  purpose?: string;
  fingerprint?: string;
}

/** کلید پایدار برای retry؛ دو عملیات مستقل با متن/هدف متفاوت کلید جدا می‌گیرند. */
export function buildAiCallIdempotencyKey(input: {
  explicit?: string | null;
  purpose: string;
  jobId?: number | null;
  requestId?: number | null;
  webPluginResults: number;
  fingerprint: string;
}): string {
  const explicit = input.explicit?.trim();
  if (explicit) return explicit.slice(0, 200);
  const scope = input.jobId != null ? `j${input.jobId}` : input.requestId != null ? `r${input.requestId}` : "x";
  const fp = createHash("sha256").update(input.fingerprint).digest("hex").slice(0, 20);
  return `ai|${input.purpose}|${scope}|w${input.webPluginResults}|${fp}`;
}

async function paidAiCallNeedsLedgerReserve(deps: AppDeps): Promise<boolean> {
  return probeBudgetLedger(deps);
}

export const AI_BUDGET_RESULT_V = 1 as const;

export type StoredAiChatResult = {
  v: typeof AI_BUDGET_RESULT_V;
  reply: unknown;
  usage: { model: string; promptTokens: number; completionTokens: number; costUsd: number; ms: number; recordId?: number };
  citations: { url: string; title?: string }[];
};

export function parseStoredAiChatResult(raw: unknown): StoredAiChatResult | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as StoredAiChatResult;
  if (o.v !== AI_BUDGET_RESULT_V || o.usage == null) return null;
  return o;
}

export interface PaidAiCallLease {
  idempotencyKey: string;
  leaseToken: string;
  reservedUsd: number;
  owner: boolean;
  replay: boolean;
  inProgressDuplicate: boolean;
  completedDuplicate: boolean;
  cachedResult: StoredAiChatResult | null;
  ledger: boolean;
  finalize(spentUsd: number, stored?: StoredAiChatResult): Promise<void>;
  release(): Promise<void>;
}

const noopAiLease = (key = ""): PaidAiCallLease => ({
  idempotencyKey: key,
  leaseToken: "",
  reservedUsd: 0,
  owner: true,
  replay: false,
  inProgressDuplicate: false,
  completedDuplicate: false,
  cachedResult: null,
  ledger: false,
  finalize: async () => undefined,
  release: async () => undefined,
});

/** رزرو اتمیک قبل از تماس Provider؛ نهایی‌سازی یا آزادسازی پس از پاسخ/خطا. */
export async function beginPaidAiCall(deps: AppDeps, meta: PaidAiGateMeta & { purpose: string; fingerprint: string }): Promise<PaidAiCallLease> {
  const webN = meta.webPluginResults ?? 0;
  const marginal = meta.marginalUsdFloor ?? paidAiMarginalUsdFloor(webN);
  const idempotencyKey = buildAiCallIdempotencyKey({
    explicit: meta.idempotencyKey,
    purpose: meta.purpose,
    jobId: meta.jobId,
    requestId: meta.requestId,
    webPluginResults: webN,
    fingerprint: meta.fingerprint,
  });

  if (!(await paidAiCallNeedsLedgerReserve(deps))) {
    return noopAiLease(idempotencyKey);
  }

  const policy = await loadPaidBudgetPolicy(deps);
  await assertBudgetLedgerReady(deps, policy, marginal > 0 ? 1 : 0);

  const acquired = await reserveBudgetReservation(deps, {
    idempotencyKey,
    scope: "job_ai",
    reservedUsd: marginal,
    jobId: meta.jobId ?? null,
  });

  const owner = isBudgetReserveOwner(acquired);
  const completedDuplicate = acquired.kind === "duplicate" && acquired.state === "completed";
  const inProgressDuplicate = acquired.kind === "duplicate" && acquired.state === "in_progress";
  const cachedResult = completedDuplicate ? parseStoredAiChatResult(acquired.resultJson) : null;
  const leaseToken = owner ? acquired.leaseToken : "";

  return {
    idempotencyKey,
    leaseToken,
    reservedUsd: marginal,
    owner,
    replay: !owner,
    inProgressDuplicate,
    completedDuplicate,
    cachedResult,
    ledger: true,
    finalize: async (spentUsd: number, stored?: StoredAiChatResult) => {
      await finalizeBudgetReservation(deps, idempotencyKey, Math.max(spentUsd, 0), leaseToken, stored);
    },
    release: async () => {
      await releaseBudgetReservation(deps, idempotencyKey, leaseToken);
    },
  };
}

/** @deprecated مسیر llm از beginPaidAiCall استفاده می‌کند */
export async function assertPaidAiCallAllowed(deps: AppDeps, meta: PaidAiGateMeta = {}): Promise<void> {
  const lease = await beginPaidAiCall(deps, {
    ...meta,
    purpose: meta.purpose ?? "gate",
    fingerprint: meta.fingerprint ?? meta.idempotencyKey ?? `gate|${meta.jobId ?? "x"}`,
  });
  if (lease.ledger && lease.owner) await lease.release();
}

export async function paidBudgetDiagnostics(deps: AppDeps): Promise<{
  policy: PaidBudgetPolicy;
  searchCreditsUsed: number;
  searchCreditsCap: number;
  spentTodayAiUsd: number;
  spentTodaySearchUsd: number | null;
  reservedTodaySearchUsd: number;
  jobCapUsesAcceptedUsd: boolean;
  ledgerReady: boolean;
}> {
  const policy = await loadPaidBudgetPolicy(deps);
  const { cap, from } = await searchBudget(deps);
  const searchCreditsUsed = await creditsUsed(deps.db, from);
  return {
    policy,
    searchCreditsUsed,
    searchCreditsCap: cap,
    spentTodayAiUsd: await spentTodayUsd(deps.db),
    spentTodaySearchUsd: policy.usdPerSearchCredit ? (await spentTodaySearchUsd(deps, policy)) : null,
    reservedTodaySearchUsd: await reservedTodaySearchUsdTx(deps.db),
    jobCapUsesAcceptedUsd: true,
    ledgerReady: await probeBudgetLedger(deps),
  };
}

export function estimateDiscoveryAcceptedUsd(estimate: { acceptedUsd?: number; usdMax?: number } | null, acceptedUsd?: number): Record<string, unknown> | null {
  if (!estimate) return null;
  if (acceptedUsd == null) return estimate as Record<string, unknown>;
  return mergeAcceptedUsdIntoEstimate(estimate, acceptedUsd) as Record<string, unknown>;
}