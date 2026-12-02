import { sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { audit } from "./audit";
import { unpipelineLead } from "./lead-pipeline";
import { unpipelineBusinessBlockers } from "./unpipeline-guard";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type ArchiveStaleTarget = "stale_rule" | "lead_ids" | "noop";

export type ArchiveStaleOpts = {
  days: number;
  target: ArchiveStaleTarget;
  leadIds?: string[];
  reason: string;
};

export function staleLeadCondition(opts: ArchiveStaleOpts, sinceIso: string) {
  if (opts.target === "noop") return sql`false`;
  const base = sql`l.archived_at is null and l.stage not in ('won','lost')`;
  if (opts.target === "lead_ids" && opts.leadIds?.length) {
    const forced = sql`l.id in (${sql.join(opts.leadIds.map((x) => sql`${x}::uuid`), sql`, `)})`;
    return sql`${base} and ${forced}`;
  }
  if (opts.target !== "stale_rule") return sql`false`;
  return sql`${base} and (
    l.created_at < ${sinceIso}::timestamptz
    and not exists (select 1 from call_logs x where x.lead_id = l.id and x.called_at >= ${sinceIso}::timestamptz)
    and not exists (select 1 from lead_notes x where x.lead_id = l.id and x.created_at >= ${sinceIso}::timestamptz)
    and not exists (select 1 from lead_events x where x.lead_id = l.id and x.at >= ${sinceIso}::timestamptz)
    and not exists (select 1 from lead_meetings x where x.lead_id = l.id and x.updated_at >= ${sinceIso}::timestamptz))`;
}

export async function countStaleLeads(db: Conn, opts: ArchiveStaleOpts, sinceIso: string) {
  const stale = staleLeadCondition(opts, sinceIso);
  const [cnt] = await db.execute<{ archive: number; keep: number; due_keep: number }>(sql`
    select count(*) filter (where ${stale})::int archive,
           count(*) filter (where l.archived_at is null and l.stage not in ('won','lost') and not (${stale}))::int keep,
           count(*) filter (where l.archived_at is null and l.stage not in ('won','lost') and not (${stale}) and l.next_follow_up_at <= now())::int due_keep
    from leads l`);
  return cnt ?? { archive: 0, keep: 0, due_keep: 0 };
}

type Conn = Db | Tx;

export async function listStaleLeadIds(db: Conn, opts: ArchiveStaleOpts, sinceIso: string) {
  const stale = staleLeadCondition(opts, sinceIso);
  const rows = await db.execute<{ id: string }>(sql`select l.id from leads l where ${stale}`);
  return rows.map((r) => r.id);
}

export async function runArchiveStale(
  tx: Tx,
  actorId: string,
  opts: ArchiveStaleOpts,
  sinceIso: string,
): Promise<{ archived: string[]; blocked: { id: string; code: string; message: string }[] }> {
  if (opts.target === "noop") return { archived: [], blocked: [] };
  const ids = await listStaleLeadIds(tx, opts, sinceIso);
  const archived: string[] = [];
  const blocked: { id: string; code: string; message: string }[] = [];
  for (const id of ids) {
    const blockers = await unpipelineBusinessBlockers(tx, id);
    if (blockers.length) {
      blocked.push({ id, code: blockers[0]!.code, message: blockers[0]!.message });
      continue;
    }
    const lead = await unpipelineLead(tx, id, actorId, { reason: opts.reason });
    if (lead) archived.push(id);
  }
  await audit(tx, {
    actorId,
    action: "archive_stale",
    entity: "lead",
    after: { days: opts.days, archived: archived.length, blocked: blocked.length, forced: opts.leadIds?.length ?? 0 },
  });
  return { archived, blocked };
}