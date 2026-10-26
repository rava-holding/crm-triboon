import { describe, expect, it } from "vitest";
import { evaluateDeal, milliToNumber, toMilli, type DealFacts } from "@triboon/shared";
import { DEFAULT_RULES } from "./defaults";
import fixture from "./fixtures/legacy-sheet-deals.json";

/** ردیف‌های واقعی شیت‌های هادی/ایلیا (بدون نام تأمین‌کننده)؛ مرجع تطبیق موتور با اکسل. */
type Row = { n: number; isAsset: boolean; recipientOrg: string | null; resold: boolean; lines: DealFacts["lines"]; legacyTriboon: number | null; legacyKousha: number | null };
const rows = fixture as unknown as Row[];
const facts = (r: Row): DealFacts => ({ specialistId: null, isAsset: r.isAsset, recipientOrg: r.recipientOrg, resold: r.resold, lines: r.lines });

describe("default rules vs the legacy sheets", () => {
  it("reproduces the Triboon column row by row except the rows that need a manual override", () => {
    const mismatches = rows.filter((r) => evaluateDeal(DEFAULT_RULES.triboon, facts(r)).suggested !== toMilli(r.legacyTriboon ?? 0));
    // سه ردیف کفش/کتونی (تخفینو و سفیر اسپرت) در اکسل ۰ ثبت شده‌اند؛ قاعدهٔ داده‌محور برایشان وجود ندارد
    expect(mismatches.map((r) => r.n).length).toBe(3);
    expect(mismatches.every((r) => (r.legacyTriboon ?? 0) === 0)).toBe(true);
  });
  it("with overrides the Triboon total is exactly the sheet total (10,718,290)", () => {
    const total = rows.reduce((s, r) => {
      const suggested = evaluateDeal(DEFAULT_RULES.triboon, facts(r)).suggested;
      const legacy = toMilli(r.legacyTriboon ?? 0);
      return s + (suggested === legacy ? suggested : legacy);
    }, 0n);
    expect(milliToNumber(total)).toBe(10_718_290);
  });
  it("keeps fractional tomans exact, e.g. 96,974.8", () => {
    const fractional = rows.filter((r) => (r.legacyTriboon ?? 0) % 1 !== 0);
    expect(fractional.length).toBeGreaterThan(0);
    for (const r of fractional) expect(evaluateDeal(DEFAULT_RULES.triboon, facts(r)).suggested).toBe(toMilli(r.legacyTriboon!));
  });
  it("the Kousha column has no inferable rule, so every non-zero row needs an override", () => {
    const nonZero = rows.filter((r) => (r.legacyKousha ?? 0) > 0);
    expect(nonZero.length).toBeGreaterThan(5);
    expect(rows.reduce((s, r) => s + (r.legacyKousha ?? 0), 0)).toBe(15_349_080); // هادی ۱۳٬۷۴۴٬۴۳۰ + ایلیا ۱٬۶۰۴٬۶۵۰
    expect(rows.every((r) => evaluateDeal(DEFAULT_RULES.kousha, facts(r)).suggested === 0n)).toBe(true);
  });
});
