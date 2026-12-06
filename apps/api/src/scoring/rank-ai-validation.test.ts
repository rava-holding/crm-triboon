import { describe, expect, it } from "vitest";
import { defaultScoringConfig, scoreCandidate } from "@triboon/shared";
import { applyDiscoveryScoreReply, type RawCandidate } from "./rank";

describe("applyDiscoveryScoreReply", () => {
  const batch: RawCandidate[] = [
    { name: "A", domain: "a.com", sources: ["ai"], rank: 0, evidence: [] },
    { name: "B", domain: "b.ir", sources: ["ai"], rank: 1, evidence: [] },
  ];

  it("رد criterion و id نامعتبر؛ کلمپ مقدار بیرون بازه", () => {
    const applied = applyDiscoveryScoreReply(batch, ["ai_relevance"], {
      items: [
        { id: 0, answers: { ai_relevance: { value: 1.4, note: "x" }, fake_crit: { value: 0.9 } } },
        { id: 9, answers: { ai_relevance: { value: 0.5 } } },
        { id: 1.2 as unknown as number, answers: { ai_relevance: { value: 0.8 } } },
      ],
    });
    expect(applied).toBe(1);
    expect(batch[0].external?.ai_relevance?.value).toBe(1);
    expect(batch[0].external?.fake_crit).toBeUndefined();
    expect(batch[1].external).toBeUndefined();
  });

  it("امتیاز نامطمئن زیر ۰٫۵ aiVouches را فعال نمی‌کند و requireProductMatch حذف می‌کند", () => {
    const cfg = defaultScoringConfig();
    const facts = {
      name: "صنعتی", domain: "binasanat.com", exactProduct: false, sameCategory: false,
      textMatch: 0, sources: ["ai:x"], searchedSources: 1,
      external: { ai_relevance: { value: 0.35, note: "نامشخص" } },
    };
    const r = scoreCandidate(cfg, facts);
    expect(r.excluded).toBe(true);
    expect(r.excludedReason).toMatch(/تطابق محصول/);
  });
});