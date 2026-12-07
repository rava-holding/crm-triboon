import { createHmac, timingSafeEqual } from "node:crypto";
import type { EnrichmentSectionId } from "@triboon/shared";
import { buildEnrichmentCompletionPlan, type EnrichmentContextInput } from "@triboon/shared";
import type { AppDeps } from "../../context";
import { fail } from "../../context";

export interface PaidApprovalPayload {
  v: 1;
  userId: string;
  candidateId: number;
  requestId: number;
  sections: EnrichmentSectionId[];
  planDigest: string;
  maxUsd: number | null;
  maxRequests: number;
  issuedAt: number;
  exp: number;
}

const TTL_MS = 15 * 60_000;

function secret(deps: AppDeps): string {
  return deps.secretKey.toString("hex");
}

export function issuePaidApprovalToken(
  deps: AppDeps,
  payload: Omit<PaidApprovalPayload, "v" | "issuedAt" | "exp"> & { planDigest: string },
): string {
  const body: PaidApprovalPayload = {
    v: 1,
    ...payload,
    issuedAt: Date.now(),
    exp: Date.now() + TTL_MS,
  };
  const data = Buffer.from(JSON.stringify(body)).toString("base64url");
  const sig = createHmac("sha256", secret(deps)).update(data).digest("base64url");
  return `${data}.${sig}`;
}

export function verifyPaidApprovalToken(deps: AppDeps, token: string, expect: { userId: string; candidateId: number; requestId: number; sections: EnrichmentSectionId[] }): PaidApprovalPayload {
  const [data, sig] = token.split(".");
  if (!data || !sig) fail(403, "مجوز عملیات پولی نامعتبر است");
  const expected = createHmac("sha256", secret(deps)).update(data).digest("base64url");
  try {
    if (!timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) fail(403, "مجوز عملیات پولی نامعتبر است");
  } catch {
    fail(403, "مجوز عملیات پولی نامعتبر است");
  }
  let parsed: PaidApprovalPayload;
  try {
    parsed = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as PaidApprovalPayload;
  } catch {
    fail(403, "مجوز عملیات پولی نامعتبر است");
  }
  if (parsed.v !== 1 || !parsed.planDigest || Date.now() > parsed.exp) fail(403, "مجوز عملیات پولی منقضی شده است");
  if (parsed.userId !== expect.userId || parsed.candidateId !== expect.candidateId || parsed.requestId !== expect.requestId) {
    fail(403, "مجوز عملیات پولی برای این کاندید نیست");
  }
  const want = [...expect.sections].sort().join(",");
  const got = [...parsed.sections].sort().join(",");
  if (want !== got) fail(403, "مجوز عملیات پولی با بخش‌های درخواستی مطابقت ندارد");
  return parsed;
}

/** بررسی سقف قبل از هر عملیات پولی؛ retry نمی‌تواند سقف را دور بزند */
export function assertBudgetRoom(
  approval: PaidApprovalPayload,
  spent: { usd: number; requests: number },
  next: { usd: number | null; requests: number },
) {
  if (spent.requests + next.requests > approval.maxRequests) {
    fail(429, "سقف تعداد درخواست تأییدشده تمام شده است");
  }
  if (approval.maxUsd != null && next.usd != null && spent.usd + next.usd > approval.maxUsd) {
    fail(429, "سقف بودجهٔ تأییدشده تمام شده است");
  }
}

export function validatePaidSectionsNeeded(ctx: EnrichmentContextInput, sections: EnrichmentSectionId[]): boolean {
  const plan = buildEnrichmentCompletionPlan(ctx, sections);
  return plan.sections.some((s) => s.requiresPaidApproval && s.completeness !== "complete");
}