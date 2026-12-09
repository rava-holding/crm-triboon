import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { EnrichmentSectionId } from "@triboon/shared";
import { buildEnrichmentCompletionPlan, type EnrichmentContextInput } from "@triboon/shared";
import type { AppDeps } from "../../context";
import { fail } from "../../context";
import { users } from "../../db/schema";
import { eq } from "drizzle-orm";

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

export interface PaidApprovalPayloadV2 {
  v: 2;
  approvalId: string;
  userId: string;
  organizationId: number | null;
  candidateIds: number[];
  candidateId: number;
  requestId: number;
  sections: EnrichmentSectionId[];
  planDigest: string;
  provider: string;
  model: string;
  maxRequests: number;
  maxPages: number;
  maxUsd: number;
  inputHash: string;
  issuedAt: number;
  exp: number;
}

export type PaidApprovalResolved = PaidApprovalPayload | PaidApprovalPayloadV2;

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

export async function issuePaidApprovalTokenV2(
  deps: AppDeps,
  payload: Omit<PaidApprovalPayloadV2, "v" | "approvalId" | "issuedAt" | "exp" | "organizationId" | "candidateIds"> & {
    planDigest: string;
    inputHash: string;
    provider: string;
    model: string;
    maxPages: number;
    maxUsd: number;
  },
): Promise<string> {
  if (payload.maxUsd == null || !Number.isFinite(payload.maxUsd)) fail(400, "سقف دلاری قطعی برای توکن v2 لازم است");
  const [user] = await deps.db.select({ organizationId: users.organizationId }).from(users).where(eq(users.id, payload.userId));
  const body: PaidApprovalPayloadV2 = {
    v: 2,
    approvalId: randomUUID(),
    organizationId: user?.organizationId ?? null,
    candidateIds: [payload.candidateId],
    issuedAt: Date.now(),
    exp: Date.now() + TTL_MS,
    ...payload,
  };
  const data = Buffer.from(JSON.stringify(body)).toString("base64url");
  const sig = createHmac("sha256", secret(deps)).update(data).digest("base64url");
  return `${data}.${sig}`;
}

function decodePaidToken(token: string, deps: AppDeps): PaidApprovalResolved {
  const [data, sig] = token.split(".");
  if (!data || !sig) fail(403, "مجوز عملیات پولی نامعتبر است");
  const expected = createHmac("sha256", secret(deps)).update(data).digest("base64url");
  try {
    if (!timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) fail(403, "مجوز عملیات پولی نامعتبر است");
  } catch {
    fail(403, "مجوز عملیات پولی نامعتبر است");
  }
  try {
    return JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as PaidApprovalResolved;
  } catch {
    fail(403, "مجوز عملیات پولی نامعتبر است");
  }
}

export function verifyPaidApprovalToken(
  deps: AppDeps,
  token: string,
  expect: { userId: string; candidateId: number; requestId: number; sections: EnrichmentSectionId[] },
  opts?: { requireV2?: boolean },
): PaidApprovalResolved {
  const parsed = decodePaidToken(token, deps);
  if (Date.now() > parsed.exp || !parsed.planDigest) fail(403, "مجوز عملیات پولی منقضی شده است");
  if (opts?.requireV2 && parsed.v !== 2) fail(403, "برای این مسیر فقط توکن تأیید v2 پذیرفته می‌شود");
  if (parsed.v === 1) {
    if (parsed.userId !== expect.userId || parsed.candidateId !== expect.candidateId || parsed.requestId !== expect.requestId) {
      fail(403, "مجوز عملیات پولی برای این کاندید نیست");
    }
  } else if (parsed.v === 2) {
    if (parsed.userId !== expect.userId || parsed.requestId !== expect.requestId) fail(403, "مجوز عملیات پولی برای این درخواست نیست");
    if (!parsed.candidateIds.includes(expect.candidateId) || parsed.candidateId !== expect.candidateId) {
      fail(403, "مجوز عملیات پولی برای این کاندید نیست");
    }
    if (parsed.maxUsd == null || !Number.isFinite(parsed.maxUsd)) fail(403, "سقف دلاری توکن v2 معتبر نیست");
  } else {
    fail(403, "نسخهٔ توکن تأیید پشتیبانی نمی‌شود");
  }
  const want = [...expect.sections].sort().join(",");
  const got = [...parsed.sections].sort().join(",");
  if (want !== got) fail(403, "مجوز عملیات پولی با بخش‌های درخواستی مطابقت ندارد");
  return parsed;
}

export async function enforcePaidApprovalOrganization(deps: AppDeps, parsed: PaidApprovalPayloadV2): Promise<void> {
  const [user] = await deps.db.select({ organizationId: users.organizationId }).from(users).where(eq(users.id, parsed.userId));
  const org = user?.organizationId ?? null;
  if (org !== parsed.organizationId) fail(403, "سازمان امضاکننده با توکن v2 مطابقت ندارد");
}

/** بررسی سقف قبل از هر عملیات پولی؛ usd نامشخص = dispatch ممنوع */
export function assertBudgetRoom(
  approval: PaidApprovalResolved,
  spent: { usd: number; requests: number },
  next: { usd: number | null; requests: number },
) {
  if (next.usd == null) fail(403, "هزینهٔ دلاری این درخواست قطعی نیست؛ ارسال مجاز نیست");
  if (spent.requests + next.requests > approval.maxRequests) {
    fail(429, "سقف تعداد درخواست تأییدشده تمام شده است");
  }
  const cap = approval.v === 2 ? approval.maxUsd : approval.maxUsd;
  if (cap != null && spent.usd + next.usd > cap) {
    fail(429, "سقف بودجهٔ تأییدشده تمام شده است");
  }
}

export function validatePaidSectionsNeeded(ctx: EnrichmentContextInput, sections: EnrichmentSectionId[]): boolean {
  const plan = buildEnrichmentCompletionPlan(ctx, sections);
  return plan.sections.some((s) => s.requiresPaidApproval && s.completeness !== "complete");
}