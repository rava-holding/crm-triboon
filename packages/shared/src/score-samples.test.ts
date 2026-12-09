import { describe, expect, it } from "vitest";
import { defaultScoringConfig, evalProductMatch, scoreCandidate, type CandidateFacts } from "./scoring";

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

const cfg = defaultScoringConfig();

const FACTS: Record<string, CandidateFacts> = {
  camera20: {
    name: "Camera Shop",
    domain: "camera20.com",
    textMatch: 1,
    external: { ai_relevance: { value: 0.97 } },
    sources: ["ai:x"],
    searchedSources: 1,
  },
  binasanat: {
    name: "Industry",
    domain: "binasanat.com",
    textMatch: 1,
    external: { ai_relevance: { value: 0.74 } },
    sources: ["ai:x"],
    searchedSources: 1,
  },
  pixel: {
    name: "پیکسل",
    domain: "pixel.ir",
    sameGroup: true,
    textMatch: 0.95,
    external: { ai_relevance: { value: 0.99 } },
    sources: ["ai:x"],
    searchedSources: 1,
  },
  pardispcp: {
    name: "پاردیس",
    domain: "pardispcp.com",
    textMatch: 1,
    external: { ai_relevance: { value: 0.9, note: "فروشگاه مبل" } },
    sources: ["web"],
    searchedSources: 1,
  },
  parscanon: {
    name: "Parscan",
    domain: "parscanon.com",
    textMatch: 1,
    external: { ai_relevance: { value: 0.76 } },
    sources: ["web"],
    searchedSources: 1,
  },
};

/** تطابق محصول روی `main` قبل از سقف هوشمند. */
function legacyProductValue(f: CandidateFacts): number | null {
  if (f.exactProduct) return 1;
  if (f.sameCategory) return 0.6;
  if (f.sameGroup) return 0.3;
  if (f.exactProduct === false || f.sameCategory === false) {
    return f.textMatch != null && f.textMatch > 0 ? clamp01(f.textMatch) : 0;
  }
  if (f.textMatch != null) return clamp01(f.textMatch);
  return null;
}

/** امتیاز با همان وزن‌ها و اعتماد؛ فقط مقدار product_match قدیمی جایگزین می‌شود. */
function legacyFinalScore(f: CandidateFacts): number {
  const after = scoreCandidate(cfg, f);
  const pm = legacyProductValue(f);
  if (pm == null) return after.score;
  const breakdown = after.breakdown.map((b) => (b.kind === "product_match" ? { ...b, value: pm } : b));
  let weighted = 0;
  let total = 0;
  for (const b of breakdown) {
    if (b.mode !== "bonus" || b.skipped) continue;
    const c = cfg.criteria.find((x) => x.id === b.id)!;
    const eff = b.value ?? c.unknownAs;
    weighted += c.weight * eff;
    total += c.weight;
  }
  const base = total > 0 ? (weighted / total) * 100 : 0;
  return Math.max(0, Math.min(100, Math.round(base * (after.confidence ?? 1))));
}

describe("score samples report", () => {
  it("exports before/after table for release report", () => {
    const keys = ["camera20", "binasanat", "pixel", "pardispcp", "parscanon"] as const;
    const rows = keys.map((k) => {
      const f = FACTS[k];
      return {
        sample: k,
        productMatch: evalProductMatch(f).value,
        before: legacyFinalScore(f),
        after: scoreCandidate(cfg, f).score,
      };
    });
    const camera = rows.find((r) => r.sample === "camera20")!;
    const industrial = rows.find((r) => r.sample === "binasanat")!;
    expect(camera.after).toBeGreaterThan(industrial.after + 15);
    expect((camera.productMatch ?? 0) - (industrial.productMatch ?? 0)).toBeGreaterThan(0.2);
    expect(rows).toMatchInlineSnapshot(`
      [
        {
          "after": 94,
          "before": 99,
          "productMatch": 0.92,
          "sample": "camera20",
        },
        {
          "after": 70,
          "before": 90,
          "productMatch": 0.6788,
          "sample": "binasanat",
        },
        {
          "after": 95,
          "before": 57,
          "productMatch": 0.92,
          "sample": "pixel",
        },
        {
          "after": 87,
          "before": 96,
          "productMatch": 0.85,
          "sample": "pardispcp",
        },
        {
          "after": 72,
          "before": 91,
          "productMatch": 0.6912,
          "sample": "parscanon",
        },
      ]
    `);
  });

  it("exact product still full match", () => {
    expect(
      evalProductMatch({
        name: "x",
        domain: "x.ir",
        exactProduct: true,
        textMatch: 0.2,
        external: { ai_relevance: { value: 0.4 } },
      }).value,
    ).toBe(1);
  });
});