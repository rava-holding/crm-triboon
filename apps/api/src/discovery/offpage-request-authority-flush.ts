import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { CandidateFacts, SeoFacts, OffpageProviderId, OffpageProviderRuns } from "@triboon/shared";
import type { AppDeps } from "../context";
import { discoveryCandidates, discoveryJobs } from "../db/schema";
import { type DomainAuthorityPatch, runAuthorityProvidersBatch } from "../seo-tools/offpage-authority-batch";
import { mergeAuthorityIntoFacts, scanStatusAfterOffpageMerge } from "../seo-tools/offpage-orchestrator";
import { loadSeoToolRegistry } from "../seo-tools/load-registry";
import { scoreOffpage } from "./offpage-score";

const authorityIds = ["open_pagerank", "ahrefs_dr", "openpagescore"] as const;
const MAX_ATTEMPTS = 3;
type Claim = { candidateId: number; domain: string; jobId: number; attempts: number; providers: OffpageProviderRuns | null };

function pendingProviders(runs?: OffpageProviderRuns | null) {
  return authorityIds.filter(id => runs?.[id]?.state === "retry_pending");
}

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
    const rows = await deps.db.execute<Claim>(sql`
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
        select t.candidate_id, c.domain, c.job_id, c.facts#>'{seo,offpageProviders}' providers from offpage_tasks t
        join discovery_candidates c on c.id=t.candidate_id join eligible e on e.job_id=c.job_id
        where t.ready_at<=now() and c.facts#>>'{seo,authorityPending}'='true'
        order by t.ready_at limit ${AUTHORITY_BATCH_SIZE} for update of t skip locked
      )
      update offpage_tasks t set lease=${lease}::uuid, ready_at=now()+interval '5 minutes', attempts=attempts+1
      from picked p where p.candidate_id=t.candidate_id
      returning t.candidate_id as "candidateId", p.domain, p.job_id as "jobId", t.attempts, p.providers`);
    if (!rows.length) return;
    const groups = new Map<string, { ids: OffpageProviderId[]; domains: string[] }>();
    for (const row of rows) {
      const ids = row.attempts > 1 ? pendingProviders(row.providers) : [];
      const key = ids.join(",");
      const group = groups.get(key) ?? { ids, domains: [] };
      group.domains.push(row.domain);
      groups.set(key, group);
    }
    const byDomain = new Map<string, DomainAuthorityPatch>();
    const registry = await loadSeoToolRegistry(deps).catch(() => null);
    for (const { ids, domains } of groups.values()) {
      if (!registry) break;
      try {
        const batch = await runAuthorityProvidersBatch(deps, domains, registry, undefined, {
          phase5: true, jobId: rows[0]!.jobId, onlyProviders: ids.length ? ids : undefined,
        });
        for (const [domain, patch] of batch.byDomain) byDomain.set(domain, patch);
      } catch {
        console.error("Authority batch unavailable", rows[0]!.jobId, ids);
      }
    }
    for (const row of rows) {
      const patch = byDomain.get(row.domain.toLowerCase().replace(/^www\./, ""))
        ?? byDomain.get(row.domain) ?? { patch: {}, providers: {} };
      const prior = row.attempts > 1 ? pendingProviders(row.providers) : [];
      if (!Object.keys(patch.providers).length) {
        for (const id of prior.length ? prior : authorityIds) {
          patch.providers[id] = { state: "retry_pending", message: "پاسخ سرویس دریافت نشد" };
        }
      }
      const pending = pendingProviders(patch.providers);
      const retry = pending.length > 0 && row.attempts < MAX_ATTEMPTS;
      const delay = 15 * row.attempts;
      for (const id of pending) {
        patch.providers[id] = { ...patch.providers[id], retryCount: row.attempts - 1, state: retry ? "retry_pending" : "failed" };
      }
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
        if (scan) {
          delete scan.retryAt;
          if (retry) {
            scan.status = "queued";
            scan.retryAt = new Date(Date.now() + delay * 1000).toISOString();
          }
        }
        facts.seo = scan ? { ...merged, scan } : merged;
        if (retry) {
          facts.seo.authorityPending = true;
          facts.seo.offpageCompositeScore = null;
          facts.seoActivityStatus = "queued";
        } else if (scan) {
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
        if (retry) await tx.execute(sql`update offpage_tasks set lease=null,
          ready_at=now()+${delay} * interval '1 second' where candidate_id=${row.candidateId}`);
        else await tx.execute(sql`delete from offpage_tasks where candidate_id=${row.candidateId}`);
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
