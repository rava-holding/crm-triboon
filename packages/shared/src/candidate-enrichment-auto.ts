import type { EnrichmentSectionId } from "./candidate-enrichment";
import { buildEnrichmentCompletionPlan, type EnrichmentContextInput } from "./candidate-enrichment";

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
    if (s.requiresPaidApproval && s.costClass === "unknown_cost") continue;
    if (s.requiresPaidApproval) out.push(s.id);
  }
  return out;
}