import type { EnrichmentSectionId } from "./candidate-enrichment";
import type { SeoToolRegistryState } from "./seo-tool-registry";
import { isToolEnabled } from "./seo-tool-registry";

export type SeoAnalysisScope = "on_page" | "off_page" | "technical" | "full";

/** نگاشت حوزهٔ تحلیل درخواستی به بخش‌های enrichment موجود */
export function enrichmentSectionsForScope(scope: SeoAnalysisScope): EnrichmentSectionId[] {
  switch (scope) {
    case "on_page":
      return ["on_page_seo"];
    case "off_page":
      return ["backlink_evidence", "open_page_score"];
    case "technical":
      return ["technical_seo"];
    case "full":
      return ["backlink_evidence", "on_page_seo", "technical_seo", "open_page_score"];
    default:
      return [];
  }
}

export function registryAllowsEnrichmentSection(registry: SeoToolRegistryState, section: EnrichmentSectionId): boolean {
  switch (section) {
    case "backlink_evidence":
      return (
        isToolEnabled(registry, "serper_search")
        || isToolEnabled(registry, "open_pagerank")
        || isToolEnabled(registry, "ahrefs_dr")
      );
    case "on_page_seo":
      return isToolEnabled(registry, "triboon_onpage") || isToolEnabled(registry, "cheerio_parse");
    case "technical_seo":
      return (
        isToolEnabled(registry, "triboon_technical")
        || isToolEnabled(registry, "google_psi")
        || isToolEnabled(registry, "google_lighthouse")
        || isToolEnabled(registry, "google_crux")
      );
    case "open_page_score":
      return isToolEnabled(registry, "openpagescore");
    case "google_visibility":
      return false;
    default:
      return true;
  }
}