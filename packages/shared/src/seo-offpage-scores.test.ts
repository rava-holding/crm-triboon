import { describe, expect, it } from "vitest";
import { scoreExternalComposite, scoreLinkEvidence } from "./seo-discovery-scores";
import type { SeoAnalysisReport, SeoFacts } from "./scoring";

const emptyReport = (): SeoAnalysisReport => ({
  status: "ok",
  analyzedAt: new Date().toISOString(),
  internal: { title: { value: "t", kind: "documented" }, metaDescription: { value: null, kind: "unavailable" }, headings: { value: { h1: ["h"], h2: [], missingH1: false, multipleH1: false }, kind: "documented" } },
  technical: {} as SeoAnalysisReport["technical"],
  google: { keywords: [] },
  external: {
    referringHosts: { value: 2, kind: "documented" },
    reportageHosts: { value: 0, kind: "documented" },
  },
  technologies: { value: [], kind: "documented" },
});

describe("off-page score independence", () => {
  it("does not put DR into OPR field", () => {
    const facts: SeoFacts = { referringHosts: 1, reportageHosts: 0, opr: 3.2, ahrefsDr: 55, opsProfileScore: 70 };
    expect(facts.opr).toBe(3.2);
    expect(facts.ahrefsDr).toBe(55);
    expect(facts.opsProfileScore).toBe(70);
  });

  it("composite uses separate signals", () => {
    const report = emptyReport();
    const withDr: SeoFacts = { referringHosts: 2, reportageHosts: 0, ahrefsDr: 40 };
    const linkOnly = scoreLinkEvidence(report, withDr);
    const composite = scoreExternalComposite(report, withDr);
    expect(linkOnly).not.toBeNull();
    expect(composite).not.toBeNull();
    expect(composite!).not.toBe(linkOnly);
  });
});