import { requestScope } from "../../auth/request-scope";
import { and, eq } from "drizzle-orm";
import { can } from "@triboon/shared";
import type { AppDeps } from "../../context";
import { fail } from "../../context";
import type { AppEnv } from "../../context";
import { barterRequests, discoveryCandidates } from "../../db/schema";

export interface CandidateRow {
  id: number;
  requestId: number;
  jobId: number;
  name: string;
  domain: string;
  facts: Record<string, unknown> | null;
  score: number;
  breakdown: unknown[] | null;
  aiReason: string | null;
  existingSupplierId: string | null;
}

export async function assertRequestDiscoveryVisible(deps: AppDeps, user: AppEnv["Variables"]["user"], requestId: number) {
  const [row] = await deps.db.select({ organizationId: barterRequests.organizationId }).from(barterRequests).where(and(eq(barterRequests.id, requestId), requestScope(user, barterRequests.id)));
  if (!row) fail(404, "نیاز پیدا نشد");
  if (!can(user.role, "pipeline.work") && row.organizationId !== user.organizationId) fail(404, "نیاز پیدا نشد");
}

export async function assertCandidateOwned(
  deps: AppDeps,
  user: AppEnv["Variables"]["user"],
  requestId: number,
  candidateId: number,
): Promise<CandidateRow> {
  await assertRequestDiscoveryVisible(deps, user, requestId);
  const [row] = await deps.db
    .select({
      id: discoveryCandidates.id,
      requestId: discoveryCandidates.requestId,
      jobId: discoveryCandidates.jobId,
      name: discoveryCandidates.name,
      domain: discoveryCandidates.domain,
      facts: discoveryCandidates.facts,
      score: discoveryCandidates.score,
      breakdown: discoveryCandidates.breakdown,
      aiReason: discoveryCandidates.aiReason,
      existingSupplierId: discoveryCandidates.existingSupplierId,
    })
    .from(discoveryCandidates)
    .where(and(eq(discoveryCandidates.id, candidateId), eq(discoveryCandidates.requestId, requestId)))
    .limit(1);
  if (!row) fail(404, "کاندید پیدا نشد");
  return {
    ...row,
    facts: (row.facts ?? {}) as Record<string, unknown>,
  };
}