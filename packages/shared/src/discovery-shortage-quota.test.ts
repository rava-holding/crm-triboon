import { describe, expect, it } from "vitest";
import { discoveryHasShortageReport } from "./discovery-shortage";
import { emptyDiscoveryRejectStats, emptyJobProgress } from "./progress";

describe("discoveryHasShortageReport quota vs supplemental", () => {
  it("does not report shortage when quota met but supplemental incomplete", () => {
    const p = emptyJobProgress();
    p.outcome = {
      requested: 5,
      saved: 2,
      shortageReason: null,
      stopCode: "target_met",
      telemetry: { uniqueDomains: 1, rawHits: 1, qualified: 5, reject: emptyDiscoveryRejectStats(), searchPhrasesMain: 1, searchPhrasesSupplement: 0, searchPagesExtra: 0, gap: 0, savedThisRun: 2 },
      quotaMet: true,
      supplementalAnalysisIncomplete: true,
    };
    const job = { id: 1, status: "done", progress: p };
    expect(discoveryHasShortageReport(job, 5)).toBe(false);
  });
});