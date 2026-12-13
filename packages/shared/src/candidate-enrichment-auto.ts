import type { EnrichmentSectionId } from "./candidate-enrichment";
import {
  ENRICHMENT_DISCOVERY_ALIGNED_BILLING,
  buildEnrichmentCompletionPlan,
  type EnrichmentContextInput,
} from "./candidate-enrichment";
import { stripAutomaticDiscoverySeoSections } from "./discovery-seo-policy";
import { ENRICHMENT_PAID_UI_ENABLED } from "./supplier-intelligence-display";

/** بخش‌های ناقص قابل اجرا — بدون تکرار کامل و بدون خرید دادهٔ معتبر */
export function buildAutoEnrichmentSections(
  ctx: EnrichmentContextInput,
  opts: { force?: boolean } = {},
): EnrichmentSectionId[] {
  const plan = buildEnrichmentCompletionPlan(ctx);
  const out: EnrichmentSectionId[] = [];
  for (const s of plan.sections) {
    if (s.completeness === "complete" && !opts.force) continue;
    if (s.completeness === "unavailable") continue;
    if (s.costClass === "from_facts" || s.costClass === "cache_free") {
      out.push(s.id);
      continue;
    }
    if (s.costClass === "free_allowed") {
      out.push(s.id);
      continue;
    }
    if (s.requiresPaidApproval && s.costClass === "unknown_cost" && !ENRICHMENT_DISCOVERY_ALIGNED_BILLING) continue;
    if (s.requiresPaidApproval && (ENRICHMENT_PAID_UI_ENABLED || ENRICHMENT_DISCOVERY_ALIGNED_BILLING)) out.push(s.id);
  }
  return stripAutomaticDiscoverySeoSections(out);
}