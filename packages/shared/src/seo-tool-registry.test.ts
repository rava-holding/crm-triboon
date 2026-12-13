import { describe, expect, it } from "vitest";
import {
  DEFAULT_SEO_TOOL_REGISTRY,
  buildSeoOrchestratorPlan,
  isToolEnabled,
  parseSeoToolRegistry,
  planHasOffpageSignal,
} from "./seo-tool-registry";

describe("seo-tool-registry", () => {
  it("defaults to on_demand execution", () => {
    expect(DEFAULT_SEO_TOOL_REGISTRY.executionMode).toBe("on_demand");
  });

  it("defaults enable operational off-page and technical tools (on-demand only)", () => {
    expect(isToolEnabled(DEFAULT_SEO_TOOL_REGISTRY, "triboon_onpage")).toBe(true);
    expect(isToolEnabled(DEFAULT_SEO_TOOL_REGISTRY, "ahrefs_dr")).toBe(true);
    expect(isToolEnabled(DEFAULT_SEO_TOOL_REGISTRY, "crawlee_crawl")).toBe(false);
    expect(isToolEnabled(DEFAULT_SEO_TOOL_REGISTRY, "openpagescore")).toBe(true);
    expect(isToolEnabled(DEFAULT_SEO_TOOL_REGISTRY, "google_psi")).toBe(false);
    expect(isToolEnabled(parseSeoToolRegistry({ ...DEFAULT_SEO_TOOL_REGISTRY, tools: { ...DEFAULT_SEO_TOOL_REGISTRY.tools, google_psi: { enabled: true, priority: 20 } } }), "google_psi")).toBe(true);
  });

  it("category off disables tools", () => {
    const r = parseSeoToolRegistry({
      ...DEFAULT_SEO_TOOL_REGISTRY,
      customized: true,
      categories: { on_page: false, off_page: true, technical: true },
    });
    expect(isToolEnabled(r, "triboon_onpage")).toBe(false);
    expect(isToolEnabled(r, "open_pagerank")).toBe(true);
  });

  it("off-page signals stay independent in plan", () => {
    const r = parseSeoToolRegistry({
      ...DEFAULT_SEO_TOOL_REGISTRY,
      customized: true,
      tools: {
        ...DEFAULT_SEO_TOOL_REGISTRY.tools,
        open_pagerank: { enabled: true, priority: 1 },
        ahrefs_dr: { enabled: true, priority: 2 },
        openpagescore: { enabled: false, priority: 3 },
      },
    });
    const plan = buildSeoOrchestratorPlan(r, "smart");
    expect(planHasOffpageSignal(plan, "opr")).toBe(true);
    expect(planHasOffpageSignal(plan, "ahrefs_dr")).toBe(true);
    expect(planHasOffpageSignal(plan, "ops_profile")).toBe(false);
  });
});