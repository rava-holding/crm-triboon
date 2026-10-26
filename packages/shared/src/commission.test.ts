import { describe, expect, it } from "vitest";
import {
  DEFAULT_SCHEME, computeSettlement, decimalToMilli, evaluateDeal, milliToDecimal, pctOf, roundSettlement, sumLines, tierCommission, toMilli,
  type CommissionRule, type DealFacts, type PayScheme,
} from "./commission";

/** قواعد seed از شیت هادی: دارایی ۳٫۵٪، از لیست ۲٪، نقد/سایر ۰٪، تحویل‌گیرنده کوشا ۰٪ */
const TRIBOON_RULES: CommissionRule[] = [
  { priority: 1, label: "تحویل‌گیرنده کوشا", conditions: { recipientOrgs: ["kousha"] }, ratePct: "0", fixedAmount: null },
  { priority: 2, label: "خارج از لیست/نقد", conditions: { kinds: ["cash_received", "other", "yektanet_panel"] }, ratePct: "0", fixedAmount: null },
  { priority: 3, label: "دارایی از لیست", conditions: { kinds: ["list_media"], isAsset: true }, ratePct: "3.5", fixedAmount: null },
  { priority: 4, label: "از لیست", conditions: { kinds: ["list_media"] }, ratePct: "2", fixedAmount: null },
];
const deal = (over: Partial<DealFacts>): DealFacts => ({ specialistId: "u1", isAsset: false, recipientOrg: "triboon", resold: false, lines: [{ kind: "list_media", amount: 1_000_000 }], ...over });

describe("milli arithmetic", () => {
  it("keeps fractional tomans exact", () => {
    expect(pctOf(4_848_740, "2")).toBe(96_974_800n);
    expect(milliToDecimal(pctOf(4_848_740, "2"))).toBe("96974.800");
    expect(decimalToMilli("876611.200")).toBe(876_611_200n);
    expect(decimalToMilli("-1.5")).toBe(-1500n);
    expect(milliToDecimal(-1500n)).toBe("-1.500");
  });
  it("rounds only the final settlement", () => {
    expect(roundSettlement(1_234_500n, "nearest")).toBe(1235);
    expect(roundSettlement(1_234_499n, "nearest")).toBe(1234);
    expect(roundSettlement(1_234_001n, "ceil")).toBe(1235);
    expect(roundSettlement(1_234_999n, "floor")).toBe(1234);
    expect(roundSettlement(-1_234_001n, "floor")).toBe(-1235);
    expect(roundSettlement(-1_234_001n, "ceil")).toBe(-1234);
  });
});

describe("rule evaluation", () => {
  it("uses the first matching rule per line", () => {
    expect(evaluateDeal(TRIBOON_RULES, deal({})).suggested).toBe(toMilli(20_000));
    expect(evaluateDeal(TRIBOON_RULES, deal({ isAsset: true })).suggested).toBe(toMilli(35_000));
    expect(evaluateDeal(TRIBOON_RULES, deal({ recipientOrg: "kousha" })).suggested).toBe(0n);
  });
  it("treats each line type separately", () => {
    const r = evaluateDeal(TRIBOON_RULES, deal({ lines: [{ kind: "list_media", amount: 4_848_740 }, { kind: "cash_received", amount: 12_000_000 }] }));
    expect(r.base).toBe(16_848_740);
    expect(r.suggested).toBe(96_974_800n);
    expect(r.lines[1].ruleLabel).toBe("خارج از لیست/نقد");
  });
  it("supports fixed amounts, ranges and specialist conditions, and no match means zero", () => {
    const rules: CommissionRule[] = [
      { priority: 1, label: "بزرگ", conditions: { minAmount: 100_000_000 }, ratePct: null, fixedAmount: 500_000 },
      { priority: 2, label: "فقط سارا", conditions: { specialistIds: ["sara"] }, ratePct: "1", fixedAmount: null },
    ];
    expect(evaluateDeal(rules, deal({ lines: [{ kind: "list_media", amount: 200_000_000 }] })).suggested).toBe(toMilli(500_000));
    expect(evaluateDeal(rules, deal({ specialistId: "sara" })).suggested).toBe(toMilli(10_000));
    expect(evaluateDeal(rules, deal({})).suggested).toBe(0n);
  });
});

const SALARY_TIERS = [{ from: 1_200_000_000, ratePct: "0.5" }, { from: 1_400_000_000, ratePct: "1" }, { from: 1_600_000_000, ratePct: "1.5" }, { from: 2_000_000_000, ratePct: "2" }];
const B = 1_000_000_000;

describe("tier commission", () => {
  it("total (retroactive) applies the reached tier rate to all sales", () => {
    expect(tierCommission(1.1 * B, SALARY_TIERS, "total")).toBe(0n);
    expect(tierCommission(1.2 * B, SALARY_TIERS, "total")).toBe(toMilli(6_000_000));
    expect(tierCommission(1.5 * B, SALARY_TIERS, "total")).toBe(toMilli(15_000_000));
    expect(tierCommission(2 * B, SALARY_TIERS, "total")).toBe(toMilli(40_000_000));
  });
  it("marginal applies each rate only to the slice inside its band", () => {
    expect(tierCommission(1.1 * B, SALARY_TIERS, "marginal")).toBe(0n);
    expect(tierCommission(1.3 * B, SALARY_TIERS, "marginal")).toBe(toMilli(500_000));
    expect(tierCommission(1.5 * B, SALARY_TIERS, "marginal")).toBe(toMilli(1_000_000 + 1_000_000));
    expect(tierCommission(2.2 * B, SALARY_TIERS, "marginal")).toBe(toMilli(1_000_000 + 2_000_000 + 6_000_000 + 4_000_000));
  });
});

describe("settlement", () => {
  const salaryScheme: PayScheme = { ...DEFAULT_SCHEME, mode: "salary", salary: 30_000_000, floor: B, belowFloor: "prorate", tiers: SALARY_TIERS };
  it("pays salary and tier commission, prorating salary below the floor", () => {
    const ok = computeSettlement({ scheme: salaryScheme, dealMilli: {}, sales: 1.4 * B, carryIn: 0n });
    expect(ok.lines.map((l) => l.type)).toEqual(["tier_commission", "salary"]);
    expect(ok.total).toBe(toMilli(14_000_000 + 30_000_000));
    const low = computeSettlement({ scheme: salaryScheme, dealMilli: {}, sales: 0.5 * B, carryIn: 0n });
    expect(low.lines.find((l) => l.type === "salary_deduction")?.milli).toBe(toMilli(-15_000_000));
    expect(low.total).toBe(toMilli(15_000_000));
    const warnOnly = computeSettlement({ scheme: { ...salaryScheme, belowFloor: "warn" }, dealMilli: {}, sales: 0.5 * B, carryIn: 0n });
    expect(warnOnly.warnings).toHaveLength(1);
    expect(warnOnly.total).toBe(toMilli(30_000_000));
  });
  it("offsets salary against commission (draw) and carries a recoverable shortfall", () => {
    const base: PayScheme = { ...DEFAULT_SCHEME, mode: "commission", salary: 10_000_000, draw: "recoverable" };
    const high = computeSettlement({ scheme: base, dealMilli: { triboon: toMilli(14_000_000) }, sales: 0, carryIn: 0n });
    expect(high.total).toBe(toMilli(4_000_000));
    const low = computeSettlement({ scheme: base, dealMilli: { triboon: toMilli(4_000_000) }, sales: 0, carryIn: 0n });
    expect(low.total).toBe(0n);
    expect(low.lines.find((l) => l.type === "carry_over_out")?.milli).toBe(toMilli(-6_000_000));
    // مانده منتقل‌شده ماه بعد کسر می‌شود
    const next = computeSettlement({ scheme: base, dealMilli: { triboon: toMilli(15_000_000) }, sales: 0, carryIn: toMilli(-6_000_000) });
    expect(next.total).toBe(toMilli(15_000_000 - 10_000_000 - 6_000_000));
    const nonRec = computeSettlement({ scheme: { ...base, draw: "non_recoverable" }, dealMilli: { triboon: toMilli(4_000_000) }, sales: 0, carryIn: 0n });
    expect(nonRec.lines.some((l) => l.type === "carry_over_out")).toBe(false);
    expect(nonRec.warnings).toHaveLength(1);
  });
  it("keeps payer-specific commission lines and a manual ledger sums like Kousha's sheet", () => {
    const calc = computeSettlement({ scheme: DEFAULT_SCHEME, dealMilli: { triboon: toMilli(10_718_290), kousha: toMilli(13_744_430) }, sales: 0, carryIn: 0n });
    expect(calc.total).toBe(toMilli(24_462_720));
    // دفتر ± (شیت کوشا): بازپرداخت و حق مدیریت‌ها مثبت، کسر حقوق و بدهی منفی
    const ledger = [3_169_410, 13_744_430, 1_650_460, -25_000_000, -10_502_500].map((n) => ({ type: "adjustment" as const, milli: toMilli(n) }));
    expect(sumLines(ledger)).toBe(toMilli(-16_938_200));
  });
});
