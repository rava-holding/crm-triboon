import { describe, expect, it } from "vitest";
import {
  defaultScoringConfig,
  sanitizeConfig,
  scoreCandidate,
  type CandidateFacts,
} from "@triboon/shared";
import type { Ranked } from "../scoring/rank";
import { filterRankedForPartialSaveAdmission } from "./v2-qualify-admission";

const cfgAiOnly = () => sanitizeConfig({
  ...defaultScoringConfig(),
  minScore: 55,
  criteria: [
    { id: "ai1", label: "تطابق", kind: "ai", enabled: true, weight: 100, mode: "bonus", params: { prompt: "تطابق با نیاز؟" } },
  ],
});

function rankedRow(
  facts: CandidateFacts,
  r: ReturnType<typeof scoreCandidate>,
  extra?: Partial<Ranked>,
): Ranked {
  return {
    raw: {
      name: facts.name ?? "n",
      domain: facts.domain ?? "d.ir",
      sources: facts.sources ?? ["google"],
      evidence: ["e"],
      rank: 0,
      city: null,
      existingSupplierId: null,
    },
    facts,
    score: r.score,
    confidence: r.confidence ?? 1,
    breakdown: r.breakdown,
    excluded: r.excluded,
    excludedReason: r.excludedReason,
    reason: "t",
    ...extra,
  };
}

describe("savePartialOnDeadline admission filter", () => {
  it("V2: keeps relevant candidate with AI pending below minScore", () => {
    const cfg = cfgAiOnly();
    const facts: CandidateFacts = {
      name: "فروشگاه عمومی",
      domain: "q.ir",
      sources: ["google"],
      evidenceTextMatch: 0.55,
    };
    const r = scoreCandidate(cfg, facts);
    expect(r.score).toBeLessThan(cfg.minScore);
    const row = rankedRow(facts, r);
    const out = filterRankedForPartialSaveAdmission(cfg, [row], true);
    expect(out).toHaveLength(1);
  });

  it("V2: drops excluded even above minScore", () => {
    const cfg = cfgAiOnly();
    const facts: CandidateFacts = {
      name: "رد",
      domain: "ex.ir",
      sources: ["google"],
      evidenceTextMatch: 0.55,
    };
    const r = scoreCandidate(cfg, facts);
    const row = rankedRow(facts, { ...r, excluded: true, excludedReason: "blocklist" });
    expect(filterRankedForPartialSaveAdmission(cfg, [row], true)).toHaveLength(0);
  });

  it("V2: drops irrelevant or hardReject rows", () => {
    const cfg = cfgAiOnly();
    const weak: CandidateFacts = { name: "نامعتبر", domain: "x.ir", sources: ["google"] };
    const weakR = scoreCandidate(cfg, weak);
    const hardFacts: CandidateFacts = {
      name: "بازار",
      domain: "m.ir",
      sources: ["google"],
      evidenceTextMatch: 0.55,
      evidenceReview: { hardReject: true, status: "needs_review", documentedNotes: [], inferredNotes: [] },
    };
    const hardR = scoreCandidate(cfg, hardFacts);
    const out = filterRankedForPartialSaveAdmission(cfg, [
      rankedRow(weak, weakR),
      rankedRow(hardFacts, hardR),
    ], true);
    expect(out).toHaveLength(0);
  });

  it("Legacy: only score >= minScore and not excluded", () => {
    const cfg = { ...defaultScoringConfig(), minScore: 50 };
    const okFacts: CandidateFacts = { name: "خوب", domain: "ok.ir", sources: ["google"] };
    const lowFacts: CandidateFacts = { name: "ضعیف", domain: "low.ir", sources: ["google"] };
    const ok = rankedRow(okFacts, { score: 70, breakdown: [], excluded: false, excludedReason: null });
    const low = rankedRow(lowFacts, { score: 10, breakdown: [], excluded: false, excludedReason: null });
    const ex = rankedRow(lowFacts, { score: 90, breakdown: [], excluded: true, excludedReason: "x" });
    const out = filterRankedForPartialSaveAdmission(cfg, [ok, low, ex], false);
    expect(out.map((t) => t.raw.domain)).toEqual(["ok.ir"]);
  });
});