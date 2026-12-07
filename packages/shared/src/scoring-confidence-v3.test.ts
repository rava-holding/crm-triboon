import { describe, expect, it } from "vitest";
import { ageDaysBetween, computeEvidenceFreshness, freshnessFactorFromAge } from "./scoring-confidence-v3";

describe("scoring confidence v3 freshness", () => {
  it("fresh analysis scores higher than stale", () => {
    const run = "2026-06-01T12:00:00.000Z";
    const fresh = computeEvidenceFreshness({ runAt: run, seoAnalysisAt: "2026-05-28T12:00:00.000Z" }, []);
    const stale = computeEvidenceFreshness({ runAt: run, seoAnalysisAt: "2026-01-01T12:00:00.000Z" }, []);
    expect(fresh).toBeGreaterThan(stale);
  });

  it("missing timestamp is not treated as fully fresh", () => {
    const f = freshnessFactorFromAge(null, 30);
    expect(f).toBeLessThan(1);
    expect(computeEvidenceFreshness({ runAt: "2026-06-01T12:00:00.000Z" }, [])).toBeLessThanOrEqual(0.55);
  });

  it("computedAt does not fake evidence date", () => {
    const age = ageDaysBetween(undefined, "2026-06-01T12:00:00.000Z");
    expect(age).toBeNull();
  });
});