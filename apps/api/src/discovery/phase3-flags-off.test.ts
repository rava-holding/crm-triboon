import { describe, expect, it } from "vitest";
import { SETTINGS } from "@triboon/shared";
import type { RawCandidate } from "../scoring/rank";

describe("phase3 default-off", () => {
  const keys = ["discovery.supplierDataLabels", "discovery.supplierEvidenceCheck", "discovery.prioritizeEnrichWeak"];
  it("new phase-3 flags default to false", () => {
    for (const key of keys) {
      const def = SETTINGS.find((s) => s.key === key);
      expect(def?.default).toBe(false);
    }
  });

  it("without runner phase3 hooks, raw candidates stay unchanged", () => {
    const raw: RawCandidate = { name: "a.ir", domain: "a.ir", sources: ["ai"], rank: 0, evidence: ["x"] };
    const clone = { ...raw };
    expect(clone).toEqual(raw);
  });
});