import { describe, expect, it } from "vitest";
import {
  AI_RELEVANCE_VOUCH_MIN,
  allSpecificTokensInText,
  computeProductNameMatch,
  passesProductRelevanceGate,
  PRODUCT_TEXT_NEAR_MIN,
  specificTokensFromPhrase,
} from "./product-relevance-gate";
import { defaultScoringConfig, scoreCandidate, textMatchScore, type CandidateFacts } from "./scoring";

const cfg = defaultScoringConfig();
const groups = (title: string, products: string[] = [], queries: string[] = []) => {
  const g: string[][] = [];
  if (title.trim()) g.push([title]);
  for (const p of products) g.push([p]);
  for (const q of queries) if (q.trim()) g.push([q]);
  return g;
};

const internal = (over: Partial<CandidateFacts>): CandidateFacts => ({
  name: "فروشنده", domain: "x.ir", calls: 10, answered: 8, deals: 2, partner: true, ...over,
});

describe("specificTokensFromPhrase (Persian)", () => {
  it("نرمال‌سازی ی/ك و نیم‌فاصله", () => {
    expect(specificTokensFromPhrase("كولر آبی")).toEqual(expect.arrayContaining(["کولر", "آبی"]));
  });

  it("«برقی» عمومی است و برای کولر آبی اجباری نیست", () => {
    const t = specificTokensFromPhrase("کولر آبی");
    expect(t).toContain("کولر");
    expect(t).toContain("آبی");
    expect(t).not.toContain("برقی");
  });
});

describe("computeProductNameMatch", () => {
  const cooler = groups("کولر آبی", ["کولر آبی"]);

  it("کولر آبی سلولزی پذیرفته می‌شود", () => {
    expect(computeProductNameMatch(cooler, ["کولر آبی سلولزی"])).toBe(true);
  });

  it("کولر گازی رد می‌شود", () => {
    expect(computeProductNameMatch(cooler, ["کولر گازی"])).toBe(false);
  });

  it("اسپرسوساز رد می‌شود", () => {
    expect(computeProductNameMatch(cooler, ["اسپرسوساز"])).toBe(false);
  });
});

describe("passesProductRelevanceGate / scoreCandidate", () => {
  it("محصول دقیق: پذیرفته", () => {
    const f = internal({ exactProduct: true, sameCategory: true });
    expect(passesProductRelevanceGate(cfg, f)).toBe(true);
    expect(scoreCandidate(cfg, f).excluded).toBe(false);
  });

  it("تطابق نام کامل واژه‌های خاص: پذیرفته", () => {
    const f = internal({ exactProduct: false, sameCategory: false, productNameMatch: true });
    expect(scoreCandidate(cfg, f).excluded).toBe(false);
  });

  it("فقط هم‌دسته: رد", () => {
    const f = internal({ exactProduct: false, sameCategory: true, sameGroup: true, textMatch: 0, productNameMatch: false });
    expect(scoreCandidate(cfg, f).excluded).toBe(true);
  });

  it("فقط هم‌گروه: رد", () => {
    const f = internal({ exactProduct: false, sameCategory: false, sameGroup: true, textMatch: 0, productNameMatch: false });
    expect(scoreCandidate(cfg, f).excluded).toBe(true);
  });

  it("شباهت متنی ضعیف: رد", () => {
    const f = internal({ exactProduct: false, sameCategory: false, textMatch: 0.2, productNameMatch: false });
    expect(scoreCandidate(cfg, f).excluded).toBe(true);
  });

  it("شباهت متنی از واژهٔ عمومی دسته (برقی): رد", () => {
    const f = internal({
      exactProduct: false, sameCategory: false, productNameMatch: false,
      textMatch: 0, contextText: "فروش لوازم برقی",
    });
    expect(scoreCandidate(cfg, f).excluded).toBe(true);
  });

  it("مدل ۰٫۴۹ کافی نیست", () => {
    const f = internal({
      exactProduct: false, sameCategory: false, textMatch: 0, productNameMatch: false,
      external: { ai_relevance: { value: AI_RELEVANCE_VOUCH_MIN - 0.01 } },
    });
    expect(scoreCandidate(cfg, f).excluded).toBe(true);
  });

  it("مدل ۰٫۵ پذیرفته می‌شود", () => {
    const f = internal({
      exactProduct: false, sameCategory: false, textMatch: 0, productNameMatch: false,
      external: { ai_relevance: { value: AI_RELEVANCE_VOUCH_MIN } },
    });
    expect(scoreCandidate(cfg, f).excluded).toBe(false);
  });

  it("فروشنده وب بدون کاتالوگ با مدل ۰٫۵: حفظ", () => {
    const f: CandidateFacts = {
      name: "فروشگاه", domain: "shop.ir", sources: ["ai:x"], searchedSources: 2, textMatch: 0,
      external: { ai_relevance: { value: 0.5 } },
    };
    expect(scoreCandidate(cfg, f).excluded).toBe(false);
  });

  it("کشف هوشمند: ai روشن و بدون پاسخ مدل از گیت رد می‌شود", () => {
    const smartCfg = {
      ...cfg,
      discoveryRun: { analysisMode: "smart" as const },
    };
    const f: CandidateFacts = { name: "فروشگاه", domain: "s.ir", sources: ["google"], searchedSources: 2, evidenceTextMatch: 0.7 };
    expect(passesProductRelevanceGate(smartCfg, f)).toBe(false);
  });

  it("فروشنده وب بدون کاتالوگ و بدون مدل: مانند قبل حذف نمی‌شود", () => {
    const f: CandidateFacts = { name: "فروشگاه", domain: "s.ir", sources: ["google"], searchedSources: 2 };
    expect(scoreCandidate(cfg, f).excluded).toBe(false);
  });

  it("فروشنده وب بدون کاتالوگ: امتیاز صفر صریح مدل رد می‌شود", () => {
    const f: CandidateFacts = {
      name: "فروشگاه", domain: "z.ir", sources: ["ai:x"], searchedSources: 2,
      external: { ai_relevance: { value: 0 } },
    };
    expect(scoreCandidate(cfg, f).excluded).toBe(true);
  });

  it("evidenceTextMatch ۰٫۵۹ رد و ۰٫۶۰ پذیرش (مسیر ساختاری داخلی)", () => {
    const base = internal({
      exactProduct: false, sameCategory: false, sameGroup: true,
      textMatch: 0, productNameMatch: false,
    });
    expect(scoreCandidate(cfg, { ...base, evidenceTextMatch: 0.59 }).excluded).toBe(true);
    expect(scoreCandidate(cfg, { ...base, evidenceTextMatch: PRODUCT_TEXT_NEAR_MIN }).excluded).toBe(false);
  });

  const cfgAiOff = {
    ...cfg,
    criteria: cfg.criteria.map((c) => (c.kind === "ai" ? { ...c, enabled: false } : c)),
  };

  it("معیار ai خاموش: امتیاز ذخیره‌شده نه رد اجباری است نه ووچر دروازه", () => {
    const low: CandidateFacts = {
      name: "فروشگاه", domain: "w.ir", sources: ["ai:x"], searchedSources: 2,
      external: { ai_relevance: { value: 0.2 } },
    };
    const high: CandidateFacts = {
      name: "فروشگاه", domain: "w2.ir", sources: ["ai:x"], searchedSources: 2,
      external: { ai_relevance: { value: 0.95 } },
    };
    expect(passesProductRelevanceGate(cfgAiOff, low)).toBe(true);
    expect(passesProductRelevanceGate(cfgAiOff, high)).toBe(true);
    expect(scoreCandidate(cfgAiOff, low).excluded).toBe(false);
  });

  it("سابقه توافق بدون تطابق محصول نجات نمی‌دهد", () => {
    const f = internal({ exactProduct: false, sameCategory: false, deals: 5, calls: 50, answered: 40, textMatch: 0, productNameMatch: false });
    expect(scoreCandidate(cfg, f).excluded).toBe(true);
  });
});

describe("fixtures from audit (independent of DB ids 258/69)", () => {
  const ductGroups = groups("داکت اسپلیت 36000 گرین", ["کولر گازی"], ["داکت اسپلیت گرین"]);

  it("ashpazoon برای داکت: فقط هم‌دسته کافی نیست", () => {
    const f = internal({
      exactProduct: false, sameCategory: true, sameGroup: true,
      evidence: ["آبمیوه‌گیری", "لوازم خانگی"],
      productNameMatch: computeProductNameMatch(ductGroups, ["آبمیوه‌گیری", "لوازم خانگی"]),
      textMatch: 1,
      evidenceTextMatch: 0,
      external: { ai_relevance: { value: 0.45 } },
    });
    expect(f.productNameMatch).toBe(false);
    expect(scoreCandidate(cfg, f).excluded).toBe(true);
  });

  it("irancoffe برای لوازم تحریر: حذف", () => {
    const statGroups = groups("لوازم تحریر", ["لوازم تحریر"], ["خودکار", "دفترچه"]);
    const f = internal({
      exactProduct: false, sameCategory: false,
      evidence: ["اسپرسوساز", "قهوه"],
      productNameMatch: computeProductNameMatch(statGroups, ["اسپرسوساز", "قهوه"]),
      textMatch: 0,
      external: { ai_relevance: { value: 0.05 } },
    });
    expect(scoreCandidate(cfg, f).excluded).toBe(true);
  });
});

describe("allSpecificTokensInText", () => {
  it("واژه کامل نه زیررشتهٔ تصادفی در توکن جدا", () => {
    expect(allSpecificTokensInText("کولر آبی سلولزی", ["کولر", "آبی"])).toBe(true);
    expect(allSpecificTokensInText("کولر گازی", ["کولر", "آبی"])).toBe(false);
  });
});

describe("evidenceTextMatch partial tokens (documented)", () => {
  it("۲ از ۳ واژه خاص ≈۰٫۶۷ ≥ آستانه ۰٫۶ — ممکن است FP تئوری بدهد؛ آستانه عمداً دست نخورده", () => {
    const ratio = textMatchScore("کولر آبی سلولزی", "کولر آبی");
    expect(ratio).toBeCloseTo(2 / 3, 2);
    expect(ratio).toBeGreaterThanOrEqual(PRODUCT_TEXT_NEAR_MIN);
    const f = internal({
      exactProduct: false, sameCategory: false, sameGroup: true,
      evidenceTextMatch: ratio, textMatch: 0, productNameMatch: false,
    });
    expect(passesProductRelevanceGate(cfg, f)).toBe(true);
  });
});