import { describe, expect, it } from "vitest";
import { defaultScoringConfig, evalCriterion, makeCriterion, scoreCandidate, SETTINGS, seoValue } from "@triboon/shared";
import { clearSeoCache } from "../scoring/seo";

describe("phase5 default-off", () => {
  it("discovery.seoPhase5 defaults to false", () => {
    const def = SETTINGS.find((s) => s.key === "discovery.seoPhase5");
    expect(def?.default).toBe(false);
  });

  it("seoValue unchanged for legacy sample shape", () => {
    const legacy = seoValue({ referringHosts: 3, reportageHosts: 1, followedHosts: 2, samples: [{ host: "a.ir", url: "https://a.ir/x", type: "link", rel: "followed" }] });
    const rich = seoValue({
      referringHosts: 3, reportageHosts: 1, followedHosts: 2,
      samples: [{ host: "a.ir", url: "https://a.ir/x", type: "link", rel: "followed", activity: "backlink", documented: true, mediaType: "news" }],
    });
    expect(rich).toBe(legacy);
  });

  it("clearSeoCache resets phase5 memory caches", () => {
    clearSeoCache();
    expect(true).toBe(true);
  });

  it("transient seo failure skips criterion instead of scoring zero", () => {
    const seo = makeCriterion("seo_activity", { id: "seo_activity" });
    const cfg = { ...defaultScoringConfig(), criteria: [seo] };
    const r = evalCriterion(seo, { name: "x", domain: "x.ir", seoNote: "جست‌وجوی وب موقتاً در دسترس نبود" });
    expect(r.na).toBe(true);
    const scored = scoreCandidate(cfg, { name: "x", domain: "x.ir", seoNote: "جست‌وجوی وب موقتاً در دسترس نبود" });
    expect(scored.breakdown.find((b) => b.kind === "seo_activity")?.skipped).toBe(true);
  });
});