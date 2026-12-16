import { describe, expect, it } from "vitest";
import { compareDiscoveryListItems, hasDiscoveryNeedEvidence, isDiscoveryCrmCard } from "./discovery-display";

describe("hasDiscoveryNeedEvidence", () => {
  it("accepts positive score and pending enrich", () => {
    expect(hasDiscoveryNeedEvidence({ score: 42 })).toBe(true);
    expect(hasDiscoveryNeedEvidence({ score: 0, profile: { status: "pending" } })).toBe(true);
  });

  it("uses breakdown product_match and points, not aiReason", () => {
    expect(hasDiscoveryNeedEvidence({
      score: 0,
      breakdown: [{ id: "pm", kind: "product_match", label: "محصول", mode: "bonus", weight: 40, value: 0.6, points: 24, note: "" }],
    })).toBe(true);
    expect(hasDiscoveryNeedEvidence({
      score: 0,
      breakdown: [{ id: "pm", kind: "product_match", label: "محصول", mode: "bonus", weight: 40, value: 0, points: 0, note: "" }],
    })).toBe(false);
  });

  it("rejects zero score without structured signals", () => {
    expect(hasDiscoveryNeedEvidence({ score: 0, breakdown: [] })).toBe(false);
  });
});

describe("isDiscoveryCrmCard", () => {
  it("matches internal rows, history origin, and existing suppliers", () => {
    expect(isDiscoveryCrmCard({ kind: "internal" })).toBe(true);
    expect(isDiscoveryCrmCard({ kind: "web", origin: "internal" })).toBe(true);
    expect(isDiscoveryCrmCard({ kind: "web", existingSupplier: true })).toBe(true);
    expect(isDiscoveryCrmCard({ kind: "web", origin: "this_run_web" })).toBe(false);
  });
});

describe("compareDiscoveryListItems", () => {
  it("orders fresh before prior before internal, then by score", () => {
    const fresh = { kind: "web" as const, score: 10, origin: "this_run_web" as const };
    const prior = { kind: "web" as const, score: 99, origin: "prior_run" as const };
    const internal = { kind: "web" as const, score: 50, origin: "internal" as const };
    expect(compareDiscoveryListItems(fresh, prior)).toBeLessThan(0);
    expect(compareDiscoveryListItems(prior, internal)).toBeLessThan(0);
    expect(compareDiscoveryListItems({ ...fresh, score: 80 }, { ...fresh, score: 20 })).toBeLessThan(0);
  });
});