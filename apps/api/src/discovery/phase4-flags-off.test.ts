import { describe, expect, it } from "vitest";
import { SETTINGS } from "@triboon/shared";
import { compareRankedTie, sortRanked } from "../scoring/ranking";
import type { RawCandidate } from "../scoring/rank";
import { siteTextForTextMatch, withTextMatch } from "../scoring/facts";
import type { NeedContext } from "../scoring/need";

describe("phase4 default-off", () => {
  const keys = ["discovery.rankIncludeSiteInTextMatch", "discovery.rankTieBreakers"];
  it("new phase-4 flags default to false", () => {
    for (const key of keys) {
      const def = SETTINGS.find((s) => s.key === key);
      expect(def?.default).toBe(false);
    }
  });

  it("sortRanked with tieBreakers false leaves equal-score input order", () => {
    const a = { raw: { name: "a", domain: "a.ir", sources: [], rank: 0, evidence: [] } as RawCandidate, facts: { name: "a", domain: "a.ir", rank: 5, textMatch: 0.2, scoreConfidence: 0.5 }, score: 50, confidence: 0.5, breakdown: [], excluded: false, excludedReason: null, reason: null };
    const b = { raw: { name: "b", domain: "b.ir", sources: [], rank: 0, evidence: [] } as RawCandidate, facts: { name: "b", domain: "b.ir", rank: 0, textMatch: 0.9, scoreConfidence: 0.9 }, score: 50, confidence: 0.9, breakdown: [], excluded: false, excludedReason: null, reason: null };
    expect(sortRanked([a, b], false).map((x) => x.raw.domain)).toEqual(["a.ir", "b.ir"]);
    expect(sortRanked([a, b], true).map((x) => x.raw.domain)).toEqual(["b.ir", "a.ir"]);
    expect(compareRankedTie(b, a)).toBeLessThan(0);
  });

  it("tieBreakers only reorder equal scores", () => {
    const mk = (domain: string, conf: number, rank: number | null) => ({
      name: domain, domain, sources: ["google", "ai:x"], searchedSources: 2, rank, textMatch: 0.5, scoreConfidence: conf,
    });
    const raws: RawCandidate[] = [
      { name: "z", domain: "z.ir", sources: ["google"], rank: 10, evidence: [] },
      { name: "a", domain: "a.ir", sources: ["google"], rank: 0, evidence: [] },
    ];
    const facts = [mk("z.ir", 0.6, 10), mk("a.ir", 0.9, 0)];
    const forcedScore = 55;
    const ranked = sortRanked(raws.map((raw, i) => ({
      raw, facts: facts[i], score: forcedScore, confidence: facts[i].scoreConfidence!, breakdown: [], excluded: false, excludedReason: null, reason: null,
    })), true);
    expect(ranked.map((r) => r.raw.domain)).toEqual(["a.ir", "z.ir"]);
    expect(compareRankedTie(ranked[0], ranked[1])).toBeLessThan(0);
  });
});

describe("siteTextForTextMatch", () => {
  const need: NeedContext = {
    title: "کیبورد", description: null, brief: [], products: [], category: null, categoryExplicit: false,
    searchQueries: [], productGroups: [["کیبورد", "keyboard"]], groups: [["کیبورد", "keyboard"]], kind: null, purposeKey: "unknown", purposeLabel: null,
    quantity: null, estimatedValueRial: null, dueDate: null, referenceLinks: [], attachmentCount: 0,
  };

  it("ignores generic site text without need keywords", () => {
    const generic = "فروشگاه اینترنتی ما با ارسال رایگان به سراسر کشور و پشتیبانی ۲۴ ساعته در خدمت شماست. ".repeat(3);
    expect(siteTextForTextMatch(generic, need)).toBeNull();
    const f = withTextMatch({ name: "shop", domain: "shop.ir", siteText: generic }, need, true);
    const base = withTextMatch({ name: "shop", domain: "shop.ir", siteText: generic }, need, false);
    expect(f.textMatch).toBe(base.textMatch);
  });

  it("includes site when need term appears", () => {
    const site = "فروشگاه تخصصی keyboard و لوازم جانبی کامپیوتر با گارانتی ".repeat(2);
    expect(siteTextForTextMatch(site, need)).toBe(site);
    const f = withTextMatch({ name: "shop", domain: "shop.ir", siteText: site }, need, true);
    expect(f.textMatch).toBeGreaterThan(0);
  });
});