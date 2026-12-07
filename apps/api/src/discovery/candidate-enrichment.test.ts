import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { buildEnrichmentCompletionPlan, type EnrichmentSectionId } from "@triboon/shared";
import { issuePaidApprovalToken, verifyPaidApprovalToken } from "./candidate-enrichment/paid-approval";
import { buildEnrichmentPlanDigest } from "./candidate-enrichment/plan-digest";

describe("candidate enrichment paid approval", () => {
  const deps = { secretKey: randomBytes(32) } as never;
  const sections: EnrichmentSectionId[] = ["backlink_evidence"];
  const planDigest = buildEnrichmentPlanDigest(sections, { maxRequests: 5, paidOperations: 1, estimatedUsd: null, unknownCostOperations: 1 });

  it("token binds user, candidate, sections and budget", () => {
    const token = issuePaidApprovalToken(deps, {
      userId: "u1",
      candidateId: 9,
      requestId: 3,
      sections,
      planDigest,
      maxUsd: 1.5,
      maxRequests: 5,
    });
    const p = verifyPaidApprovalToken(deps, token, { userId: "u1", candidateId: 9, requestId: 3, sections });
    expect(p.maxRequests).toBe(5);
    expect(() => verifyPaidApprovalToken(deps, token, { userId: "u2", candidateId: 9, requestId: 3, sections })).toThrow();
  });

  it("plan marks unknown cost for paid sections", () => {
    const plan = buildEnrichmentCompletionPlan({
      domain: "x.ir",
      facts: {},
      flags: { webSearchConfigured: true },
    });
    const bl = plan.sections.find((s) => s.id === "backlink_evidence")!;
    expect(bl.estimatedUsd).toBeNull();
    expect(bl.requiresPaidApproval).toBe(true);
  });
});