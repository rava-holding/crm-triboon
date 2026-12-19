import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { CandidateFacts, SeoFacts } from "@triboon/shared";
import type { AppDeps } from "../context";
import { discoveryCandidates, discoveryJobs } from "../db/schema";
import { runAuthorityProvidersBatch } from "../seo-tools/offpage-authority-batch";
import { mergeAuthorityIntoFacts, scanStatusAfterOffpageMerge } from "../seo-tools/offpage-orchestrator";
import { loadSeoToolRegistry } from "../seo-tools/load-registry";
import { scoreOffpage } from "./offpage-score";

const AUTHORITY_BATCH_SIZE = 20;
const flushTimers = new WeakMap<AppDeps, ReturnType<typeof setTimeout>>();
const flushing = new WeakMap<AppDeps, boolean>();

export function scheduleDeferredOffpageAuthorityFlush(deps: AppDeps) {
  if (flushTimers.has(deps)) return;
  const t = setTimeout(() => {
    flushTimers.delete(deps);
    void flushDeferredOffpageAuthority(deps).catch(e => console.error("offpage authority", e));
  }, 120);
  t.unref?.();
  flushTimers.set(deps, t);
}

// Keep the task until the authority patch and scores commit together. An expired
// lease resumes this phase without repeating the paid evidence searches.
export async function flushDeferredOffpageAuthority(deps: AppDeps): Promise<void> {
  if (flushing.get(deps)) return;
  flushing.set(deps, true);
  try {
    const lease = randomUUID();
    const rows = await deps.db.execute<{ candidateId: number; domain: string; jobId: number }>(sql`
      with eligible as (
        select c.job_id, min(t.ready_at) oldest
        from offpage_tasks t join discovery_candidates c on c.id=t.candidate_id
        where t.ready_at<=now() and c.facts#>>'{seo,authorityPending}'='true'
        group by c.job_id
        having count(*)>=${AUTHORITY_BATCH_SIZE} or min(t.ready_at)<=now()-interval '10 seconds'
          or not exists (select 1 from offpage_tasks q join discovery_candidates d on d.id=q.candidate_id
            where d.job_id=c.job_id and d.facts#>>'{seo,authorityPending}' is distinct from 'true')
        order by oldest limit 1
      ), picked as (
        select t.candidate_id, c.domain, c.job_id from offpage_tasks t
        join discovery_candidates c on c.id=t.candidate_id join eligible e on e.job_id=c.job_id
        where t.ready_at<=now() and c.facts#>>'{seo,authorityPending}'='true'
        order by t.ready_at limit ${AUTHORITY_BATCH_SIZE} for update of t skip locked
      )
      update offpage_tasks t set lease=${lease}::uuid, ready_at=now()+interval '5 minutes', attempts=attempts+1
      from picked p where p.candidate_id=t.candidate_id
      returning t.candidate_id as "candidateId", p.domain, p.job_id as "jobId"`);
    if (!rows.length) return;
    const registry = await loadSeoToolRegistry(deps);
    const domains = rows.map((r) => r.domain);
    const { byDomain } = await runAuthorityProvidersBatch(deps, domains, registry, undefined, { phase5: true, jobId: rows[0]!.jobId });
    for (const row of rows) {
      const patch = byDomain.get(row.domain.toLowerCase().replace(/^www\./, ""))
        ?? byDomain.get(row.domain);
      if (!patch) continue;
      await deps.db.transaction(async (tx) => {
        const [owned] = await tx.execute(sql`select candidate_id from offpage_tasks
          where candidate_id=${row.candidateId} and lease=${lease}::uuid for update`);
        if (!owned) return;
        const [cand] = await tx
          .select({ facts: discoveryCandidates.facts, jobId: discoveryCandidates.jobId })
          .from(discoveryCandidates)
          .where(eq(discoveryCandidates.id, row.candidateId))
          .for("update");
        if (!cand) return;
        const facts = (cand.facts ?? {}) as unknown as CandidateFacts;
        const seo = (facts.seo ?? {}) as SeoFacts;
        delete seo.authorityPending;
        const merged = mergeAuthorityIntoFacts(seo, patch);
        const scan = scanStatusAfterOffpageMerge(merged, seo.scan);
        facts.seo = scan ? { ...merged, scan } : merged;
        if (scan) {
          facts.seoActivityStatus = scan.status !== "done" ? "failed"
            : merged.referringHosts || merged.samples?.length ? "completed_with_evidence" : "completed_no_evidence";
        }
        const [job] = await tx
          .select({ profileSnapshot: discoveryJobs.profileSnapshot })
          .from(discoveryJobs)
          .where(eq(discoveryJobs.id, cand.jobId))
          .limit(1);
        const scores = scoreOffpage(facts, job?.profileSnapshot ?? null);
        await tx.update(discoveryCandidates).set({
          facts: facts as unknown as Record<string, unknown>,
          ...scores,
        }).where(eq(discoveryCandidates.id, row.candidateId));
        await tx.execute(sql`delete from offpage_tasks where candidate_id=${row.candidateId}`);
      });
    }
    scheduleDeferredOffpageAuthorityFlush(deps);
  } finally {
    flushing.set(deps, false);
  }
}

export function resetDeferredOffpageAuthority(deps: AppDeps) {
  const t = flushTimers.get(deps);
  if (t) clearTimeout(t);
  flushTimers.delete(deps);
}
