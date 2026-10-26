/* ---------- موتور کمیسیون و تسویه (خالص، بدون DB) ----------
 * همهٔ مبلغ‌های میانی «میلی‌تومان» (هزارم تومان) و bigint هستند تا ۹۶٬۹۷۴٫۸ دقیق بماند؛
 * گرد کردن به تومان صحیح فقط روی مبلغ نهایی تسویه انجام می‌شود (roundSettlement).
 */
import type { DealLineKind } from "./types";

export type Milli = bigint;
export const toMilli = (toman: number): Milli => BigInt(Math.round(toman * 1000));
export const milliToNumber = (m: Milli): number => Number(m) / 1000;
/** «۹۶٬۹۷۴٫۸» ← رشتهٔ numeric(18,3) برای ذخیره در DB */
export const milliToDecimal = (m: Milli): string => {
  const neg = m < 0n;
  const abs = neg ? -m : m;
  return `${neg ? "-" : ""}${abs / 1000n}.${(abs % 1000n).toString().padStart(3, "0")}`;
};
export const decimalToMilli = (s: string | number | null | undefined): Milli => {
  if (s === null || s === undefined || s === "") return 0n;
  const str = String(s).trim();
  const neg = str.startsWith("-");
  const [i, f = ""] = str.replace("-", "").split(".");
  const m = BigInt(i || "0") * 1000n + BigInt((f + "000").slice(0, 3));
  return neg ? -m : m;
};

/** درصد با حداکثر ۴ رقم اعشار → عدد صحیح (۳٫۵ → ۳۵۰۰۰) */
const pct4 = (pct: number | string): bigint => BigInt(Math.round(Number(pct) * 10000));
/** مبلغ × درصد، به میلی‌تومان، نزدیک‌ترین (۰٫۵ به بالا) */
export function pctOf(amount: number | bigint, pct: number | string): Milli {
  const n = BigInt(amount) * pct4(pct);
  const neg = n < 0n;
  const abs = neg ? -n : n;
  const q = (abs + 500n) / 1000n;
  return neg ? -q : q;
}

/* ---------- قواعد کمیسیون ---------- */
export interface RuleConditions {
  kinds?: DealLineKind[];
  isAsset?: boolean;
  /** کد سازمان تحویل‌گیرنده (مثلاً kousha) */
  recipientOrgs?: string[];
  notRecipientOrgs?: string[];
  resold?: boolean;
  minAmount?: number;
  maxAmount?: number;
  specialistIds?: string[];
}
export interface CommissionRule {
  id?: number;
  priority: number;
  label: string;
  conditions: RuleConditions;
  /** درصد (مثلاً "3.5") یا مبلغ ثابت به تومان؛ دقیقاً یکی */
  ratePct: string | null;
  fixedAmount: number | null;
}
export interface DealFacts {
  specialistId: string | null;
  isAsset: boolean;
  recipientOrg: string | null;
  resold: boolean;
  lines: { kind: DealLineKind; amount: number }[];
}
export interface LineCommission { kind: DealLineKind; amount: number; ruleLabel: string | null; ratePct: string | null; fixed: number | null; milli: Milli }
export interface DealCommission { base: number; suggested: Milli; lines: LineCommission[] }

export function ruleMatches(rule: CommissionRule, deal: DealFacts, line: { kind: DealLineKind; amount: number }): boolean {
  const c = rule.conditions;
  if (c.kinds?.length && !c.kinds.includes(line.kind)) return false;
  if (c.isAsset !== undefined && c.isAsset !== deal.isAsset) return false;
  if (c.recipientOrgs?.length && !(deal.recipientOrg && c.recipientOrgs.includes(deal.recipientOrg))) return false;
  if (c.notRecipientOrgs?.length && deal.recipientOrg && c.notRecipientOrgs.includes(deal.recipientOrg)) return false;
  if (c.resold !== undefined && c.resold !== deal.resold) return false;
  if (c.minAmount !== undefined && line.amount < c.minAmount) return false;
  if (c.maxAmount !== undefined && line.amount > c.maxAmount) return false;
  if (c.specialistIds?.length && !(deal.specialistId && c.specialistIds.includes(deal.specialistId))) return false;
  return true;
}

/** اولین قاعدهٔ منطبق (به ترتیب اولویت) برای هر ردیف مبلغ برنده است؛ بدون قاعده = ۰. */
export function evaluateDeal(rules: CommissionRule[], deal: DealFacts): DealCommission {
  const sorted = [...rules].sort((a, b) => a.priority - b.priority);
  const lines: LineCommission[] = deal.lines.map((line) => {
    const rule = sorted.find((r) => ruleMatches(r, deal, line));
    if (!rule) return { ...line, ruleLabel: null, ratePct: null, fixed: null, milli: 0n };
    const milli = rule.fixedAmount !== null ? toMilli(rule.fixedAmount) : pctOf(line.amount, rule.ratePct ?? "0");
    return { ...line, ruleLabel: rule.label, ratePct: rule.ratePct, fixed: rule.fixedAmount, milli };
  });
  return { base: deal.lines.reduce((s, l) => s + l.amount, 0), suggested: lines.reduce((s, l) => s + l.milli, 0n), lines };
}

/* ---------- طرح پرداخت ---------- */
export const PAY_MODES = ["commission", "salary", "salary_commission"] as const;
export type PayMode = (typeof PAY_MODES)[number];
export const PAY_MODE_LABELS: Record<PayMode, string> = {
  commission: "فقط کمیسیون", salary: "حقوق ثابت (+ پلهٔ فروش)", salary_commission: "حقوق + کمیسیون هر توافق",
};
export type BelowFloor = "none" | "warn" | "prorate";
export type TierMethod = "total" | "marginal";
export type DrawMode = "none" | "non_recoverable" | "recoverable";

export interface PayScheme {
  mode: PayMode;
  salary: number;
  /** انواع ردیفی که در «فروش» پله و کف حساب می‌شوند */
  baseKinds: DealLineKind[];
  floor: number;
  belowFloor: BelowFloor;
  tierMethod: TierMethod;
  draw: DrawMode;
  tiers: { from: number; ratePct: string }[];
}
export const DEFAULT_SCHEME: PayScheme = {
  mode: "commission", salary: 0, baseKinds: ["list_media"], floor: 0, belowFloor: "none", tierMethod: "total", draw: "none", tiers: [],
};

export const LINE_TYPES = [
  "commission", "tier_commission", "salary", "salary_deduction", "advance", "reimbursement",
  "debt_deduction", "draw_offset", "carry_over_in", "carry_over_out", "adjustment",
] as const;
export type LineType = (typeof LINE_TYPES)[number];
export const LINE_TYPE_LABELS: Record<LineType, string> = {
  commission: "کمیسیون توافق‌ها", tier_commission: "کمیسیون پله‌ای", salary: "حقوق", salary_deduction: "کسر حقوق (زیر کف)",
  advance: "پیش‌پرداخت", reimbursement: "بازپرداخت", debt_deduction: "کسر بدهی", draw_offset: "تهاتر با حقوق",
  carry_over_in: "انتقال از ماه قبل", carry_over_out: "انتقال به ماه بعد", adjustment: "اصلاحیه",
};
/** فقط اطلاع‌رسانی است و در جمع نمی‌آید */
export const INFORMATIONAL: readonly LineType[] = ["carry_over_out"];

export type Payer = "triboon" | "kousha";
export interface SettlementLineOut { type: LineType; payer: Payer | null; milli: Milli; label: string }
export interface SettlementCalc { lines: SettlementLineOut[]; warnings: string[]; sales: number; total: Milli }

export const sumLines = (lines: { type: LineType; milli: Milli }[]): Milli =>
  lines.reduce((s, l) => (INFORMATIONAL.includes(l.type) ? s : s + l.milli), 0n);

/** کمیسیون پله‌ای روی فروش S؛ پله‌ها بر اساس from مرتب می‌شوند. */
export function tierCommission(sales: number, tiers: PayScheme["tiers"], method: TierMethod): Milli {
  const ts = [...tiers].sort((a, b) => a.from - b.from);
  if (!ts.length || sales <= 0) return 0n;
  if (method === "total") {
    const hit = [...ts].reverse().find((t) => sales >= t.from);
    return hit ? pctOf(sales, hit.ratePct) : 0n;
  }
  let total = 0n;
  ts.forEach((t, i) => {
    const upper = i + 1 < ts.length ? Math.min(sales, ts[i + 1].from) : sales;
    const portion = upper - t.from;
    if (portion > 0) total += pctOf(portion, t.ratePct);
  });
  return total;
}

/**
 * تسویهٔ ماهانهٔ یک نفر.
 * `dealMilli`: جمع کمیسیون توافق‌ها به تفکیک پرداخت‌کننده؛ `sales`: فروش پایهٔ ماه؛ `carryIn`: مانده منتقل‌شده از ماه قبل (منفی = بدهی).
 */
export function computeSettlement(input: { scheme: PayScheme; dealMilli: Partial<Record<Payer, Milli>>; sales: number; carryIn: Milli }): SettlementCalc {
  const { scheme, dealMilli, sales, carryIn } = input;
  const lines: SettlementLineOut[] = [];
  const warnings: string[] = [];
  const perDeal = scheme.mode === "salary" ? {} : dealMilli;
  for (const payer of ["triboon", "kousha"] as Payer[]) {
    const m = perDeal[payer] ?? 0n;
    if (m !== 0n) lines.push({ type: "commission", payer, milli: m, label: payer === "triboon" ? "کمیسیون تریبون" : "کمیسیون کوشا" });
  }
  const tier = tierCommission(sales, scheme.tiers, scheme.tierMethod);
  if (tier !== 0n) lines.push({ type: "tier_commission", payer: "triboon", milli: tier, label: "کمیسیون پلهٔ فروش" });

  const earned = lines.reduce((s, l) => s + l.milli, 0n);
  if (scheme.mode === "commission") {
    if (scheme.draw !== "none" && scheme.salary > 0) {
      const salary = toMilli(scheme.salary);
      const offset = earned < salary ? earned : salary;
      if (offset > 0n) lines.push({ type: "draw_offset", payer: null, milli: -offset, label: "کسر حقوق پیش‌پرداخت‌شده از کمیسیون" });
      const shortfall = salary - offset;
      if (shortfall > 0n) {
        if (scheme.draw === "recoverable") lines.push({ type: "carry_over_out", payer: null, milli: -shortfall, label: "کسری حقوق؛ از ماه بعد کسر می‌شود" });
        else warnings.push("کمیسیون از حقوق کمتر بود؛ کسری قابل بازیافت نیست.");
      }
    }
  } else {
    if (scheme.salary > 0) lines.push({ type: "salary", payer: null, milli: toMilli(scheme.salary), label: "حقوق ثابت" });
    if (scheme.floor > 0 && sales < scheme.floor) {
      if (scheme.belowFloor === "prorate" && scheme.salary > 0) {
        const cut = toMilli(scheme.salary) - (toMilli(scheme.salary) * BigInt(Math.max(0, sales))) / BigInt(scheme.floor);
        lines.push({ type: "salary_deduction", payer: null, milli: -cut, label: "کسر نسبی حقوق (فروش زیر کف)" });
      } else if (scheme.belowFloor !== "none") warnings.push("فروش زیر کف تعیین‌شده است.");
    }
  }
  if (carryIn !== 0n) lines.push({ type: "carry_over_in", payer: null, milli: carryIn, label: "انتقال از ماه قبل" });
  return { lines, warnings, sales, total: sumLines(lines) };
}

export type Rounding = "nearest" | "floor" | "ceil";
/** گرد کردن مبلغ نهایی تسویه به تومان صحیح (فقط همین‌جا گرد می‌شود). */
export function roundSettlement(total: Milli, mode: Rounding): number {
  const neg = total < 0n;
  const abs = neg ? -total : total;
  const rem = abs % 1000n;
  let q = abs / 1000n;
  // «پایین/بالا» نسبت به خود عدد علامت‌دار است، نه قدر مطلق
  const up = mode === "nearest" ? rem >= 500n : mode === "ceil" ? (!neg && rem > 0n) : (neg && rem > 0n);
  if (up) q += 1n;
  return Number(neg ? -q : q);
}
