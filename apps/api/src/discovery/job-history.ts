import { and, ne, desc, eq, inArray, sql } from "drizzle-orm";
import { DISCOVERY_ANALYSIS_MODE_LABELS, sanitizeConfig, type DiscoveryActiveOwner, type DiscoveryJobHistoryItem } from "@triboon/shared";
import type { Db } from "../db/client";
import { discoveryJobs, users } from "../db/schema";

export type DiscoveryJobsContext = {
  jobHistory: DiscoveryJobHistoryItem[];
  jobsById: Record<number, { startedAt: string; finishedAt: string | null; startedByName: string | null; status: string; analysisModeLabel: string | null }>;
  activeOwners: DiscoveryActiveOwner[];
};

// Enrichment jobs share the queue but never define a discovery run or its origins.
export function discoveryRunsForRequest(requestId: number) {
  return and(eq(discoveryJobs.requestId, requestId), ne(discoveryJobs.kind, "candidate_enrichment"), ne(discoveryJobs.kind, "catalog"));
}

export async function loadDiscoveryJobsContext(db: Db, requestId: number, limit = 25): Promise<DiscoveryJobsContext> {
  const jobs = await db
    .select({
      id: discoveryJobs.id,
      status: discoveryJobs.status,
      kind: discoveryJobs.kind,
      startedAt: discoveryJobs.startedAt,
      finishedAt: discoveryJobs.finishedAt,
      startedBy: discoveryJobs.startedBy,
      profileSnapshot: discoveryJobs.profileSnapshot,
    })
    .from(discoveryJobs)
    .where(discoveryRunsForRequest(requestId))
    .orderBy(desc(discoveryJobs.id))
    .limit(limit);

  const uids = [...new Set(jobs.map((j) => j.startedBy).filter((x): x is string => !!x))];
  const userRows = uids.length
    ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, uids))
    : [];
  const byUser = new Map(userRows.map((u) => [u.id, u.name]));

  const jobIds = jobs.map((j) => j.id);
  const counts = jobIds.length
    ? await db.execute<{ job_id: number; pending: number; approved: number; total: number }>(sql`
        select job_id,
          count(*) filter (where status = 'pending')::int pending,
          count(*) filter (where status = 'approved')::int approved,
          count(*)::int total
        from discovery_candidates
        where request_id = ${requestId} and job_id in (${sql.join(jobIds.map((id) => sql`${id}`), sql`, `)})
        group by job_id`)
    : [];
  const countByJob = new Map(counts.map((c) => [c.job_id, c]));

  const jobHistory: DiscoveryJobHistoryItem[] = jobs.map((j) => {
    const snap = j.profileSnapshot ? sanitizeConfig(j.profileSnapshot) : null;
    const mode = snap?.discoveryRun?.analysisMode;
    const modeLabel =
      snap?.discoveryRun?.analysisExecution?.modeLabel
      ?? (mode ? DISCOVERY_ANALYSIS_MODE_LABELS[mode] : null);
  return {
    id: j.id,
    status: j.status,
    kind: j.kind,
    startedAt: j.startedAt.toISOString(),
    finishedAt: j.finishedAt?.toISOString() ?? null,
    startedById: j.startedBy,
    startedByName: j.startedBy ? byUser.get(j.startedBy) ?? null : null,
    pendingCount: countByJob.get(j.id)?.pending ?? 0,
    pipelineCount: countByJob.get(j.id)?.approved ?? 0,
    resultCount: countByJob.get(j.id)?.total ?? 0,
    analysisModeLabel: modeLabel,
  };
  });

  const jobsById = Object.fromEntries(
    jobHistory.map((j) => [
      j.id,
      {
        startedAt: j.startedAt,
        finishedAt: j.finishedAt,
        startedByName: j.startedByName,
        status: j.status,
        analysisModeLabel: j.analysisModeLabel ?? null,
      },
    ]),
  ) as DiscoveryJobsContext["jobsById"];

  const activeRows = await db.execute<{ id: string; name: string; n: number }>(sql`
    select u.id, u.name, count(*)::int n
    from leads l
    join users u on u.id = l.owner_id
    where l.request_id = ${requestId} and l.archived_at is null and l.stage not in ('won', 'lost')
    group by u.id, u.name
    order by n desc, u.name`);

  return {
    jobHistory,
    jobsById,
    activeOwners: activeRows.map((o) => ({ id: o.id, name: o.name, leadCount: o.n })),
  };
}