import { sql } from "drizzle-orm";
import type { EnrichmentSectionId } from "@triboon/shared";
import type { AppDeps } from "../../context";
import type { Db } from "../../db/client";
import { readSetting } from "../../routes/settings";

export const SECTION_LEASE_SEC = 60;
export const SECTION_RECLAIM_BACKOFF_SEC = 15;
export const SECTION_MAX_CLAIM_ATTEMPTS = 3;

export type SectionRunRow = {
  id: number;
  candidateId: number;
  section: string;
  inputHash: string;
  fenceToken: string;
  attempt: number;
  owner: string;
};

export async function isEnrichmentSectionLeasesEnabled(deps: AppDeps): Promise<boolean> {
  const env = process.env.ENRICHMENT_SECTION_LEASES;
  if (env === "0" || env === "false") return false;
  if (env === "1" || env === "true") return true;
  return (await readSetting(deps.db, "discovery.enrichmentSectionLeases")) === true;
}

export function enrichmentWorkerId(): string {
  const base = process.env.ENRICHMENT_WORKER_ID ?? process.env.HOSTNAME ?? "worker";
  return `${base}:${process.pid}`;
}

export function enrichmentProviderIdempotencyKey(
  candidateId: number,
  section: string,
  callIndex: number,
  inputHash: string,
): string {
  return `enrich|${candidateId}|${section}|${callIndex}|${inputHash}`;
}

export async function ensureSectionRunsQueued(
  db: Db,
  opts: {
    candidateId: number;
    sections: EnrichmentSectionId[];
    inputHash: string;
    jobId?: number;
  },
): Promise<void> {
  for (const section of opts.sections) {
    await db.execute(sql`
      insert into enrichment_section_runs (candidate_id, section, input_hash, status, job_id, expires_at)
      select ${opts.candidateId}, ${section}, ${opts.inputHash}, 'queued', ${opts.jobId ?? null}, null
      where not exists (
        select 1 from enrichment_section_runs r
        where r.candidate_id = ${opts.candidateId}
          and r.section = ${section}
          and r.status in ('queued', 'running', 'uncertain', 'done')
      )
    `);
  }
}

export async function reclaimExpiredSectionRuns(db: Db): Promise<number> {
  const rows = await db.execute<{ id: number }>(sql`
    update enrichment_section_runs as r
    set status = case
          when exists (
            select 1 from enrichment_provider_calls c
            where c.section_run_id = r.id
              and c.dispatch_state = 'dispatched'
              and c.terminal_state is null
          ) then 'uncertain'
          else 'queued'
        end,
        owner = null,
        fence_token = null,
        heartbeat_at = null,
        expires_at = null,
        not_before = case
          when exists (
            select 1 from enrichment_provider_calls c
            where c.section_run_id = r.id
              and c.dispatch_state = 'dispatched'
              and c.terminal_state is null
          ) then null
          else now() + make_interval(secs => ${SECTION_RECLAIM_BACKOFF_SEC})
        end
    where r.status = 'running'
      and r.expires_at is not null
      and r.expires_at < now()
    returning r.id
  `);
  return rows.length;
}

async function markSectionFailedIfExhausted(db: Db, runId: number): Promise<boolean> {
  const rows = await db.execute<{ ok: boolean }>(sql`
    update enrichment_section_runs r
    set status = 'failed',
        owner = null,
        fence_token = null,
        heartbeat_at = null,
        expires_at = null,
        finished_at = now(),
        error = coalesce(r.error, 'سقف تلاش section')
    where r.id = ${runId}
      and r.attempt >= ${SECTION_MAX_CLAIM_ATTEMPTS}
      and not exists (
        select 1 from enrichment_provider_calls c
        where c.section_run_id = r.id
          and c.dispatch_state = 'dispatched'
          and c.terminal_state is null
      )
    returning true as ok
  `);
  return !!rows[0]?.ok;
}

export async function claimSectionRunForCandidate(
  db: Db,
  worker: string,
  candidateId: number,
  section: EnrichmentSectionId,
): Promise<SectionRunRow | null> {
  const claimed = await db.execute<{
    id: number;
    candidate_id: number;
    section: string;
    input_hash: string;
    fence_token: string;
    attempt: number;
    owner: string;
  }>(sql`
    update enrichment_section_runs as r
    set status = 'running',
        owner = ${worker},
        fence_token = gen_random_uuid(),
        heartbeat_at = now(),
        expires_at = now() + make_interval(secs => ${SECTION_LEASE_SEC}),
        attempt = r.attempt + 1
    where r.id = (
      select id from enrichment_section_runs
      where candidate_id = ${candidateId}
        and section = ${section}
        and status = 'queued'
        and (not_before is null or not_before <= now())
      order by id
      for update skip locked
      limit 1
    )
    returning r.id, r.candidate_id, r.section, r.input_hash, r.fence_token::text, r.attempt, r.owner
  `);
  const row = claimed[0];
  if (!row) return null;
  if (row.attempt > SECTION_MAX_CLAIM_ATTEMPTS) {
    await markSectionFailedIfExhausted(db, row.id);
    return null;
  }
  return {
    id: row.id,
    candidateId: row.candidate_id,
    section: row.section,
    inputHash: row.input_hash,
    fenceToken: row.fence_token,
    attempt: row.attempt,
    owner: row.owner,
  };
}

export async function claimNextSectionRun(db: Db, worker: string): Promise<SectionRunRow | null> {
  const claimed = await db.execute<{
    id: number;
    candidate_id: number;
    section: string;
    input_hash: string;
    fence_token: string;
    attempt: number;
    owner: string;
  }>(sql`
    update enrichment_section_runs as r
    set status = 'running',
        owner = ${worker},
        fence_token = gen_random_uuid(),
        heartbeat_at = now(),
        expires_at = now() + make_interval(secs => ${SECTION_LEASE_SEC}),
        attempt = r.attempt + 1
    where r.id = (
      select id from enrichment_section_runs
      where status = 'queued'
        and (not_before is null or not_before <= now())
      order by id
      for update skip locked
      limit 1
    )
    returning r.id, r.candidate_id, r.section, r.input_hash, r.fence_token::text, r.attempt, r.owner
  `);
  const row = claimed[0];
  if (!row) return null;
  if (row.attempt > SECTION_MAX_CLAIM_ATTEMPTS) {
    await markSectionFailedIfExhausted(db, row.id);
    return null;
  }
  return {
    id: row.id,
    candidateId: row.candidate_id,
    section: row.section,
    inputHash: row.input_hash,
    fenceToken: row.fence_token,
    attempt: row.attempt,
    owner: row.owner,
  };
}

export async function heartbeatSectionRun(db: Db, runId: number, worker: string, fenceToken: string): Promise<boolean> {
  const rows = await db.execute<{ id: number }>(sql`
    update enrichment_section_runs
    set heartbeat_at = now(),
        expires_at = now() + make_interval(secs => ${SECTION_LEASE_SEC})
    where id = ${runId}
      and owner = ${worker}
      and fence_token = ${fenceToken}::uuid
      and status = 'running'
    returning id
  `);
  return rows.length > 0;
}

export async function assertSectionRunFence(
  db: Db,
  runId: number,
  worker: string,
  fenceToken: string,
): Promise<boolean> {
  const rows = await db.execute<{ id: number }>(sql`
    select id from enrichment_section_runs
    where id = ${runId}
      and status = 'running'
      and owner = ${worker}
      and fence_token = ${fenceToken}::uuid
      and expires_at > now()
    for update
  `);
  return rows.length > 0;
}

export async function finishSectionRun(
  db: Db,
  runId: number,
  worker: string,
  fenceToken: string,
  status: "done" | "failed" | "uncertain" | "cancelled",
  error?: string | null,
): Promise<boolean> {
  const rows = await db.execute<{ id: number }>(sql`
    update enrichment_section_runs
    set status = ${status},
        error = ${error ?? null},
        finished_at = now(),
        owner = null,
        fence_token = null,
        heartbeat_at = null,
        expires_at = null
    where id = ${runId}
      and owner = ${worker}
      and fence_token = ${fenceToken}::uuid
      and status = 'running'
    returning id
  `);
  return rows.length > 0;
}

/** آخرین وضعیت section برای resume پس از reclaim — done/uncertain بدون claim مجدد */
export async function sectionRunBlocksLeaseClaim(
  db: Db,
  candidateId: number,
  section: string,
): Promise<"done" | "uncertain" | null> {
  const rows = await db.execute<{ status: string }>(sql`
    select status from enrichment_section_runs
    where candidate_id = ${candidateId} and section = ${section}
    order by id desc
    limit 1
  `);
  const st = rows[0]?.status;
  if (st === "done") return "done";
  if (st === "uncertain") return "uncertain";
  return null;
}

export async function releaseSectionRunsForJob(db: Db, jobId: number): Promise<void> {
  await db.execute(sql`
    update enrichment_section_runs r
    set status = case
          when exists (
            select 1 from enrichment_provider_calls c
            where c.section_run_id = r.id
              and c.dispatch_state = 'dispatched'
              and c.terminal_state is null
          ) then 'uncertain'
          else 'queued'
        end,
        owner = null,
        fence_token = null,
        heartbeat_at = null,
        expires_at = null,
        not_before = case
          when exists (
            select 1 from enrichment_provider_calls c
            where c.section_run_id = r.id
              and c.dispatch_state = 'dispatched'
              and c.terminal_state is null
          ) then null
          else now() + make_interval(secs => ${SECTION_RECLAIM_BACKOFF_SEC})
        end
    where r.job_id = ${jobId}
      and r.status = 'running'
  `);
}