import { describe, expect, it } from "vitest";
import { buildNeed } from "./need";
import { formatBudgetCapForAi, formatDeliveryDeadlineForAi, packNeedForAi, splitDescriptionText } from "./need-pack";
import { readJobNeedSnapshot } from "./need-snapshot";
import type { DiscoveryJob } from "../discovery/queue";

describe("need context regressions (unit)", () => {
  it("فیلدهای فرم (مقدار، بودجه، مهلت) در essentials نه preferences", () => {
    const n = buildNeed("کاغذ A4", null, [], null, false, [], [], {
      kind: "goods",
      purposeKey: "internal_need",
      purposeLabel: null,
      quantity: "۵۰ بسته",
      estimatedValueRial: 1_200_000_000,
      dueDate: "2026-08-15",
      referenceLinks: [],
      attachmentCount: 0,
    });
    const p = packNeedForAi(n) as {
      essentials: { requiredQuantity?: string; budgetCap?: string; deliveryDeadline?: string };
      preferences?: { quantity?: string; budgetEstimate?: string; deliveryBy?: string };
    };
    expect(p.essentials.requiredQuantity).toContain("۵۰");
    expect(p.essentials.budgetCap).toMatch(/تومان/);
    expect(p.essentials.budgetCap).toMatch(/ریال در سامانه/);
    expect(p.essentials.deliveryDeadline).toMatch(/شمسی/);
    expect(p.preferences?.quantity).toBeUndefined();
    expect(p.preferences?.budgetEstimate).toBeUndefined();
    expect(p.preferences?.deliveryBy).toBeUndefined();
  });

  it("برند/مدل/منطقهٔ صریح از خطوط الزام", () => {
    const desc = "برند: SAMSUNG\nمدل: 990 Pro\nمنطقه: تهران";
    const n = buildNeed("SSD", desc, [], null, false, [], []);
    const p = packNeedForAi(n) as {
      essentials: { brandRequirement?: string; modelRequirement?: string; regionRequirement?: string };
    };
    expect(p.essentials.brandRequirement).toMatch(/SAMSUNG/);
    expect(p.essentials.modelRequirement).toMatch(/990/);
    expect(p.essentials.regionRequirement).toMatch(/تهران/);
  });

  it("لینک مرجع فقط host — بدون URL کامل", () => {
    const n = buildNeed("تست", null, [], null, false, [], [], {
      kind: null,
      purposeKey: "unknown",
      purposeLabel: null,
      quantity: null,
      estimatedValueRial: null,
      dueDate: null,
      referenceLinks: [{ title: "نمونه", host: "secret.vendor.ir" }],
      attachmentCount: 0,
    });
    const json = JSON.stringify(packNeedForAi(n));
    expect(json).not.toMatch(/https?:\/\//);
    expect(json).toContain("secret.vendor.ir");
  });

  it("readJobNeedSnapshot برای job بدون snapshot برمی‌گرداند null", () => {
    const job = { id: 1, checkpoint: { internals: [] } } as unknown as DiscoveryJob;
    expect(readJobNeedSnapshot(job)).toBeNull();
  });

  it("تبدیل بودجه: ۴۵ میلیارد ریال ≈ ۴٫۵ میلیارد تومان", () => {
    expect(formatBudgetCapForAi(45_000_000_000)).toMatch(/۴٬۵۰۰٬۰۰۰٬۰۰۰/);
  });

  it("تاریخ میلادی DB به شمسی برای مدل", () => {
    const s = formatDeliveryDeadlineForAi("2026-03-21");
    expect(s).toMatch(/1405\/01\/01/);
    expect(s).toMatch(/2026-03-21/);
  });

  it("توضیح بلند: الزام خط آخر حفظ می‌شود", () => {
    const filler = "خنثی. ".repeat(60);
    const s = splitDescriptionText(`${filler}\nفقط مدل Grundfos`);
    expect(s.constraintLines.some((l) => /Grundfos|فقط مدل/.test(l))).toBe(true);
  });
});