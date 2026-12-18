import { offpageCapacity } from "./offpage-capacity";
import { scoreOffpage } from "./offpage-score";
import { discoveryCandidates, discoveryJobs } from "../db/schema";
import { eq } from "drizzle-orm";
import type { CandidateFacts } from "@triboon/shared";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { deriveOffpageScanStatusFromProviders, offpageCoverageIsMateriallyIncomplete, type SeoFacts } from "@triboon/shared";
import type { AppDeps } from "../context";
import { readSetting } from "../routes/settings";
import { resolveStorefrontNames } from "./storefront";
import { attachSeoFacts } from "../scoring/seo";
import { needsOffpageRepair, offpageAuthorityProvidersNeedingRetry } from "@triboon/shared";
import { runCandidateOffpageAnalysis } from "../seo-tools/offpage-orchestrator";
import { loadSeoToolRegistry } from "../seo-tools/load-registry";
import { scheduleDeferredOffpageAuthorityFlush } from "./offpage-request-authority-flush";

type Task = {
  candidate_id: number; domain: string; name: string; request_id: number; job_id: number;
  evidence: string | null; review_id: string | null; retry_only: boolean;
  deep: boolean; refresh: boolean; attempts: number; lease: string;
};

export async function scheduleReview(deps: AppDeps, id: number, deep: boolean, retryOnly = false) {
  const created = await deps.db.transaction(async tx => {
    if (retryOnly) {
      const [eligible] = await tx.execute<{seo: SeoFacts}>(sql`select facts->'seo' as seo from discovery_candidates where id=${id} for update`);
      if (!eligible || !needsOffpageRepair(eligible.seo)) return false;
    }
    const tasks = await tx.execute(sql`insert into offpage_tasks(candidate_id, deep, refresh)
      values (${id},${deep},true) on conflict do nothing returning candidate_id`);
    if (!tasks.length) return false;
    const queued = JSON.stringify({ status: "queued", deep, retryOnly, reviewId: randomUUID() });
    await tx.execute(sql`update discovery_candidates set facts = coalesce(facts,'{}') ||
      jsonb_build_object('seo', coalesce(nullif(facts->'seo','null'::jsonb),'{}') || jsonb_build_object('scan',${queued}::jsonb))
      where id=${id}`);
    return true;
  });
  kickOffpage(deps);
  return created;
}

// Serialize only admission, never network I/O. A crashed worker's lease expires;
// stale completions cannot overwrite a result from a newer lease.
async function claim(deps: AppDeps, capacity: number) {
  return deps.db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(725301)`);
    const [task] = await tx.execute<Task>(sql`
      with pick as (
        select candidate_id from offpage_tasks t
        join discovery_candidates c on c.id=t.candidate_id
        where t.ready_at <= now() and c.facts#>>'{seo,authorityPending}' is distinct from 'true' and
          (select count(*) from offpage_tasks a join discovery_candidates b on b.id=a.candidate_id
            where a.lease is not null and a.ready_at > now() and b.facts#>>'{seo,authorityPending}' is distinct from 'true') < ${capacity}
          and not exists (select 1 from offpage_tasks x join discovery_candidates d on d.id=x.candidate_id
            where d.domain=c.domain and x.lease is not null and x.ready_at>now())
        order by ready_at,candidate_id limit 1 for update of t skip locked
      )
      update offpage_tasks t set lease=${randomUUID()}::uuid, ready_at=now()+interval '5 minutes', attempts=t.attempts+1
      from discovery_candidates c, pick where t.candidate_id=pick.candidate_id and c.id=t.candidate_id
      returning t.*, c.domain,c.name,c.request_id,c.job_id,c.evidence,
        c.facts#>>'{seo,scan,reviewId}' as review_id,
        (c.facts#>>'{seo,scan,retryOnly}')='true' as retry_only`);
    if (task) await tx.execute(sql`update discovery_candidates set facts=jsonb_set(facts,'{seo,scan,status}','"running"')
      where id=${task.candidate_id} and facts#>>'{seo,scan,status}'='queued'`);
    return task;
  });
}

export function mergeReport(old: SeoFacts, report: SeoFacts | undefined, scan: SeoFacts["scan"]): SeoFacts {
  if (!report) return { ...old, scan };
  const seen = new Set(report.samples?.map(s => s.url));
  const history = [...(old.samples ?? []), ...(old.previousSamples ?? [])]
    .filter(s => !seen.has(s.url) && seen.add(s.url)).slice(0, 100);
  return {
    ...old,
    ...report,
    opr: report.opr ?? old.opr,
    ahrefsDr: report.ahrefsDr ?? old.ahrefsDr,
    opsProfileScore: report.opsProfileScore ?? old.opsProfileScore,
    offpageProviders: report.offpageProviders ? { ...old.offpageProviders, ...report.offpageProviders } : old.offpageProviders,
    offpageCompositeScore: report.offpageCompositeScore === undefined
      ? old.offpageCompositeScore : report.offpageCompositeScore,
    offpageAnalyzedAt: report.offpageAnalyzedAt ?? old.offpageAnalyzedAt,
    offpageCoverageNote: report.offpageCoverageNote ?? old.offpageCoverageNote,
    previousSamples: report.samples == null ? old.previousSamples : history,
    scan,
  };
}

async function processTask(deps: AppDeps, task: Task) {
  let report: SeoFacts | undefined;
  let error = "";
  let retryable = true;
  let authorityRetryOnly = false;
  const cancel = new AbortController();
  const checkCancelled = async () => {
    const [job] = await deps.db.execute(sql`select id from discovery_jobs where id=${task.job_id}
      and not cancel_requested and status <> 'cancelled'`);
    if (!job) cancel.abort();
  };
  const timer = task.refresh ? undefined : setInterval(() => {
    void checkCancelled().catch(() => cancel.abort());
  }, 3000);
  timer?.unref();
  try {
    if (!task.refresh) await checkCancelled();
    cancel.signal.throwIfAborted();
    const [prev] = await deps.db.select({ facts: discoveryCandidates.facts })
      .from(discoveryCandidates).where(eq(discoveryCandidates.id, task.candidate_id)).limit(1);
    const prevSeo = (prev?.facts as unknown as CandidateFacts | undefined)?.seo;
    const registry = await loadSeoToolRegistry(deps);
    const retryAuthority = task.retry_only
      && prevSeo?.offpageProviders?.serper_search?.state === "completed"
      && offpageAuthorityProvidersNeedingRetry(prevSeo.offpageProviders).length > 0;
    if (retryAuthority && prevSeo) {
      authorityRetryOnly = true;
      report = (await runCandidateOffpageAnalysis(deps, {
        domain: task.domain,
        name: task.name,
        existing: prevSeo,
        registry,
        signal: AbortSignal.any([cancel.signal, AbortSignal.timeout(240_000)]),
        jobId: task.job_id,
        requestId: task.request_id,
        mode: "authority_retry",
        phase5: true,
        refresh: true,
        deep: task.deep,
      })).facts;
    } else {
      if (task.name === task.domain) {
        await resolveStorefrontNames([task], cancel.signal);
        cancel.signal.throwIfAborted();
        if (task.name !== task.domain) {
          await deps.db.execute(sql`update discovery_candidates c set name=${task.name}
            from offpage_tasks t where c.id=${task.candidate_id} and t.candidate_id=c.id
            and t.lease=${task.lease}::uuid and c.name=c.domain`);
        }
      }
      const result = await attachSeoFacts(deps, [{
        domain: task.domain, name: task.name, set: s => { report = s; }, fail: reason => { error = reason; },
      }], AbortSignal.any([cancel.signal, AbortSignal.timeout(240_000)]), undefined, {
        purpose: "discovery_backlink", phase5: true, requestId: task.request_id,
        reviewKey: task.review_id ?? task.lease, jobId: task.job_id, deep: task.deep, refresh: task.refresh,
        activityHint: task.evidence?.match(/·\s*شاهد:\s*([^·]+)/u)?.[1]?.trim(),
        deferAuthorityBatch: true,
        registry,
      });
      retryable = !result.noSearch && !/اعتبار|بودجه|تعرفه|سقف/.test(error);
    }
  } catch { error = "ارتباط با منبع بررسی قطع شد."; }
  finally { clearInterval(timer); }
  if (cancel.signal.aborted) {
    retryable = false;
    error = "بررسی متوقف شد. وضعیت کشف را بررسی کنید.";
  }
  if (!report && (task.refresh || !retryable || task.attempts >= 3) && !authorityRetryOnly && !cancel.signal.aborted) {
    report = { offpageProviders: { serper_search: { state: "failed", message: error, at: new Date().toISOString() } },
      offpageCoverageNote: error };
  }
  const materiallyIncomplete = report?.coverage
    ? offpageCoverageIsMateriallyIncomplete(report.coverage) : false;
  const providerPartial = deriveOffpageScanStatusFromProviders(report?.offpageProviders) === "partial";
  const partial = materiallyIncomplete || providerPartial;
  const retry = retryable && !task.refresh && !report && task.attempts < 3;
  const status = retry ? "queued" : !report || deriveOffpageScanStatusFromProviders(report.offpageProviders) === "failed" ? "failed" : partial ? "partial" : "done";
  const pendingRetry = authorityRetryOnly && Object.values(report?.offpageProviders ?? {}).some(p => p?.state === "retry_pending");
  const defer = !!(report || task.refresh) && !retry && (!authorityRetryOnly || pendingRetry) && !cancel.signal.aborted;
  const cov = report?.coverage;
  const reason = partial
    ? (cov && cov.successful < cov.queries && cov.failed === 0
      ? `${cov.queries - cov.successful} جست‌وجو ناموفق بود؛ ${cov.pages} صفحهٔ رسانه خوانده شد.`
      : cov && cov.failed > 0
        ? `${cov.failed} صفحهٔ رسانه خوانده نشد؛ ${cov.successful} از ${cov.queries} جست‌وجو موفق بود.`
        : "برخی جست‌وجوها یا صفحات رسانه پاسخ ندادند.")
    : error || undefined;
  await deps.db.transaction(async tx => {
    const [locked] = await tx.execute(sql`select candidate_id from offpage_tasks
      where candidate_id=${task.candidate_id} and lease=${task.lease}::uuid for update`);
    if (!locked) return;
    const [row] = await tx.select({ facts: discoveryCandidates.facts, config: discoveryJobs.profileSnapshot })
      .from(discoveryCandidates).innerJoin(discoveryJobs, eq(discoveryJobs.id, discoveryCandidates.jobId))
      .where(eq(discoveryCandidates.id, task.candidate_id)).for("update", { of: discoveryCandidates });
    const facts = (row.facts ?? {}) as unknown as CandidateFacts;
    facts.seo = mergeReport(facts.seo ?? {}, report, { status, deep: task.deep, reason,
      retryAt: retry ? new Date(Date.now() + 5000 * task.attempts).toISOString() : undefined });
    if (defer) {
      facts.seo.authorityPending = true;
      facts.seo.offpageCompositeScore = null;
      if (pendingRetry && facts.seo.scan) {
        facts.seo.scan.status = "queued";
        facts.seo.scan.retryAt = new Date(Date.now() + 15_000).toISOString();
      }
    }
    facts.seoNote = partial ? (reason ?? null) : null;
    if (retry || pendingRetry) facts.seoActivityStatus = "queued";
    else if (!report) facts.seoActivityStatus = "failed";
    else {
      const hosts = facts.seo.referringHosts ?? 0;
      const samples = facts.seo.samples?.length ?? 0;
      facts.seoActivityStatus = hosts || samples ? "completed_with_evidence" : "completed_no_evidence";
    }
    const scores = scoreOffpage(facts, row.config);
    await tx.update(discoveryCandidates).set({ ...scores, facts: facts as unknown as Record<string, unknown> })
      .where(eq(discoveryCandidates.id, task.candidate_id));
    if (retry) await tx.execute(sql`update offpage_tasks set lease=null, ready_at=now()+${5 * task.attempts} * interval '1 second'
      where candidate_id=${task.candidate_id}`);
    else if (defer) await tx.execute(sql`update offpage_tasks set lease=null,
      ready_at=now()+${pendingRetry ? 15 : 0} * interval '1 second', attempts=${pendingRetry ? 1 : 0}
      where candidate_id=${task.candidate_id}`);
    else await tx.execute(sql`delete from offpage_tasks where candidate_id=${task.candidate_id}`);
  });
  if (defer) scheduleDeferredOffpageAuthorityFlush(deps);
}

const pumps = new WeakSet<AppDeps>();
const scheduled = new WeakMap<AppDeps, ReturnType<typeof setTimeout>>();
function refill(deps: AppDeps) {
  if (scheduled.has(deps)) return;
  scheduled.set(deps, setTimeout(() => {
    scheduled.delete(deps);
    kickOffpage(deps);
  }, 50).unref());
}

// Once the durable queue is empty, wait for the last admission check before closing the pool.
export function offpageAdmissionIdle(deps: AppDeps) {
  return !scheduled.has(deps) && !pumps.has(deps);
}
export function kickOffpage(deps: AppDeps) {
  if (pumps.has(deps)) return;
  pumps.add(deps);
  void (async () => {
    const capacity = offpageCapacity(deps, await readSetting(deps.db, "discovery.offpageWorkers"));
    for (let i = 0; i < capacity; i++) {
      const task = await claim(deps, capacity);
      if (!task) return;
      void processTask(deps, task).catch(e => console.error("offpage task", e))
        .finally(() => refill(deps));
    }
  })().catch(e => console.error("offpage admission", e)).finally(() => {
    pumps.delete(deps);
    scheduleDeferredOffpageAuthorityFlush(deps);
  });
}
