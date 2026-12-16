import { eq, sql } from "drizzle-orm";
import {
  scoreExternalCompositeFromSeoFacts,
  stampOffpageAnalysisMeta,
  type CandidateFacts,
  type SeoFacts,
} from "@triboon/shared";
import type { AppDeps } from "../context";
import { discoveryCandidates, discoveryJobs } from "../db/schema";
import { runAuthorityProvidersBatch } from "../seo-tools/offpage-authority-batch";
import { loadSeoToolRegistry } from "../seo-tools/load-registry";
import { scoreOffpage } from "./offpage-score";

type Queued = { candidateId: number; domain: string };

const queues = new WeakMap<AppDeps, Map<number, Queued[]>>();
const flushTimers = new WeakMap<AppDeps, ReturnType<typeof setTimeout>>();
const flushing = new WeakMap<AppDeps, boolean>();

export function scheduleDeferredOffpageAuthorityFlush(deps: AppDeps) {
  if (flushTimers.has(deps)) return;
  const t = setTimeout(() => {
    flushTimers.delete(deps);
    void flushDeferredOffpageAuthority(deps);
  }, 120);
  t.unref?.();
  flushTimers.set(deps, t);
}

export function queueDeferredOffpageAuthority(deps: AppDeps, requestId: number, candidateId: number, domain: string) {
  let byRequest = queues.get(deps);
  if (!byRequest) {
    byRequest = new Map();
    queues.set(deps, byRequest);
  }
  const list = byRequest.get(requestId) ?? [];
  if (!list.some((r) => r.candidateId === candidateId)) list.push({ candidateId, domain });
  byRequest.set(requestId, list);
}

export async function flushDeferredOffpageAuthority(deps: AppDeps): Promise<void> {
  if (flushing.get(deps)) return;
  const byRequest = queues.get(deps);
  if (!byRequest?.size) return;
  const [{ c: pendingTasks }] = await deps.db.execute<{ c: number }>(
    sql`select count(*)::int as c from offpage_tasks`,
  );
  if ((pendingTasks ?? 0) > 0) {
    scheduleDeferredOffpageAuthorityFlush(deps);
    return;
  }
  flushing.set(deps, true);
  const snapshot = new Map(byRequest);
  queues.set(deps, new Map());
  try {
  const registry = await loadSeoToolRegistry(deps);
  for (const [requestId, rows] of [...snapshot.entries()]) {
    if (!rows.length) continue;
    const domains = rows.map((r) => r.domain);
    const { byDomain } = await runAuthorityProvidersBatch(deps, domains, registry, undefined, { phase5: true, jobId: requestId });
    for (const row of rows) {
      const patch = byDomain.get(row.domain.toLowerCase().replace(/^www\./, ""))
        ?? byDomain.get(row.domain);
      if (!patch) continue;
      await deps.db.transaction(async (tx) => {
        const [cand] = await tx
          .select({ facts: discoveryCandidates.facts, jobId: discoveryCandidates.jobId })
          .from(discoveryCandidates)
          .where(eq(discoveryCandidates.id, row.candidateId))
          .for("update");
        if (!cand) return;
        const facts = (cand.facts ?? {}) as unknown as CandidateFacts;
        const seo = (facts.seo ?? {}) as SeoFacts;
        const merged = stampOffpageAnalysisMeta(
          {
            ...seo,
            ...patch.patch,
            offpageProviders: { ...(seo.offpageProviders ?? {}), ...patch.providers },
            offpageCompositeScore: scoreExternalCompositeFromSeoFacts({ ...seo, ...patch.patch }),
          },
          { ...(seo.offpageProviders ?? {}), ...patch.providers },
        );
        facts.seo = merged;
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
      });
    }
  }
  } finally {
    flushing.set(deps, false);
    const leftover = queues.get(deps);
    if (leftover?.size) scheduleDeferredOffpageAuthorityFlush(deps);
  }
}

export function resetDeferredOffpageAuthority(deps: AppDeps) {
  const t = flushTimers.get(deps);
  if (t) clearTimeout(t);
  flushTimers.delete(deps);
  queues.delete(deps);
}