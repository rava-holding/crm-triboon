import type { EnrichmentSectionId } from "./candidate-enrichment";
import type { DiscoveryAnalysisMode } from "./discovery-analysis-mode";
import { isSmartDiscoveryAnalysisMode } from "./discovery-analysis-mode";

/** کشف جدید هیچ‌وقت تحلیل سئو را خودش شروع نمی‌کند. فقط دکمهٔ «تحلیل سئو» روی کارت. */
export function discoveryAllowsAutomaticSeo(): boolean {
  return false;
}

/** تحقیق اولیهٔ بک‌لینک/رپورتاژ در کشف (جدا از تحلیل سئوی خودکار). */
export function discoveryAllowsInitialBacklinkResearch(mode: DiscoveryAnalysisMode | undefined | null): boolean {
  return isSmartDiscoveryAnalysisMode(mode);
}

/** بخش‌هایی که فقط از مسیر صریح `seo-analysis` مجازند (نه run-auto و نه enrichment/run). */
export const EXPLICIT_SEO_ENRICHMENT_SECTIONS: readonly EnrichmentSectionId[] = [
  "on_page_seo",
  "technical_seo",
  "google_visibility",
  "backlink_evidence",
  "open_page_score",
  "broken_links",
];

export function isExplicitSeoEnrichmentSection(id: EnrichmentSectionId): boolean {
  return (EXPLICIT_SEO_ENRICHMENT_SECTIONS as readonly string[]).includes(id);
}

export function stripAutomaticDiscoverySeoSections(sections: EnrichmentSectionId[]): EnrichmentSectionId[] {
  if (discoveryAllowsAutomaticSeo()) return sections;
  return sections.filter((id) => !isExplicitSeoEnrichmentSection(id));
}