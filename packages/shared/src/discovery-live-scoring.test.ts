import { describe, expect, it } from "vitest";
import {
  DEFAULT_DISCOVERY_LIVE_GROUP_SCALES,
  computeDiscoveryLiveNeedFitScore,
  discoveryLiveScoreReason,
} from "./discovery-live-scoring";
import { defaultScoringConfig, scoreCandidate, type CandidateFacts } from "./scoring";

const facts: CandidateFacts = {
  name: "ایرانیان‌پک",
  domain: "iranianpack.com",
  exactProduct: true,
  sameCategory: true,
  textMatch: 0.8,
  productNameMatch: true,
  calls: 10,
  answered: 8,
  deals: 1,
  partner: false,
  searchedSources: 2,
  sources: ["google"],
  rank: 3,
};

describe("discovery live scoring", () => {
  it("با اسلایدرهای پیش‌فرض به امتیاز legacy نزدیک است", () => {
    const cfg = defaultScoringConfig();
    const legacy = scoreCandidate(cfg, facts).score;
    const live = computeDiscoveryLiveNeedFitScore(cfg, facts, DEFAULT_DISCOVERY_LIVE_GROUP_SCALES);
    expect(live).not.toBeNull();
    if (live != null) expect(Math.abs(live - legacy)).toBeLessThan(25);
  });

  it("تغییر اسلایدر تطابق محصول عدد و دلیل را عوض می‌کند", () => {
    const cfg = defaultScoringConfig();
    const before = discoveryLiveScoreReason(cfg, facts, DEFAULT_DISCOVERY_LIVE_GROUP_SCALES);
    const boosted = discoveryLiveScoreReason(cfg, facts, { ...DEFAULT_DISCOVERY_LIVE_GROUP_SCALES, product_fit: 180 });
    expect(boosted.score).not.toBe(before.score);
    expect(boosted.reason).toBeTruthy();
  });

  it("سوابق خالی امتیاز را صفر نمی‌کند", () => {
    const cfg = defaultScoringConfig();
    const bare: CandidateFacts = { name: "نو", domain: "n.ir", exactProduct: true, productNameMatch: true, searchedSources: 2 };
    const { score, cooperationEmpty } = discoveryLiveScoreReason(cfg, bare, DEFAULT_DISCOVERY_LIVE_GROUP_SCALES);
    expect(score).not.toBe(0);
    expect(cooperationEmpty || score != null).toBe(true);
  });
});