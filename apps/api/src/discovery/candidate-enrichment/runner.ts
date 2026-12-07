import { and, eq, inArray, sql } from "drizzle-orm";
import {
  ENRICHMENT_PAID_EXECUTION_ENABLED,
  buildEnrichmentCompletionPlan,
  enrichmentDedupeKey,
  type EnrichmentSectionId,
} from "@triboon/shared";
import type { AppDeps } from "../../context";
import type { Db } from "../../db/client";
import { fail } from "../../context";
import { discoveryCandidates, discoveryJobs } from "../../db/schema";
import { requestCancel, STALE_HEARTBEAT_MS } from "../queue";
import { loadEnrichmentContext } from "./context";
import { runCandidateEnrichment } from "./execute";
import { verifyPaidApprovalToken } from "./paid-approval";
import { rescoreCandidateFromEvidence } from "./rescore";
import type { CandidateRow } from "./access";
import { assertPlanDigestMatches, finalizePaidToken, reservePaidApproval } from "./paid-budget";
import { buildEnrichmentPlanDigest } from "./plan-digest";
import { mergeCandidateFactsAfterEnrichment } from "./facts-merge";

export interface EnrichmentJobCheckpoint {
  candidateId: number;
  requestId: number;
  sections: EnrichmentSectionId[];
  dedupeKey: string;
  userId: string;
  paidToken?: string | null;
  force?: boolean;
  rescore?: boolean;
  sectionResults?: Record<string, { status: string; error?: string | null }>;
}

const ACTIVE = ["queued", "running"] as const;

export async function findActiveEnrichmentRun(deps: AppDeps, candidateId: number): Promise<number | null> {
  const rows = await deps.db.execute<{ id: number }>(sql`
    select id from discovery_jobs
    where kind = 'candidate_enrichment' and status in ('queued', 'running')
      and (checkpoint->>'candidateId')::int = ${candidateId}
    limit 1`);
  return rows[0]?.id ?? null;
}

/** jobهای enrichment رهاشده را failed می‌کند (کشف builtin را درگیر نمی‌کند) */
export async function reclaimStaleEnrichmentJobs(db: AppDeps["db"]): Promise<number> {
  const stale = sql`${discoveryJobs.kind} = 'candidate_enrichment' and ${discoveryJobs.status} = 'running'
    and coalesce(${discoveryJobs.heartbeatAt}, ${discoveryJobs.startedAt}) < now() - make_interval(secs => ${STALE_HEARTBEAT_MS / 1000})`;
  const rows = await db.update(discoveryJobs).set({
    status: "failed",
    finishedAt: new Date(),
    log: sql`${discoveryJobs.log} || ${JSON.stringify(["کارگر enrichment قطع شد؛ دوباره اجرا کنید"])}::jsonb`,
  }).where(stale).returning({ id: discoveryJobs.id });
  return rows.length;
}

export async function enqueueCandidateEnrichment(
  deps: AppDeps,
  row: CandidateRow,
  args: {
    userId: string;
    sections: EnrichmentSectionId[];
    paidApprovalToken?: string | null;
    force?: boolean;
    rescore?: boolean;
  },
): Promise<number> {
  const existing = await findActiveEnrichmentRun(deps, row.id);
  if (existing) fail(409, "تکمیل اطلاعات برای این کاندید هم‌اکنون در جریان است");

  const ctx = await loadEnrichmentContext(deps, row);
  const plan = buildEnrichmentCompletionPlan(ctx, args.sections);
  const needsPaid = plan.sections.some((s) => args.sections.includes(s.id) && s.requiresPaidApproval && (s.completeness !== "complete" || args.force === true));
  if (needsPaid && !ENRICHMENT_PAID_EXECUTION_ENABLED) fail(403, "عملیات پولی enrichment برای این انتشار غیرفعال است");
  const planDigest = buildEnrichmentPlanDigest(args.sections, plan.totals);
  let paidParsed = null;
  if (args.paidApprovalToken) {
    paidParsed = verifyPaidApprovalToken(deps, args.paidApprovalToken, {
      userId: args.userId,
      candidateId: row.id,
      requestId: row.requestId,
      sections: args.sections,
    });
    assertPlanDigestMatches(paidParsed, args.sections, plan.totals);
    if (paidParsed.planDigest !== planDigest) fail(409, "برنامهٔ تکمیل نسبت به زمان تأیید تغییر کرده است");
  }

  const dedupeKey = enrichmentDedupeKey(row.id, args.sections);
  const ck: EnrichmentJobCheckpoint = {
    candidateId: row.id,
    requestId: row.requestId,
    sections: args.sections,
    dedupeKey,
    userId: args.userId,
    paidToken: args.paidApprovalToken ?? null,
    force: args.force === true,
    rescore: args.rescore === true,
  };

  const jobId = await deps.db.transaction(async (tx) => {
    const [job] = await tx.insert(discoveryJobs).values({
      requestId: row.requestId,
      query: `enrichment:${row.domain}`,
      kind: "candidate_enrichment",
      status: "queued",
      active: false,
      startedBy: args.userId,
      checkpoint: ck as unknown as Record<string, unknown>,
      log: ["تکمیل مستقل اطلاعات کاندید در صف"],
    }).returning({ id: discoveryJobs.id });
    if (args.paidApprovalToken && paidParsed) {
      await reservePaidApproval(tx as unknown as Db, args.paidApprovalToken, paidParsed, job.id, planDigest);
    }
    return job.id;
  });

  void processEnrichmentJob(deps, jobId).catch((e) => console.error("enrichment job failed", e));
  return jobId;
}

async function persistCandidateFacts(deps: AppDeps, candidateId: number, patch: Record<string, unknown>) {
  await deps.db.transaction(async (tx) => {
    const [row] = await tx.select({ facts: discoveryCandidates.facts, score: discoveryCandidates.score }).from(discoveryCandidates)
      .where(eq(discoveryCandidates.id, candidateId)).for("update");
    if (!row) return;
    const merged = mergeCandidateFactsAfterEnrichment((row.facts ?? {}) as Record<string, unknown>, patch, true);
    await tx.update(discoveryCandidates).set({ facts: merged }).where(eq(discoveryCandidates.id, candidateId));
  });
}

export async function processEnrichmentJob(deps: AppDeps, jobId: number): Promise<void> {
  const [job] = await deps.db.select().from(discoveryJobs).where(eq(discoveryJobs.id, jobId)).limit(1);
  if (!job || job.kind !== "candidate_enrichment") return;
  const ck = job.checkpoint as EnrichmentJobCheckpoint | null;
  if (!ck) return;

  await deps.db.update(discoveryJobs).set({ status: "running", heartbeatAt: new Date() }).where(eq(discoveryJobs.id, jobId));

  const [row] = await deps.db.select().from(discoveryCandidates).where(eq(discoveryCandidates.id, ck.candidateId)).limit(1);
  if (!row || row.requestId !== ck.requestId) {
    await deps.db.update(discoveryJobs).set({ status: "failed", finishedAt: new Date() }).where(eq(discoveryJobs.id, jobId));
    await finalizePaidToken(deps, ck.paidToken, "released");
    return;
  }

  const cRow: CandidateRow = { ...row, facts: (row.facts ?? {}) as Record<string, unknown> };
  const ctx = await loadEnrichmentContext(deps, cRow);
  const paid = ck.paidToken
    ? verifyPaidApprovalToken(deps, ck.paidToken, { userId: ck.userId, candidateId: ck.candidateId, requestId: ck.requestId, sections: ck.sections })
    : null;

  const ctrl = new AbortController();
  const pollCancel = setInterval(async () => {
    const [j] = await deps.db.select({ cancelRequested: discoveryJobs.cancelRequested }).from(discoveryJobs).where(eq(discoveryJobs.id, jobId));
    if (j?.cancelRequested) ctrl.abort();
    await deps.db.update(discoveryJobs).set({ heartbeatAt: new Date() }).where(eq(discoveryJobs.id, jobId));
  }, 500);

  try {
    const result = await runCandidateEnrichment(deps, cRow, ctx, {
      sections: ck.sections,
      force: ck.force,
      paidApproval: paid,
      paidToken: ck.paidToken,
      signal: ctrl.signal,
      jobId,
      requestId: ck.requestId,
    });
    ck.sectionResults = result.sections;
    let facts = result.facts;
    if (ck.rescore && !ctrl.signal.aborted) {
      facts = await rescoreCandidateFromEvidence(deps, { ...cRow, facts });
    }
    await persistCandidateFacts(deps, ck.candidateId, facts);
    await deps.db.update(discoveryJobs).set({
      status: ctrl.signal.aborted ? "cancelled" : "done",
      finishedAt: new Date(),
      checkpoint: ck as unknown as Record<string, unknown>,
      log: sql`${discoveryJobs.log} || ${JSON.stringify([ctrl.signal.aborted ? "تکمیل لغو شد" : "تکمیل اطلاعات پایان یافت"])}::jsonb`,
    }).where(eq(discoveryJobs.id, jobId));
    await finalizePaidToken(deps, ck.paidToken, ctrl.signal.aborted ? "released" : "consumed");
  } catch (e) {
    await deps.db.update(discoveryJobs).set({
      status: "failed",
      finishedAt: new Date(),
      checkpoint: ck as unknown as Record<string, unknown>,
      log: sql`${discoveryJobs.log} || ${JSON.stringify([(e instanceof Error ? e.message : String(e)).slice(0, 200)])}::jsonb`,
    }).where(eq(discoveryJobs.id, jobId));
    await finalizePaidToken(deps, ck.paidToken, "released");
  } finally {
    clearInterval(pollCancel);
  }
}

export async function cancelEnrichmentJob(deps: AppDeps, jobId: number, candidateId: number): Promise<"cancelled" | "requested" | null> {
  const [job] = await deps.db.select({ id: discoveryJobs.id }).from(discoveryJobs)
    .where(and(eq(discoveryJobs.id, jobId), eq(discoveryJobs.kind, "candidate_enrichment"), inArray(discoveryJobs.status, [...ACTIVE])));
  if (!job) return null;
  const ck = (await deps.db.select({ checkpoint: discoveryJobs.checkpoint }).from(discoveryJobs).where(eq(discoveryJobs.id, jobId)))[0]?.checkpoint as EnrichmentJobCheckpoint | null;
  if (ck?.candidateId !== candidateId) return null;
  return requestCancel(deps.db, jobId);
}