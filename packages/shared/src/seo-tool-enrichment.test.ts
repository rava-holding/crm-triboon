import { describe, expect, it } from "vitest";
import { enrichmentSectionsForScope, registryAllowsEnrichmentSection } from "./seo-tool-enrichment";
import { parseSeoToolRegistry } from "./seo-tool-registry";

describe("seo-tool-enrichment", () => {
  it("maps scopes to enrichment sections", () => {
    expect(enrichmentSectionsForScope("off_page")).toContain("backlink_evidence");
    expect(enrichmentSectionsForScope("full").length).toBeGreaterThan(2);
  });

  it("respects registry when customized", () => {
    const r = parseSeoToolRegistry({
      customized: true,
      tools: {
        serper_search: { enabled: false, priority: 1 },
        open_pagerank: { enabled: false, priority: 2 },
        ahrefs_dr: { enabled: false, priority: 3 },
        triboon_onpage: { enabled: true, priority: 1 },
      },
    });
    expect(registryAllowsEnrichmentSection(r, "backlink_evidence")).toBe(false);
    expect(registryAllowsEnrichmentSection(r, "on_page_seo")).toBe(true);
  });
});