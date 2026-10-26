import { and, asc, desc, eq, inArray, lte, ne, sql } from "drizzle-orm";
import {
  DEFAULT_SCHEME, INFORMATIONAL, computeSettlement, evaluateDeal, milliToDecimal, periodOfInstant, periodRange, nextPeriod, roundSettlement,
  sumLines, type CommissionRule, type DealFacts, type LineType, type PayScheme, type Payer, type Rounding,
} from "@triboon/shared";
import type { Db } from "../db/client";
import {
  commissionEntries, commissionRuleSets, commissionRules, dealLines, deals, organizations, paySchemes, settlementLines, settlements,
} from "../db/schema";
import { readSetting } from "../routes/settings";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export const PAYERS: Payer[] = ["triboon", "kousha"];

/** قواعد مؤثر یک پرداخت‌کننده در یک روز: آخرین نسخه با effectiveFrom ≤ آن روز. */
export async function rulesAt(db: Db | Tx, payer: Payer, dateIso: string): Promise<{ setId: number | null; rules: CommissionRule[] }> {
  const [set] = await db.select().from(commissionRuleSets)
    .where(and(eq(commissionRuleSets.payer, payer), lte(commissionRuleSets.effectiveFrom, dateIso)))
    .orderBy(desc(commissionRuleSets.effectiveFrom), desc(commissionRuleSets.id)).limit(1);
  if (!set) return { setId: null, rules: [] };
  const rules = await db.select().from(commissionRules).where(eq(commissionRules.ruleSetId, set.id)).orderBy(asc(commissionRules.priority), asc(commissionRules.id));
  return { setId: set.id, rules: rules.map(toRule) };
}
export const toRule = (r: typeof commissionRules.$inferSelect): CommissionRule => ({
  id: r.id, priority: r.priority, label: r.label, conditions: r.conditions ?? {},
  ratePct: r.ratePct === null ? null : String(Number(r.ratePct)), fixedAmount: r.fixedAmount,
});

/** طرح پرداخت مؤثر کاربر در یک روز؛ بدون طرح = فقط کمیسیون. */
export async function schemeAt(db: Db | Tx, userId: string, dateIso: string): Promise<PayScheme> {
  const [row] = await db.select().from(paySchemes)
    .where(and(eq(paySchemes.userId, userId), lte(paySchemes.effectiveFrom, dateIso)))
    .orderBy(desc(paySchemes.effectiveFrom), desc(paySchemes.id)).limit(1);
  return row ? { ...DEFAULT_SCHEME, ...row.config } : DEFAULT_SCHEME;
}

export async function dealFacts(db: Db | Tx, dealId: string): Promise<(DealFacts & { period: string; dealDate: string; specialistId: string | null }) | null> {
  const [d] = await db.select({ d: deals, org: organizations.code }).from(deals).leftJoin(organizations, eq(organizations.id, deals.recipientOrgId)).where(eq(deals.id, dealId));
  if (!d) return null;
  const lines = await db.select({ kind: dealLines.kind, amount: dealLines.amount }).from(dealLines).where(eq(dealLines.dealId, dealId));
  return { specialistId: d.d.specialistId, isAsset: d.d.isAsset, recipientOrg: d.org, resold: !!d.d.resoldTo, lines, period: d.d.period, dealDate: d.d.dealDate };
}

/**
 * کمیسیون یک توافق را برای هر پرداخت‌کننده دوباره از قواعد می‌سازد؛ overrideها حفظ می‌شوند.
 * سپس اصلاحیهٔ ماه‌های بسته‌شده تازه می‌شود.
 */
export async function syncDealEntries(db: Db | Tx, dealId: string): Promise<void> {
  const f = await dealFacts(db, dealId);
  if (!f?.specialistId) { await db.delete(commissionEntries).where(eq(commissionEntries.dealId, dealId)); return; }
  for (const payer of PAYERS) {
    const { setId, rules } = await rulesAt(db, payer, f.dealDate);
    const calc = evaluateDeal(rules, f);
    const values = {
      payeeId: f.specialistId, period: f.period, base: calc.base, suggestedMilli: calc.suggested, ruleSetId: setId,
      breakdown: calc.lines.map((l) => ({ kind: l.kind, amount: l.amount, ruleLabel: l.ruleLabel, ratePct: l.ratePct, fixed: l.fixed, milli: milliToDecimal(l.milli) })),
      updatedAt: new Date(),
    };
    await db.insert(commissionEntries).values({ dealId, payer, ...values })
      .onConflictDoUpdate({ target: [commissionEntries.dealId, commissionEntries.payer], set: values });
  }
  await reconcileAdjustments(db, f.specialistId);
}

/** رکوردهای ماه را برای همهٔ توافق‌ها دوباره می‌سازد (بعد از تغییر قواعد). ماه بسته با اصلاحیه جبران می‌شود. */
export async function recomputePeriod(db: Db, period: string): Promise<number> {
  const rows = await db.select({ id: deals.id }).from(deals).where(eq(deals.period, period));
  for (const r of rows) await db.transaction((tx) => syncDealEntries(tx, r.id));
  return rows.length;
}

export const finalMilli = (e: { suggestedMilli: bigint; overrideMilli: bigint | null }): bigint => e.overrideMilli ?? e.suggestedMilli;

/** مجموع کمیسیون نهایی (با override) ماه، به تفکیک کارشناس و پرداخت‌کننده. */
export async function entryTotals(db: Db | Tx, period: string, payeeId?: string): Promise<Map<string, Partial<Record<Payer, bigint>>>> {
  const rows = await db.select().from(commissionEntries).where(and(eq(commissionEntries.period, period), payeeId ? eq(commissionEntries.payeeId, payeeId) : undefined));
  const out = new Map<string, Partial<Record<Payer, bigint>>>();
  for (const e of rows) {
    const cur = out.get(e.payeeId) ?? {};
    cur[e.payer] = (cur[e.payer] ?? 0n) + finalMilli(e);
    out.set(e.payeeId, cur);
  }
  return out;
}

/** فروش پایهٔ ماه (جمع ردیف‌های baseKinds) به تفکیک کارشناس. */
export async function salesByPayee(db: Db | Tx, period: string, kinds: string[], payeeId?: string): Promise<Map<string, number>> {
  if (!kinds.length) return new Map();
  const rows = await db.execute<{ payee: string; total: string }>(sql`
    select d.specialist_id payee, coalesce(sum(l.amount), 0)::text total from deals d join deal_lines l on l.deal_id = d.id
    where d.period = ${period} and d.specialist_id is not null and l.kind::text in (${sql.join(kinds.map((k) => sql`${k}`), sql`, `)})
      ${payeeId ? sql`and d.specialist_id = ${payeeId}` : sql``}
    group by d.specialist_id`);
  return new Map(rows.map((r) => [r.payee, Number(r.total)]));
}

const AUTO_TYPES: LineType[] = ["commission", "tier_commission", "salary", "salary_deduction", "draw_offset", "carry_over_in", "carry_over_out"];

export async function currentRounding(db: Db | Tx): Promise<Rounding> {
  return (await readSetting(db as Db, "money.settlementRounding")) as Rounding;
}

/** جمع و گرد کردن تسویه را از روی خطوطش دوباره می‌نویسد. */
export async function refreshTotals(db: Db | Tx, settlementId: number): Promise<void> {
  const lines = await db.select().from(settlementLines).where(eq(settlementLines.settlementId, settlementId));
  const total = sumLines(lines.map((l) => ({ type: l.type, milli: l.amountMilli })));
  await db.update(settlements).set({ totalMilli: total, roundedTotal: roundSettlement(total, await currentRounding(db)), updatedAt: new Date() }).where(eq(settlements.id, settlementId));
}

/** تسویهٔ پیش‌نویس یک کارشناس را از روی کمیسیون‌ها و طرح پرداخت دوباره می‌سازد (خطوط دستی و اصلاحیه‌ها می‌مانند). */
export async function generateSettlement(db: Db | Tx, period: string, payeeId: string): Promise<{ id: number; skipped: boolean }> {
  const [existing] = await db.select().from(settlements).where(and(eq(settlements.period, period), eq(settlements.payeeId, payeeId)));
  if (existing && existing.status !== "draft") return { id: existing.id, skipped: true };
  const range = periodRange(period);
  const scheme = await schemeAt(db, payeeId, range.start);
  const totals = (await entryTotals(db, period, payeeId)).get(payeeId) ?? {};
  const sales = (await salesByPayee(db, period, scheme.baseKinds, payeeId)).get(payeeId) ?? 0;
  const [prev] = await db.select().from(settlements).where(and(eq(settlements.payeeId, payeeId), eq(settlements.period, previousPeriod(period))));
  const carryIn = prev
    ? (await db.select().from(settlementLines).where(and(eq(settlementLines.settlementId, prev.id), eq(settlementLines.type, "carry_over_out")))).reduce((s, l) => s + l.amountMilli, 0n)
    : 0n;
  const calc = computeSettlement({ scheme, dealMilli: totals, sales, carryIn });

  const id = existing?.id ?? (await db.insert(settlements).values({ period, payeeId }).returning({ id: settlements.id }))[0].id;
  await db.delete(settlementLines).where(and(eq(settlementLines.settlementId, id), eq(settlementLines.manual, false), inArray(settlementLines.type, AUTO_TYPES)));
  if (calc.lines.length) {
    await db.insert(settlementLines).values(calc.lines.map((l) => ({ settlementId: id, type: l.type, payer: l.payer, amountMilli: l.milli, label: l.label, manual: false })));
  }
  await db.update(settlements).set({ warnings: calc.warnings, schemeSnapshot: scheme }).where(eq(settlements.id, id));
  await refreshTotals(db, id);
  return { id, skipped: false };
}

export function previousPeriod(period: string): string {
  const [y, m] = period.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/** اولین دورهٔ ≥ from که برای این کارشناس هنوز باز (بدون تسویه یا پیش‌نویس) است. */
async function openPeriodFor(db: Db | Tx, payeeId: string, from: string): Promise<string> {
  let p = from;
  for (let i = 0; i < 24; i++) {
    const [s] = await db.select({ status: settlements.status }).from(settlements).where(and(eq(settlements.period, p), eq(settlements.payeeId, payeeId)));
    if (!s || s.status === "draft") return p;
    p = nextPeriod(p);
  }
  return p;
}

/**
 * ماه بسته‌شده را تغییر نمی‌دهد. اگر کمیسیون نهایی توافق‌های یک ماه غیرپیش‌نویس با خطوط ثبت‌شدهٔ همان تسویه فرق کند،
 * اختلاف به‌صورت «اصلاحیه» در اولین ماه باز نوشته می‌شود و به ماه اصلی لینک است.
 */
export async function reconcileAdjustments(db: Db | Tx, payeeId: string): Promise<void> {
  const locked = await db.select().from(settlements).where(and(eq(settlements.payeeId, payeeId), ne(settlements.status, "draft")));
  for (const src of locked) {
    const totals = (await entryTotals(db, src.period, payeeId)).get(payeeId) ?? {};
    const lines = await db.select().from(settlementLines).where(eq(settlementLines.settlementId, src.id));
    const adjustments = await db.select({ l: settlementLines, st: settlements.status }).from(settlementLines)
      .innerJoin(settlements, eq(settlements.id, settlementLines.settlementId))
      .where(and(eq(settlementLines.sourceSettlementId, src.id), eq(settlementLines.type, "adjustment")));
    for (const payer of PAYERS) {
      const settled = lines.filter((l) => l.type === "commission" && l.payer === payer).reduce((s, l) => s + l.amountMilli, 0n);
      const frozenAdj = adjustments.filter((a) => a.l.payer === payer && a.st !== "draft").reduce((s, a) => s + a.l.amountMilli, 0n);
      const delta = (totals[payer] ?? 0n) - settled - frozenAdj;
      // پیش‌نویس‌های قبلی همین اصلاحیه حذف و در صورت نیاز دوباره نوشته می‌شوند
      for (const a of adjustments.filter((x) => x.l.payer === payer && x.st === "draft")) {
        await db.delete(settlementLines).where(eq(settlementLines.id, a.l.id));
        await refreshTotals(db, a.l.settlementId);
      }
      if (delta === 0n) continue;
      const target = await openPeriodFor(db, payeeId, nextPeriod(src.period) > periodOfInstant(new Date()) ? nextPeriod(src.period) : periodOfInstant(new Date()));
      const [tgt] = await db.select().from(settlements).where(and(eq(settlements.period, target), eq(settlements.payeeId, payeeId)));
      const tid = tgt?.id ?? (await db.insert(settlements).values({ period: target, payeeId }).returning({ id: settlements.id }))[0].id;
      await db.insert(settlementLines).values({
        settlementId: tid, type: "adjustment", payer, amountMilli: delta, manual: false, sourceSettlementId: src.id,
        label: `اصلاحیهٔ کمیسیون ${payer === "triboon" ? "تریبون" : "کوشا"} — دورهٔ ${src.period}`,
      });
      await refreshTotals(db, tid);
    }
  }
}

export { INFORMATIONAL };
