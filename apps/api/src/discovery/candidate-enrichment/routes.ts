import { Hono } from "hono";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import {
  ENRICHMENT_DISCOVERY_ALIGNED_BILLING,
  ENRICHMENT_PAID_EXECUTION_ENABLED,
  ENRICHMENT_SECTION_IDS,
  buildAutoEnrichmentSections,
  buildEnrichmentCompletionPlan,
  enrichmentSectionsForDiscoveryExecution,
  enrichmentSectionsForSeoParts,
  parseEnrichmentSectionIds,
  partitionSeoRunSections,
  SEO_ANALYSIS_PARTS,
  enrichmentRunPreview,
  enabledToolsInCategory,
  isExplicitSeoEnrichmentSection,
  stripAutomaticDiscoverySeoSections,
  type SeoAnalysisPart,
  needsOffpageRepair,
  type SeoFacts,
} from "@triboon/shared";
import type { AppDeps, AppEnv } from "../../context";
import { fail, parseBody } from "../../context";
import { intParam } from "../../lib/validate";
import { discoveryJobs } from "../../db/schema";
import { assertCandidateOwned, assertRequestDiscoveryVisible, type CandidateRow } from "./access";
import { loadEnrichmentContext } from "./context";
import { catalogKey, clampEnrichmentMaxUsd } from "@triboon/shared";
import { loadPaidBudgetPolicy } from "../paid-budget-hub";
import { issuePaidApprovalToken, validatePaidSectionsNeeded } from "./paid-approval";
import { buildEnrichmentPlanDigest } from "./plan-digest";
import { readEnrichmentState } from "./state";
import { cancelEnrichmentJob, enqueueCandidateEnrichment, findActiveEnrichmentRun } from "./runner";
import { loadSeoToolRegistry } from "../../seo-tools/load-registry";
import { scheduleReview } from "../offpage-worker";

function enabledSeoSections(plan: ReturnType<typeof buildEnrichmentCompletionPlan>) {
  return plan.sections.filter((s) => s.completeness !== "unavailable" && s.costClass !== "unavailable").map((s) => s.id);
}

const SectionsSchema = z.array(z.enum(ENRICHMENT_SECTION_IDS)).min(1);

function assertSectionsInDiscoveryMode(
  ctx: Awaited<ReturnType<typeof loadEnrichmentContext>>,
  sections: import("@triboon/shared").EnrichmentSectionId[],
) {
  const exec = ctx.flags?.discoveryExecution;
  if (!exec) return;
  const allowed = new Set(enrichmentSectionsForDiscoveryExecution(exec));
  if (sections.some((id) => !allowed.has(id))) {
    fail(400, "بخش انتخاب‌شده در حالت کشف همین کاندید فعال نیست");
  }
}

function rejectManualSeoEnrichmentSections(sections: import("@triboon/shared").EnrichmentSectionId[]) {
  if (sections.some(isExplicitSeoEnrichmentSection)) {
    fail(400, "تحلیل سئو فقط از دکمهٔ «تحلیل سئو» روی کارت شروع می‌شود");
  }
}

async function startCandidateSeoAnalysis(
  deps: AppDeps,
  userId: string,
  row: CandidateRow,
  body: { parts: SeoAnalysisPart[]; force?: boolean; paidApprovalToken?: string },
) {
  const requested = enrichmentSectionsForSeoParts(body.parts);
  const active = await findActiveEnrichmentRun(deps, row.id);
  const ctx = await loadEnrichmentContext(deps, row, true);
  const plan = buildEnrichmentCompletionPlan(ctx, requested);
  const allowPaid = ENRICHMENT_PAID_EXECUTION_ENABLED && !!body.paidApprovalToken;
  const enabled = enabledSeoSections(plan);
  const { run, skippedPaid } = partitionSeoRunSections(enabled, plan.sections, allowPaid);
  if (!enabled.length) fail(400, "ابزار فعالی برای این بخش وجود ندارد");
  if (!run.length) fail(403, "بخش‌های انتخاب‌شده به مجوز بودجهٔ ابزار اعتباری نیاز دارند و بدون آن اجرا نمی‌شوند");
  const jobId = await enqueueCandidateEnrichment(deps, row, {
    userId,
    sections: run,
    paidApprovalToken: allowPaid ? body.paidApprovalToken ?? null : null,
    force: body.force,
    rescore: true,
  });
  return { jobId, sections: run, skippedPaid, reused: active === jobId, domain: row.domain };
}

function parseSeoAnalysisParts(raw: string | undefined): SeoAnalysisPart[] {
  if (!raw?.trim()) return [...SEO_ANALYSIS_PARTS];
  const set = new Set(SEO_ANALYSIS_PARTS);
  const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
  const out: SeoAnalysisPart[] = [];
  for (const p of parts) {
    if (!set.has(p as SeoAnalysisPart)) fail(400, "بخش تحلیل سئو نامعتبر");
    out.push(p as SeoAnalysisPart);
  }
  return out.length ? out : [...SEO_ANALYSIS_PARTS];
}

export function candidateEnrichmentRoutes(deps: AppDeps) {
  return new Hono<AppEnv>()
    .get("/:requestId/votes", async (c) => {
      const id = intParam(c.req.param("requestId"));
      if (!id) fail(404, "یافت نشد");
      await assertRequestDiscoveryVisible(deps, c.var.user, id);
      const rows = await deps.db.execute<{candidate_id: number; vote: number; reason: string | null}>(sql`
        select candidate_id, vote, reason from discovery_votes where request_id = ${id} and user_id = ${c.var.user.id}`);
      return c.json(Object.fromEntries(rows.map(r => [r.candidate_id, { vote: r.vote, reason: r.reason }])));
    })
    .post("/:requestId/candidates/:candidateId/vote", async (c) => {
      const id = intParam(c.req.param("requestId"));
      const cid = intParam(c.req.param("candidateId"));
      if (!id || !cid) fail(404, "یافت نشد");
      const row = await assertCandidateOwned(deps, c.var.user, id, cid);
      const { vote, reason } = await parseBody(c, z.object({
        vote: z.number().int().min(-1).max(1), reason: z.string().trim().max(150).optional(),
      }));
      const uid = c.var.user.id;
      if (!vote) {
        await deps.db.execute(sql`delete from discovery_votes where request_id = ${id} and candidate_id = ${cid} and user_id = ${uid}`);
      } else {
        const [req] = await deps.db.execute<{title: string}>(sql`select title from barter_requests where id = ${id}`);
        await deps.db.execute(sql`insert into discovery_votes(request_id,candidate_id,user_id,subject,domain,score,vote,reason)
          values (${id},${cid},${uid},${catalogKey(req.title)},${row.domain},${row.score},${vote},${vote < 0 ? reason ?? null : null})
          on conflict (request_id,candidate_id,user_id) do update set vote = excluded.vote, reason = excluded.reason,
            subject = excluded.subject, domain = excluded.domain, score = excluded.score, voted_at = now()`);
      }
      return c.json({ vote });
    })
    .get("/:requestId/candidates/:candidateId/enrichment", async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      const candidateId = intParam(c.req.param("candidateId"));
      if (!requestId || !candidateId) fail(404, "یافت نشد");
      const row = await assertCandidateOwned(deps, c.var.user, requestId, candidateId);
      const ctx = await loadEnrichmentContext(deps, row);
      const plan = buildEnrichmentCompletionPlan(ctx);
      const enrichment = readEnrichmentState(row.facts ?? {});
      const activeRunId = await findActiveEnrichmentRun(deps, candidateId);
      const activeRuns = await deps.db.execute<{id: number; sections: string[]}>(sql`
        select id, checkpoint->'sections' as sections from discovery_jobs
        where kind = 'candidate_enrichment' and status in ('queued','running')
        and checkpoint->>'candidateId' = ${String(candidateId)} order by id`);
      return c.json({ enrichment, plan, activeRunId, activeRuns });
    })
    .post("/:requestId/candidates/:candidateId/enrichment/plan", async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      const candidateId = intParam(c.req.param("candidateId"));
      if (!requestId || !candidateId) fail(404, "یافت نشد");
      const body = await parseBody(c, z.object({ sections: SectionsSchema.optional() }));
      const row = await assertCandidateOwned(deps, c.var.user, requestId, candidateId);
      const ctx = await loadEnrichmentContext(deps, row);
      const sections = body.sections?.length ? body.sections : undefined;
      const plan = buildEnrichmentCompletionPlan(ctx, sections);
      return c.json({ plan });
    })
    .post("/:requestId/candidates/:candidateId/enrichment/paid-approval", async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      const candidateId = intParam(c.req.param("candidateId"));
      if (!requestId || !candidateId) fail(404, "یافت نشد");
      const body = await parseBody(c, z.object({
        sections: SectionsSchema,
        maxUsd: z.number().nonnegative().nullable().optional(),
        maxRequests: z.number().int().positive().max(50).optional(),
      }));
      if (!ENRICHMENT_PAID_EXECUTION_ENABLED) fail(403, "عملیات پولی enrichment برای این انتشار غیرفعال است");
      const row = await assertCandidateOwned(deps, c.var.user, requestId, candidateId);
      const ctx = await loadEnrichmentContext(deps, row);
      if (!validatePaidSectionsNeeded(ctx, body.sections)) fail(400, "بخش انتخاب‌شده عملیات پولی نیاز ندارد");
      const plan = buildEnrichmentCompletionPlan(ctx, body.sections);
      const maxRequests = body.maxRequests ?? plan.totals.maxRequests;
      const planDigest = buildEnrichmentPlanDigest(body.sections, plan.totals);
      const cap = (await loadPaidBudgetPolicy(deps)).enrichmentMaxUsdPerCandidate;
      const maxUsd = clampEnrichmentMaxUsd(body.maxUsd ?? plan.totals.estimatedUsd, cap);
      const token = issuePaidApprovalToken(deps, {
        userId: c.var.user.id,
        candidateId,
        requestId,
        sections: body.sections,
        planDigest,
        maxUsd,
        maxRequests,
      });
      return c.json({ token, maxRequests, maxUsd });
    })
    .post("/:requestId/candidates/:candidateId/enrichment/run-auto", async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      const candidateId = intParam(c.req.param("candidateId"));
      if (!requestId || !candidateId) fail(404, "یافت نشد");
      const body = await parseBody(c, z.object({
        force: z.boolean().optional(),
        rescore: z.boolean().optional(),
        paidApprovalToken: z.string().min(10).optional(),
      }));
      const row = await assertCandidateOwned(deps, c.var.user, requestId, candidateId);
      const ctx = await loadEnrichmentContext(deps, row);
      const parsed = stripAutomaticDiscoverySeoSections(buildAutoEnrichmentSections(ctx, { force: body.force }));
      if (!parsed.length) return c.json({ jobId: null, sections: [], message: "بخش ناقصی برای اجرا نیست" });
      const plan = buildEnrichmentCompletionPlan(ctx, parsed);
      assertSectionsInDiscoveryMode(ctx, parsed);
      const needsPaid = plan.sections.some((s) => parsed.includes(s.id) && s.requiresPaidApproval && (s.completeness !== "complete" || body.force === true));
      if (needsPaid && !ENRICHMENT_PAID_EXECUTION_ENABLED && !ENRICHMENT_DISCOVERY_ALIGNED_BILLING) {
        fail(403, "عملیات پولی enrichment برای این انتشار غیرفعال است");
      }
      if (needsPaid && !body.paidApprovalToken && !ENRICHMENT_DISCOVERY_ALIGNED_BILLING) {
        fail(403, "عملیات پولی بدون تأیید مجاز نیست");
      }
      const jobId = await enqueueCandidateEnrichment(deps, row, {
        userId: c.var.user.id,
        sections: parsed,
        paidApprovalToken: body.paidApprovalToken ?? null,
        force: body.force,
        rescore: body.rescore ?? true,
      });
      return c.json({ jobId, sections: parsed }, 202);
    })
    .post("/:requestId/candidates/:candidateId/enrichment/run", async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      const candidateId = intParam(c.req.param("candidateId"));
      if (!requestId || !candidateId) fail(404, "یافت نشد");
      const body = await parseBody(c, z.object({
        sections: SectionsSchema,
        force: z.boolean().optional(),
        rescore: z.boolean().optional(),
        paidApprovalToken: z.string().min(10).optional(),
      }));
      const parsed = parseEnrichmentSectionIds(body.sections);
      if (!parsed) fail(400, "بخش‌های نامعتبر");
      rejectManualSeoEnrichmentSections(parsed);
      const row = await assertCandidateOwned(deps, c.var.user, requestId, candidateId);
      const ctx = await loadEnrichmentContext(deps, row);
      const plan = buildEnrichmentCompletionPlan(ctx, parsed);
      assertSectionsInDiscoveryMode(ctx, parsed);
      const needsPaid = plan.sections.some((s) => parsed.includes(s.id) && s.requiresPaidApproval && (s.completeness !== "complete" || body.force === true));
      if (needsPaid && !ENRICHMENT_PAID_EXECUTION_ENABLED && !ENRICHMENT_DISCOVERY_ALIGNED_BILLING) {
        fail(403, "عملیات پولی enrichment برای این انتشار غیرفعال است");
      }
      if (needsPaid && !body.paidApprovalToken && !ENRICHMENT_DISCOVERY_ALIGNED_BILLING) {
        fail(403, "عملیات پولی بدون تأیید مجاز نیست");
      }
      const jobId = await enqueueCandidateEnrichment(deps, row, {
        userId: c.var.user.id,
        sections: parsed,
        paidApprovalToken: body.paidApprovalToken ?? null,
        force: body.force,
        rescore: body.rescore,
      });
      return c.json({ jobId }, 202);
    })
    .get("/:requestId/candidates/:candidateId/seo-analysis/plan", async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      const candidateId = intParam(c.req.param("candidateId"));
      if (!requestId || !candidateId) fail(404, "یافت نشد");
      const row = await assertCandidateOwned(deps, c.var.user, requestId, candidateId);
      const parts = parseSeoAnalysisParts(c.req.query("parts"));
      const requested = enrichmentSectionsForSeoParts(parts);
      const ctx = await loadEnrichmentContext(deps, row, true);
      const plan = buildEnrichmentCompletionPlan(ctx, requested);

      const enabled = enabledSeoSections(plan);
      const { run, skippedPaid } = partitionSeoRunSections(enabled, plan.sections, false);
      const enrichment = readEnrichmentState(row.facts ?? {});
      const activeRunId = null;
      const facts = row.facts as { seoAnalysis?: { analyzedAt?: string } | null } | null;
      const registry = await loadSeoToolRegistry(deps);
      return c.json({
        parts,
        sections: plan.sections.filter((s) => requested.includes(s.id)),
        runSections: run,
        skippedPaid,
        preview: run.length ? enrichmentRunPreview(plan, run) : {
          ...enrichmentRunPreview(plan, []),
          blockReason: skippedPaid.length ? "جست‌وجوی تازه به مجوز اعتباری نیاز دارد." : "ابزاری برای این انتخاب فعال نیست. تنظیمات ابزارهای سئو را بررسی کنید.",
        },
        enrichment,
        activeRunId,
        analyzedAt: facts?.seoAnalysis?.analyzedAt ?? null,
        enabledTools: {
          on_page: enabledToolsInCategory(registry, "on_page").map((t) => ({ id: t.id, label: t.labelFa })),
          off_page: enabledToolsInCategory(registry, "off_page").map((t) => ({ id: t.id, label: t.labelFa })),
          technical: enabledToolsInCategory(registry, "technical").map((t) => ({ id: t.id, label: t.labelFa })),
        },
      });
    })
    .post("/:requestId/candidates/:candidateId/offpage-review", async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      const candidateId = intParam(c.req.param("candidateId"));
      if (!requestId || !candidateId) fail(404, "یافت نشد");
      const body = await parseBody(c, z.object({
        deep: z.boolean(),
        confirmed: z.literal(true),
        retryOnly: z.boolean().optional(),
      }));
      await assertCandidateOwned(deps, c.var.user, requestId, candidateId);
      const policy = await loadPaidBudgetPolicy(deps);
      if (!policy.paidOperationsEnabled || !policy.usdPerSearchCredit) {
        fail(403, "مدیر باید عملیات اعتباری و تعرفهٔ جست‌وجو را در تنظیمات فعال کند.");
      }
      const worstCase = (body.deep ? 10 : 7) * 2 * policy.usdPerSearchCredit;
      if (policy.enrichmentMaxUsdPerCandidate > 0 && worstCase > policy.enrichmentMaxUsdPerCandidate) {
        fail(403, "هزینهٔ احتمالی بررسی از سقف هر تأمین‌کننده بیشتر است.");
      }
      const created = await scheduleReview(deps, candidateId, body.deep, body.retryOnly);
      return c.json({ reused: !created }, 202);
    })
    .post("/:requestId/seo-analysis/batch", async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      if (!requestId) fail(404, "یافت نشد");
      await assertRequestDiscoveryVisible(deps, c.var.user, requestId);
      const body = await parseBody(c, z.object({
        candidateIds: z.array(z.number().int().positive()).min(1).max(80),
        parts: z.array(z.enum(SEO_ANALYSIS_PARTS)).min(1),
        force: z.boolean().optional(),
        paidApprovalToken: z.string().min(10).optional(),
        retryOffpageFailed: z.boolean().optional(),
      }));
      const unique = [...new Set(body.candidateIds)];
      const results: {
        candidateId: number;
        domain: string;
        ok: boolean;
        jobId?: number;
        offpageQueued?: boolean;
        error?: string;
      }[] = [];
      for (const candidateId of unique) {
        try {
          const row = await assertCandidateOwned(deps, c.var.user, requestId, candidateId);
          const seo = (row.facts as { seo?: SeoFacts } | null)?.seo;
          const repair = body.retryOffpageFailed && body.parts.includes("off_page") && needsOffpageRepair(seo);
          const parts = repair ? body.parts.filter(p => p !== "off_page") : body.parts;
          const out = parts.length ? await startCandidateSeoAnalysis(deps, c.var.user.id, row, { ...body, parts }) : undefined;
          const offpageQueued = repair ? await scheduleReview(deps, candidateId, seo?.scan?.deep ?? false, true) : false;
          results.push({ candidateId, domain: row.domain, ok: true, jobId: out?.jobId, offpageQueued });
        } catch (e) {
          results.push({
            candidateId,
            domain: "",
            ok: false,
            error: e instanceof Error ? e.message : "شروع نشد",
          });
        }
      }
      const started = results.filter((r) => r.ok).length;
      return c.json({ started, total: unique.length, results }, 202);
    })
    .post("/:requestId/candidates/:candidateId/seo-analysis", async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      const candidateId = intParam(c.req.param("candidateId"));
      if (!requestId || !candidateId) fail(404, "یافت نشد");
      const body = await parseBody(c, z.object({
        parts: z.array(z.enum(SEO_ANALYSIS_PARTS)).min(1),
        force: z.boolean().optional(),
        paidApprovalToken: z.string().min(10).optional(),
      }));
      const row = await assertCandidateOwned(deps, c.var.user, requestId, candidateId);
      const out = await startCandidateSeoAnalysis(deps, c.var.user.id, row, body);
      return c.json({ jobId: out.jobId, sections: out.sections, skippedPaid: out.skippedPaid, reused: out.reused }, 202);
    })
        .get("/:requestId/candidates/:candidateId/enrichment/runs/:jobId", async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      const candidateId = intParam(c.req.param("candidateId"));
      const jobId = intParam(c.req.param("jobId"));
      if (!requestId || !candidateId || !jobId) fail(404, "یافت نشد");
      await assertCandidateOwned(deps, c.var.user, requestId, candidateId);
      const [job] = await deps.db.select().from(discoveryJobs).where(and(eq(discoveryJobs.id, jobId), eq(discoveryJobs.kind, "candidate_enrichment"))).limit(1);
      if (!job) fail(404, "اجرا پیدا نشد");
      const ck = job.checkpoint as { candidateId?: number; sectionResults?: unknown; spent?: unknown } | null;
      if (ck?.candidateId !== candidateId) fail(404, "اجرا پیدا نشد");
      return c.json({
        id: job.id,
        status: job.status,
        progress: job.progress,
        checkpoint: ck,
        log: job.log,
        finishedAt: job.finishedAt?.toISOString() ?? null,
      });
    })
    .post("/:requestId/candidates/:candidateId/enrichment/runs/:jobId/cancel", async (c) => {
      const requestId = intParam(c.req.param("requestId"));
      const candidateId = intParam(c.req.param("candidateId"));
      const jobId = intParam(c.req.param("jobId"));
      if (!requestId || !candidateId || !jobId) fail(404, "یافت نشد");
      await assertCandidateOwned(deps, c.var.user, requestId, candidateId);
      const out = await cancelEnrichmentJob(deps, jobId, candidateId);
      if (!out) fail(404, "اجرا فعالی برای لغو نیست");
      return c.json({ status: out });
    });
}