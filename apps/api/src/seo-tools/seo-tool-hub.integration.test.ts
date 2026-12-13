import { describe, expect, it, vi } from "vitest";
import { parseSeoToolRegistry, scoreExternalComposite } from "@triboon/shared";
import { shouldRunSerperLinkSearch, shouldRunOpenPageRank } from "./gates";

describe("SEO Tool Hub integration (mock, no network)", () => {
  it("registry save shape disables serper and keeps OPR independent from DR", () => {
    const registry = parseSeoToolRegistry({
      customized: true,
      orchestratorMode: "smart",
      onPageMaxPages: 5,
      analysisSiteCap: 50,
      categories: { on_page: true, off_page: true, technical: false },
      tools: {
        serper_search: { enabled: false, priority: 1 },
        open_pagerank: { enabled: true, priority: 2 },
        ahrefs_dr: { enabled: true, priority: 3 },
      },
    });
    expect(registry.onPageMaxPages).toBe(5);
    expect(shouldRunSerperLinkSearch(registry)).toBe(false);
    expect(shouldRunOpenPageRank(registry)).toBe(true);

    const report = {
      status: "ok" as const,
      analyzedAt: new Date().toISOString(),
      internal: { title: { value: "x", kind: "documented" as const }, metaDescription: { value: null, kind: "unavailable" as const }, headings: { value: { h1: ["a"], h2: [], missingH1: false, multipleH1: false }, kind: "documented" as const } },
      technical: {} as never,
      google: { keywords: [] },
      external: { referringHosts: { value: null, kind: "unavailable" as const }, reportageHosts: { value: null, kind: "unavailable" as const } },
      technologies: { value: [], kind: "documented" as const },
    };
    const facts = { opr: 4.1, ahrefsDr: 33, opsProfileScore: 61, referringHosts: null, reportageHosts: null };
    const ext = scoreExternalComposite(report as unknown as import("@triboon/shared").SeoAnalysisReport, facts);
    expect(ext).not.toBeNull();
    expect(facts.opr).toBe(4.1);
    expect(facts.ahrefsDr).toBe(33);
    expect(vi.isMockFunction(fetch)).toBe(false);
  });
});