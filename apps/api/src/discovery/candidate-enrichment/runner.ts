import { and, eq, inArray, sql } from "drizzle-orm";
import {
  ENRICHMENT_PAID_EXECUTION_ENABLED,
  buildEnrichmentCompletionPlan,
  enrichmentDedupeKey, isExplicitSeoEnrichmentSection,
  type EnrichmentSectionId,
} from "@triboon/shared";
import type { AppDeps } from "../../context";
import type { Db } from "../../db/client";
import { fail } from "../../context";
import { discoveryCandidates, discoveryJobs } from "../../db/schema";
import { claimNextEnrichmentJob, MAX_ATTEMPTS, requestCancel, STALE_HEARTBEAT_MS } from "../queue";
import { loadEnrichmentContext } from "./context";
import { runCandidateEnrichment } from "./execute";
import { rescoreCandidateFromEvidence } from "./rescore";
import type { CandidateRow } from "./access";
import { assertPlanDigestMatches, finalizePaidToken, reservePaidApproval } from "./paid-budget";
import { buildEnrichmentPlanDigest } from "./plan-digest";
import { mergeCandidateFactsAfterEnrichment } from "./facts-merge";
import {
  claimSectionRunForCandidate,
  ensureSectionRunsQueued,
  enrichmentWorkerId,
  finishSectionRun,
  heartbeatSectionRun,
  isEnrichmentSectionLeasesEnabled,
  reclaimExpiredSectionRuns,
  releaseSectionRunsForJob,
  sectionRunBlocksLeaseClaim,
} from "./section-lease";
import { enforcePaidApprovalOrganization, verifyPaidApprovalToken } from "./paid-approval";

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
const MAX_ENRICHMENT_LOCAL = 2;
let reserved = 0;

/** یک بار صف enrichment را تا سقف هم‌زمانی محلی برمی‌دارد (بعد از ری‌استارت هم). */
export async function workEnrichmentOnce(deps: AppDeps): Promise<void> {
  while (reserved < MAX_ENRICHMENT_LOCAL) {
    // Reserve before awaiting the database so concurrent kicks cannot overbook.
    reserved++;
    let job;
    try {
      job = await claimNextEnrichmentJob(deps.db);
    } catch (error) {
      reserved--;
      throw error;
    }
    if (!job) { reserved--; return; }
    void processEnrichmentJob(deps, job.id)
      .catch(error => console.error("اجرای تحلیل", error))
      .finally(() => { reserved--; void kickEnrichmentWorker(deps); });
  }
}

export function kickEnrichmentWorker(deps: AppDeps): Promise<void> {
  return workEnrichmentOnce(deps).catch((e) => console.error("کارگر enrichment:", e));
}

export async function findActiveEnrichmentRun(deps: AppDeps, candidateId: number): Promise<number | null> {
  const rows = await deps.db.execute<{ id: number }>(sql`
    select id from discovery_jobs
    where kind = 'candidate_enrichment' and status in ('queued', 'running')
      and (checkpoint->>'candidateId')::int = ${candidateId}
    limit 1`);
  return rows[0]?.id ?? null;
}

/** jobهای enrichment رهاشده: لغو، سقف تلاش → failed؛ بقیه دوباره صف (sectionهای done حفظ، uncertain/dispatched دوباره HTTP نمی‌زند). */
export async function reclaimStaleEnrichmentJobs(db: AppDeps["db"]): Promise<number> {
  const stale = sql`${discoveryJobs.kind} = 'candidate_enrichment' and ${discoveryJobs.status} = 'running'
    and coalesce(${discoveryJobs.heartbeatAt}, ${discoveryJobs.startedAt}) < now() - make_interval(secs => ${STALE_HEARTBEAT_MS / 1000})`;
  const logLine = (m: string) => sql`${discoveryJobs.log} || ${JSON.stringify([m])}::jsonb`;
  await db.update(discoveryJobs).set({
    status: "cancelled",
    finishedAt: new Date(),
    log: logLine("تکمیل enrichment لغو شد"),
  }).where(sql`${stale} and coalesce(${discoveryJobs.cancelRequested}, false)`);
  await db.update(discoveryJobs).set({
    status: "failed",
    finishedAt: new Date(),
    log: logLine("تکمیل enrichment پس از چند تلاش نیمه‌کاره متوقف شد"),
  }).where(sql`${stale} and ${discoveryJobs.attempts} >= ${MAX_ATTEMPTS}`);
  const rows = await db.update(discoveryJobs).set({
    status: "queued",
    finishedAt: null,
    log: logLine("تکمیل enrichment نیمه‌کاره ماند؛ دوباره در صف قرار گرفت"),
  }).where(sql`${stale} and ${discoveryJobs.attempts} < ${MAX_ATTEMPTS} and not coalesce(${discoveryJobs.cancelRequested}, false)`)
    .returning({ id: discoveryJobs.id });
  for (const row of rows) {
    await releaseSectionRunsForJob(db, row.id);
  }
  return rows.length;
}

export async function enqueueCandidateEnrichment(...args: Parameters<typeof enqueueWithStatus>): Promise<number> {
  return (await enqueueWithStatus(...args)).jobId;
}

export async function enqueueWithStatus(
  deps: AppDeps,
  row: CandidateRow,
  args: {
    userId: string;
    sections: EnrichmentSectionId[];
    paidApprovalToken?: string | null;
    force?: boolean;
    rescore?: boolean;
  },
){
  const ctx = await loadEnrichmentContext(deps, row, args.sections.some(isExplicitSeoEnrichmentSection));
  const plan = buildEnrichmentCompletionPlan(ctx, args.sections);
  const needsPaid = plan.sections.some((s) => args.sections.includes(s.id) && s.requiresPaidApproval && (s.completeness !== "complete" || args.force === true));
  if (needsPaid && !ENRICHMENT_PAID_EXECUTION_ENABLED) fail(403, "عملیات پولی enrichment برای این انتشار غیرفعال است");
  const planDigest = buildEnrichmentPlanDigest(args.sections, plan.totals);
  const leasesOn = await isEnrichmentSectionLeasesEnabled(deps);
  let paidParsed = null;
  if (args.paidApprovalToken) {
    paidParsed = verifyPaidApprovalToken(deps, args.paidApprovalToken, {
      userId: args.userId,
      candidateId: row.id,
      requestId: row.requestId,
      sections: args.sections,
    }, { requireV2: leasesOn && needsPaid });
    if (paidParsed.v === 2) await enforcePaidApprovalOrganization(deps, paidParsed);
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

  const outcome = await deps.db.transaction(async (tx) => {
    await tx.select({ id: discoveryCandidates.id }).from(discoveryCandidates)
      .where(eq(discoveryCandidates.id, row.id)).for("update");
    const pending = await tx.execute<{id: number; sections: string[]}>(sql`
      select id, checkpoint->'sections' as sections from discovery_jobs
      where kind = 'candidate_enrichment' and status in ('queued','running')
        and checkpoint->>'candidateId' = ${String(row.id)} order by id`);
    const duplicate = pending.find(j => args.sections.every(s => j.sections.includes(s)));
    if (duplicate && !args.paidApprovalToken && !args.force) return { jobId: duplicate.id, reused: true };
    const remaining = args.sections.filter(s => !pending.some(j => j.sections.includes(s)));
    if (remaining.length !== args.sections.length) {
      if (args.paidApprovalToken || args.force) fail(409, "لطفاً تا پایان تحلیل قبلی صبر کنید");
      if (!remaining.length) return { jobId: pending[pending.length - 1].id, reused: true };
      ck.sections = remaining;
      ck.dedupeKey = enrichmentDedupeKey(row.id, remaining);
    }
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
    if (leasesOn) {
      await ensureSectionRunsQueued(tx as unknown as Db, {
        candidateId: row.id,
        sections: ck.sections,
        inputHash: buildEnrichmentPlanDigest(ck.sections, plan.totals),
        jobId: job.id,
      });
    }
    return { jobId: job.id, reused: false };
  });

  void kickEnrichmentWorker(deps);
  return outcome;
}

async function persistCandidateFacts(
  deps: AppDeps,
  candidateId: number,
  patch: Record<string, unknown>,
  fence?: { runId: number; worker: string; fenceToken: string },
) {
  await deps.db.transaction(async (tx) => {
    if (fence) {
      const { assertSectionRunFence } = await import("./section-lease");
      const ok = await assertSectionRunFence(tx as unknown as Db, fence.runId, fence.worker, fence.fenceToken);
      if (!ok) return;
    }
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
  const ctx = await loadEnrichmentContext(deps, cRow, ck.sections.some(isExplicitSeoEnrichmentSection));
  const planForLease = buildEnrichmentCompletionPlan(ctx, ck.sections);
  const leasesOn = await isEnrichmentSectionLeasesEnabled(deps);
  if (leasesOn) await reclaimExpiredSectionRuns(deps.db);

  const paid = ck.paidToken
    ? verifyPaidApprovalToken(deps, ck.paidToken, { userId: ck.userId, candidateId: ck.candidateId, requestId: ck.requestId, sections: ck.sections }, {
      requireV2: leasesOn,
    })
    : null;
  if (paid?.v === 2) await enforcePaidApprovalOrganization(deps, paid);

  const worker = enrichmentWorkerId();
  const sectionLeases = new Map<string, import("./section-lease").SectionRunRow>();
  if (leasesOn) {
    const inputHash = buildEnrichmentPlanDigest(ck.sections, buildEnrichmentCompletionPlan(ctx, ck.sections).totals);
    await ensureSectionRunsQueued(deps.db, { candidateId: ck.candidateId, sections: ck.sections, inputHash, jobId });
    for (const section of ck.sections) {
      const assess = planForLease.sections.find((s) => s.id === section);
      if (assess?.completeness === "complete" && !ck.force) continue;
      const block = await sectionRunBlocksLeaseClaim(deps.db, ck.candidateId, section);
      if (block === "done" && !ck.force) continue;
      if (block === "uncertain") continue;
      const claim = await claimSectionRunForCandidate(deps.db, worker, ck.candidateId, section);
      if (!claim) {
        if (assess?.completeness === "complete" && !ck.force) continue;
        if ((await sectionRunBlocksLeaseClaim(deps.db, ck.candidateId, section)) === "uncertain") continue;
        fail(409, `بخش «${section}» اکنون قابل claim نیست`);
      }
      sectionLeases.set(section, claim);
    }
  }

  const ctrl = new AbortController();
  const pollCancel = setInterval(async () => {
    const [j] = await deps.db.select({ cancelRequested: discoveryJobs.cancelRequested }).from(discoveryJobs).where(eq(discoveryJobs.id, jobId));
    if (j?.cancelRequested) ctrl.abort();
    await deps.db.update(discoveryJobs).set({ heartbeatAt: new Date() }).where(eq(discoveryJobs.id, jobId));
    if (leasesOn) {
      for (const lease of sectionLeases.values()) {
        await heartbeatSectionRun(deps.db, lease.id, worker, lease.fenceToken);
      }
    }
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
      sectionLeases: leasesOn ? sectionLeases : undefined,
      persistFacts: async (patch) => {
        const lease = sectionLeases.values().next().value;
        await persistCandidateFacts(deps, ck.candidateId, patch, lease ? { runId: lease.id, worker, fenceToken: lease.fenceToken } : undefined);
      },
    });
    ck.sectionResults = result.sections;
    let facts = result.facts;
    if (ck.rescore && !ctrl.signal.aborted) {
      facts = await rescoreCandidateFromEvidence(deps, { ...cRow, facts });
    }
    const primaryLease = sectionLeases.values().next().value;
    if (!leasesOn) await persistCandidateFacts(deps, ck.candidateId, facts);
    else if (primaryLease) await persistCandidateFacts(deps, ck.candidateId, facts, { runId: primaryLease.id, worker, fenceToken: primaryLease.fenceToken });
    if (leasesOn) {
      for (const section of ck.sections) {
        const lease = sectionLeases.get(section);
        if (!lease) continue;
        const st = result.sections[section]?.status;
        const terminal = st === "done" ? "done" : st === "failed" ? "failed" : st === "cancelled" ? "cancelled" : st === "skipped" ? "done" : "failed";
        await finishSectionRun(deps.db, lease.id, worker, lease.fenceToken, terminal as "done" | "failed" | "cancelled", result.sections[section]?.error ?? null);
      }
    }
    await deps.db.update(discoveryJobs).set({
      status: ctrl.signal.aborted ? "cancelled" : "done",
      finishedAt: new Date(),
      checkpoint: ck as unknown as Record<string, unknown>,
      log: sql`${discoveryJobs.log} || ${JSON.stringify([ctrl.signal.aborted ? "تکمیل لغو شد" : "تکمیل اطلاعات پایان یافت"])}::jsonb`,
    }).where(eq(discoveryJobs.id, jobId));
    await finalizePaidToken(deps, ck.paidToken, ctrl.signal.aborted ? "released" : "consumed");
  } catch (e) {
    if (leasesOn) {
      for (const lease of sectionLeases.values()) {
        await finishSectionRun(deps.db, lease.id, worker, lease.fenceToken, ctrl.signal.aborted ? "cancelled" : "failed", e instanceof Error ? e.message : String(e));
      }
    }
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