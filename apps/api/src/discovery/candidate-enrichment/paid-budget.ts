import { eq, sql } from "drizzle-orm";
import { loadPaidBudgetPolicy } from "../paid-budget-hub";
import type { AppDeps } from "../../context";
import type { Db } from "../../db/client";
import { fail } from "../../context";
import { candidateEnrichmentPaidTokens } from "../../db/schema";
import { buildEnrichmentPlanDigest, hashPaidApprovalToken } from "./plan-digest";
import type { PaidApprovalResolved } from "./paid-approval";
import type { EnrichmentSectionId, EnrichmentPlanTotals } from "@triboon/shared";

/** یک توکن فقط یک بار به job متصل می‌شود؛ replay مسدود است */
export async function reservePaidApproval(
  db: Db,
  token: string,
  parsed: PaidApprovalResolved,
  jobId: number,
  planDigest: string,
): Promise<void> {
  const tokenHash = hashPaidApprovalToken(token);
  const [row] = await db.insert(candidateEnrichmentPaidTokens).values({
    tokenHash,
    jobId,
    userId: parsed.userId,
    requestId: parsed.requestId,
    candidateId: parsed.candidateId,
    planDigest,
    maxRequests: parsed.maxRequests,
    maxUsd: parsed.maxUsd != null ? String(parsed.maxUsd) : null,
    status: "reserved",
  }).onConflictDoNothing().returning({ tokenHash: candidateEnrichmentPaidTokens.tokenHash });
  if (!row) fail(403, "این مجوز عملیات پولی قبلاً استفاده شده است");
}

export function assertPlanDigestMatches(
  parsed: PaidApprovalResolved,
  sections: EnrichmentSectionId[],
  totals: EnrichmentPlanTotals,
) {
  const digest = buildEnrichmentPlanDigest(sections, totals);
  if (parsed.planDigest !== digest) {
    fail(409, "برنامهٔ تکمیل نسبت به زمان تأیید تغییر کرده است؛ مجوز تازه بگیرید");
  }
}

/** قبل از هر عملیات پولی — اتمیک در تراکنش */
export async function chargePaidBudget(
  deps: AppDeps,
  token: string,
  cost: { requests: number; usd: number | null },
): Promise<void> {
  if (cost.requests <= 0) return;
  const tokenHash = hashPaidApprovalToken(token);
  await deps.db.transaction(async (tx) => {
    const rows = await tx.execute<{
      max_requests: number;
      max_usd: string | null;
      spent_requests: number;
      spent_usd: string;
      status: string;
    }>(sql`
      select max_requests, max_usd::text, spent_requests, spent_usd::text, status
      from candidate_enrichment_paid_tokens
      where token_hash = ${tokenHash}
      for update`);
    const row = rows[0];
    if (!row || row.status !== "reserved") fail(403, "مجوز عملیات پولی معتبر نیست");
    if (cost.usd == null || row.max_usd == null) fail(403, "سقف دلاری تأیید نشده است؛ تعداد درخواست به‌تنهایی مجوز هزینه نیست");
    const nextReq = row.spent_requests + cost.requests;
    if (nextReq > row.max_requests) fail(429, "سقف تعداد درخواست تأییدشده تمام شده است");
    if (row.max_usd != null && cost.usd != null) {
      const nextUsd = Number(row.spent_usd) + cost.usd;
      const perCandidate = (await loadPaidBudgetPolicy(deps)).enrichmentMaxUsdPerCandidate;
      if (perCandidate > 0 && nextUsd > perCandidate) fail(429, "سقف دلاری تکمیل این تأمین‌کننده تمام شده است");
      if (nextUsd > Number(row.max_usd)) fail(429, "سقف بودجهٔ تأییدشده تمام شده است");
      await tx.update(candidateEnrichmentPaidTokens).set({
        spentRequests: nextReq,
        spentUsd: String(nextUsd),
      }).where(eq(candidateEnrichmentPaidTokens.tokenHash, tokenHash));
    } else {
      await tx.update(candidateEnrichmentPaidTokens).set({
        spentRequests: nextReq,
      }).where(eq(candidateEnrichmentPaidTokens.tokenHash, tokenHash));
    }
  });
}

export async function finalizePaidToken(deps: AppDeps, token: string | null | undefined, outcome: "consumed" | "released") {
  if (!token) return;
  const tokenHash = hashPaidApprovalToken(token);
  await deps.db.update(candidateEnrichmentPaidTokens).set({ status: outcome }).where(eq(candidateEnrichmentPaidTokens.tokenHash, tokenHash));
}

export async function readPaidSpent(deps: AppDeps, token: string): Promise<{ requests: number; usd: number }> {
  const tokenHash = hashPaidApprovalToken(token);
  const [row] = await deps.db.select({
    spentRequests: candidateEnrichmentPaidTokens.spentRequests,
    spentUsd: candidateEnrichmentPaidTokens.spentUsd,
  }).from(candidateEnrichmentPaidTokens).where(eq(candidateEnrichmentPaidTokens.tokenHash, tokenHash));
  return { requests: row?.spentRequests ?? 0, usd: row ? Number(row.spentUsd) : 0 };
}