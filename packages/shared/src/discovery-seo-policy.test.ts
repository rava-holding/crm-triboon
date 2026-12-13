import { describe, expect, it } from "vitest";
import { discoveryAllowsAutomaticSeo, stripAutomaticDiscoverySeoSections } from "./discovery-seo-policy";
import { isAutomaticSeoExecution, parseSeoToolRegistry } from "./seo-tool-registry";
import { enrichmentSectionsForSeoParts, partitionSeoRunSections } from "./candidate-enrichment";

describe("discovery seo policy", () => {
  it("never allows automatic seo during discovery", () => {
    expect(discoveryAllowsAutomaticSeo()).toBe(false);
    const reg = parseSeoToolRegistry({ customized: true, executionMode: "automatic" });
    expect(isAutomaticSeoExecution(reg)).toBe(false);
  });

  it("maps requested parts without google tools", () => {
    expect(enrichmentSectionsForSeoParts(["on_page", "technical"])).toEqual(["on_page_seo", "technical_seo", "broken_links"]);
    expect(enrichmentSectionsForSeoParts(["off_page", "on_page", "technical"]).join(",")).not.toContain("google");
  });

  it("keeps free sections when paid execution is not allowed", () => {
    const parts = enrichmentSectionsForSeoParts(["on_page", "off_page"]);
    const { run, skippedPaid } = partitionSeoRunSections(
      parts,
      [
        { id: "on_page_seo", requiresPaidApproval: false },
        { id: "backlink_evidence", requiresPaidApproval: true },
        { id: "open_page_score", requiresPaidApproval: false },
      ],
      false,
    );
    expect(run).toEqual(["on_page_seo", "open_page_score"]);
    expect(skippedPaid).toEqual(["backlink_evidence"]);
  });

  it("strips seo sections from manual lists", () => {
    expect(stripAutomaticDiscoverySeoSections(["company_info", "on_page_seo", "contact_info"])).toEqual([
      "company_info",
      "contact_info",
    ]);
  });
});
