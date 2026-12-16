import { describe, expect, it } from "vitest";
import {
  effectivePreScoreCap,
  pickNextGooglePagination,
  paginationPageKey,
  preScoreCap,
  STALE_YIELD_ROUNDS_BEFORE_STOP,
  initPhraseYields,
} from "./adaptive";
import { emptyDiscoveryRejectStats } from "@triboon/shared";
import { isSearchCreditExhaustedError } from "./websearch";

describe("phase5 effectivePreScoreCap", () => {
  it("scales with gap but stays within hard cap", () => {
    const hard = preScoreCap(30);
    expect(effectivePreScoreCap(30, 15, 80, 0.4)).toBeLessThanOrEqual(hard);
    expect(effectivePreScoreCap(30, 15, 80, 0.4)).toBeGreaterThan(15);
    expect(effectivePreScoreCap(30, 0, 50, 0.5)).toBe(hard);
  });

  it("never exceeds fresh pool", () => {
    expect(effectivePreScoreCap(30, 20, 8, null)).toBeLessThanOrEqual(8);
  });
});

describe("phase5 google pagination pick", () => {
  it("prefers high-yield phrase page 2 before low-yield", () => {
    const yields = initPhraseYields(["a", "b"], new Set());
    yields.get("a")!.triedMain = true;
    yields.get("b")!.triedMain = true;
    yields.get("a")!.freshStorable = 0;
    yields.get("b")!.freshStorable = 4;
    const pick = pickNextGooglePagination(yields, new Set(), 5);
    expect(pick?.phrase).toBe("b");
    expect(pick?.page).toBe(2);
  });

  it("skips consumed pages", () => {
    const yields = initPhraseYields(["q"], new Set());
    yields.get("q")!.triedMain = true;
    yields.get("q")!.savedStorable = 2;
    const tried = new Set([paginationPageKey("q", 2)]);
    const pick = pickNextGooglePagination(yields, tried, 3);
    expect(pick?.page).toBe(3);
  });

  it("returns null when gap is zero", () => {
    const yields = initPhraseYields(["q"], new Set());
    yields.get("q")!.triedMain = true;
    yields.get("q")!.savedStorable = 1;
    expect(pickNextGooglePagination(yields, new Set(), 0)).toBeNull();
  });
});

describe("phase5 telemetry helpers", () => {
  it("reject stats start at zero", () => {
    const r = emptyDiscoveryRejectStats();
    expect(Object.values(r).every((n) => n === 0)).toBe(true);
  });

  it("detects search credit exhaustion message", () => {
    expect(isSearchCreditExhaustedError(new Error("سقف اعتبار جست‌وجوی وب (۱۰) پر شده"))).toBe(true);
    expect(isSearchCreditExhaustedError(new Error("دیگر"))).toBe(false);
  });
});

describe("phase5 stale yield policy", () => {
  it("requires more than one stale round before stop constant", () => {
    expect(STALE_YIELD_ROUNDS_BEFORE_STOP).toBeGreaterThan(1);
  });
});
it("explores productive phrases through page 20, respects provider depth and retires dry paths", () => {
  const yields = initPhraseYields(["مبلمان اداری"], new Set());
  const y = [...yields.values()][0]!;
  y.triedMain = true;
  const pages = new Set(Array.from({ length: 18 }, (_, i) => paginationPageKey(y.phrase, i+2)));
  expect(pickNextGooglePagination(yields, pages, 1)?.page).toBe(20);
  expect(pickNextGooglePagination(yields, pages, 1, new Map(), 10)).toBeNull();
  expect(pickNextGooglePagination(yields, pages, 1, new Map([[y.phrase,3]]))).toBeNull();
  pages.add(paginationPageKey(y.phrase, 20));
  expect(pickNextGooglePagination(yields, pages, 1)).toBeNull();
});
