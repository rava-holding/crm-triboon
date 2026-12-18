import { describe, expect, it } from "vitest";
import {
  applyRankedFreshYields,
  applySavedYields,
  attributeFreshDomains,
  complementCapForQuota,
  estimateAdaptiveCalls,
  initPhraseYields,
  pickNextGooglePagination,
  pickNextSupplementPhrase,
  effectivePreScoreCap,
  preScoreCap,
  significantShortage,
  supplementRoundCap,
  suggestedSupplementRounds,
} from "./adaptive";

/** عبارات job 64 (نیاز 251) — فقط برای ترتیب انتخاب، نه پیش‌بینی جست‌وجو */
const NEED_251 = [
  "گل مصنوعی عمده برای گل فروشی ها",
  "کارخانه تولید گل مصنوعی",
  "واردکننده گل مصنوعی عمده",
  "پخش گل مصنوعی به گل فروشی ها",
  "تامین گل مصنوعی برای هتل ها و مراکز تجاری",
  "طراحی و اجرای دکور با گل مصنوعی",
  "تولید گل مصنوعی سفارشی برای دکوراسیون",
];

describe("complementCapForQuota", () => {
  it("matches quota table", () => {
    expect(complementCapForQuota(10, 7)).toBe(2);
    expect(complementCapForQuota(15, 7)).toBe(3);
    expect(complementCapForQuota(30, 7)).toBe(5);
    expect(complementCapForQuota(50, 7)).toBe(8);
  });
});

describe("supplementRoundCap", () => {
  it("matches design caps", () => {
    expect(supplementRoundCap(10)).toBe(4);
    expect(supplementRoundCap(15)).toBe(5);
    expect(supplementRoundCap(30)).toBe(7);
    expect(supplementRoundCap(50)).toBe(8);
  });
});

describe("preScoreCap", () => {
  it("raises cap for large quotas", () => {
    expect(preScoreCap(10)).toBe(15);
    expect(preScoreCap(50)).toBe(60);
  });
});

describe("effectivePreScoreCap", () => {
  it("widens pre-score pool for moderate gap below hard cap", () => {
    const idle = effectivePreScoreCap(30, 0, 100, 0.28);
    const active = effectivePreScoreCap(30, 5, 100, 0.28);
    expect(active).toBe(23);
    expect(active).toBeLessThan(idle);
  });
});

describe("attributeFreshDomains", () => {
  it("assigns each domain once", () => {
    const shops = [
      { name: "a", domain: "a.ir", city: null, source: "ai:m", evidence: "", queries: ["کارخانه تولید گل مصنوعی"] },
      { name: "b", domain: "b.ir", city: null, source: "ai:m", evidence: "", queries: ["واردکننده گل مصنوعی عمده"] },
      { name: "a", domain: "a.ir", city: null, source: "ai:m", evidence: "", queries: ["طراحی و اجرای دکور با گل مصنوعی"] },
    ];
    const m = attributeFreshDomains(shops, new Set(), new Set());
    expect(m.get("کارخانه تولید گل مصنوعی")?.has("a.ir")).toBe(true);
    expect([...m.values()].flatMap((s) => [...s]).filter((d) => d === "a.ir")).toHaveLength(1);
  });
});

describe("pickNextSupplementPhrase priority", () => {
  it("uses remaining paths for a one-site gap, then stops without repeating checkpointed phrases", () => {
    const phrases = ["فروش گیفت کارت", "گیفت کارت اپل", "کارت اپل عمده", "کارت آیتونز", "گیفت کارت سازمانی", "تامین کارت اپل"];
    const yields = initPhraseYields(phrases, new Set(phrases));
    const tried = new Set(phrases.slice(0, 5));
    const next = pickNextSupplementPhrase(yields, tried, "goods", 1);
    expect(next?.phrase).toBe(phrases[5]);
    tried.add(next!.phrase);
    expect(pickNextSupplementPhrase(yields, tried, "goods", 1)).toBeNull();
  });

  it("prefers ephemeral untried over zero-yield main phrases", () => {
    const yields = initPhraseYields([...NEED_251, "واردکننده عمده صنعتی گل مصنوعی"], new Set(["واردکننده عمده صنعتی گل مصنوعی"]));
    for (const y of yields.values()) y.triedMain = true;
    yields.get("واردکننده عمده صنعتی گل مصنوعی")!.triedMain = false;
    const pick = pickNextSupplementPhrase(yields, new Set(), "goods", 9);
    expect(pick?.phrase).toBe("واردکننده عمده صنعتی گل مصنوعی");
    expect(pick?.reason).toMatch(/مکمل|امتحان/);
  });

  it("does not pick zero-yield first when high-yield retry exists", () => {
    const yields = initPhraseYields(NEED_251, new Set());
    for (const y of yields.values()) {
      y.triedMain = true;
      y.freshStorable = 0;
    }
    const high = yields.get("واردکننده گل مصنوعی عمده")!;
    high.freshStorable = 2;
    high.savedStorable = 1;
    const pick = pickNextSupplementPhrase(yields, new Set(), "goods", 5);
    expect(pick?.phrase).toBe("واردکننده گل مصنوعی عمده");
  });
});

describe("estimateAdaptiveCalls", () => {
  it("adds complement for re-discovery", () => {
    const e = estimateAdaptiveCalls(15, 7, 7);
    expect(e.complementCalls).toBe(1);
    expect(e.supplementAiCalls).toBeGreaterThanOrEqual(2);
  });

  it("skips complement estimate on tiny first run", () => {
    expect(estimateAdaptiveCalls(10, 0, 7).complementCalls).toBe(0);
    expect(estimateAdaptiveCalls(15, 0, 7).complementCalls).toBe(1);
  });
});

describe("significantShortage", () => {
  it("detects gap", () => {
    expect(significantShortage(4, 15)).toBe(true);
    expect(significantShortage(14, 15)).toBe(false);
  });
});

describe("suggestedSupplementRounds", () => {
  it("never exceeds hard cap", () => {
    expect(suggestedSupplementRounds(50, 40)).toBeLessThanOrEqual(8);
  });

  it("allows multiple rounds for tiny gap", () => {
    expect(suggestedSupplementRounds(30, 1)).toBe(3);
    expect(suggestedSupplementRounds(30, 2)).toBe(3);
  });
});

describe("applySavedYields", () => {
  it("increments savedStorable once per domain after insert", () => {
    const y = initPhraseYields(["q1", "q2"], new Set());
    applySavedYields([
      { raw: { domain: "a.ir", foundBy: [{ query: "q1" }] } },
      { raw: { domain: "a.ir", foundBy: [{ query: "q2" }] } },
    ], y);
    expect(y.get("q1")?.savedStorable).toBe(1);
    expect(y.get("q2")?.savedStorable).toBe(0);
  });
});

describe("applyRankedFreshYields", () => {
  it("ignores low-score unrelated fresh domains", () => {
    const y = initPhraseYields(["q1"], new Set());
    applyRankedFreshYields([
      { raw: { domain: "noise.ir", foundBy: [{ query: "q1" }] }, score: 20, excluded: false },
      { raw: { domain: "ok.ir", foundBy: [{ query: "q1" }] }, score: 70, excluded: false },
    ], y, 50);
    expect(y.get("q1")?.freshStorable).toBe(1);
  });

  it("counts only passing ranked domains once", () => {
    const y = initPhraseYields(["q1", "q2"], new Set());
    applyRankedFreshYields([
      { raw: { domain: "a.ir", foundBy: [{ query: "q1" }] }, score: 70, excluded: false },
      { raw: { domain: "a.ir", foundBy: [{ query: "q2" }] }, score: 80, excluded: false },
      { raw: { domain: "b.ir", foundBy: [{ query: "q1" }] }, score: 10, excluded: false },
    ], y, 50);
    expect(y.get("q1")?.freshStorable).toBe(1);
    expect(y.get("q2")?.freshStorable).toBe(0);
  });
});
it("prefers saved suppliers and moves past a dry page", () => {
  const m = initPhraseYields(["الف","ب"], new Set());
  Object.assign(m.get("الف")!, {triedMain:true, freshStorable:5});
  Object.assign(m.get("ب")!, {triedMain:true, freshStorable:2, savedStorable:2});
  expect(pickNextGooglePagination(m,new Set(),10)?.phrase).toBe("ب");
  expect(pickNextGooglePagination(m,new Set(),10,new Map([["ب",1]]))?.phrase).toBe("الف");
});

it("does not reissue the first page when known sites are filtered locally", () => {
  const q = "خرید میز و صندلی";
  const yields = initPhraseYields([q], new Set());
  Object.assign(yields.get(q)!, { triedMain: true, savedStorable: 3 });
  expect(pickNextSupplementPhrase(yields, new Set(), "goods", 5, false)).toBeNull();
  expect(pickNextGooglePagination(yields, new Set(), 5, new Map(), 4)?.page).toBe(2);
});
