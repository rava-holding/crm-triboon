import { describe, expect, it } from "vitest";
import { discoveryScoreSystem } from "./discovery-score-prompt";

describe("discovery_score prompt (phase 4)", () => {
  it("بی‌طرفانه و مستقل از batch؛ بدون دلیل مصنوعی مثبت", () => {
    expect(discoveryScoreSystem).toMatch(/rate Iranian online stores/i);
    expect(discoveryScoreSystem).toMatch(/on its own against the user need/i);
    expect(discoveryScoreSystem).not.toMatch(/compare the stores of this batch/i);
    expect(discoveryScoreSystem).not.toMatch(/positive reason/i);
    expect(discoveryScoreSystem).not.toMatch(/Write the note as/i);
  });

  it("تفکیک تطابق، محصول مشابه، و نبود شواهد", () => {
    expect(discoveryScoreSystem).toMatch(/similar but wrong product family/i);
    expect(discoveryScoreSystem).toMatch(/insufficient evidence/i);
    expect(discoveryScoreSystem).toMatch(/untrusted/i);
    expect(discoveryScoreSystem).not.toMatch(/NEVER lower a score or write that an item is "not seen"/i);
  });

  it("حجم پرامپت بی‌رویه بزرگ نشود (نسبت به فاز ۳)", () => {
    const baseline = 1696;
    expect(discoveryScoreSystem.length).toBeLessThan(baseline * 1.45);
    expect(discoveryScoreSystem.length).toBeGreaterThan(baseline * 0.85);
  });
});