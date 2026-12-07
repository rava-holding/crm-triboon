import { createHash } from "node:crypto";
import type { EnrichmentSectionId, EnrichmentPlanTotals } from "@triboon/shared";

export function buildEnrichmentPlanDigest(sections: EnrichmentSectionId[], totals: Pick<EnrichmentPlanTotals, "maxRequests" | "paidOperations" | "estimatedUsd" | "unknownCostOperations">): string {
  const payload = {
    sections: [...sections].sort(),
    maxRequests: totals.maxRequests,
    paidOperations: totals.paidOperations,
    estimatedUsd: totals.estimatedUsd,
    unknownCostOperations: totals.unknownCostOperations,
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export function hashPaidApprovalToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}