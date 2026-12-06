import { sql } from "drizzle-orm";
import type {
  DiscoveryPipelineLeadSummary,
  DiscoverySupplierContextDto,
  DiscoverySupplierHistorySummary,
  DiscoverySupplierRunItem,
} from "@triboon/shared";
import type { Db } from "../db/client";
import { toIso } from "../lib/time";

const WEB_DISCOVERY_SOURCE = sql`dc.source !~ '(^|[+])(history|internal)([+]|$)'`;

export async function loadDiscoverySupplierContext(
  db: Db,
  requestId: number,
  domains: string[],
  supplierIds: string[],
): Promise<DiscoverySupplierContextDto> {
  const historyByDomain: Record<string, DiscoverySupplierHistorySummary> = {};
  const pipelineBySupplier: Record<string, DiscoveryPipelineLeadSummary[]> = {};

  const uniqueDomains = [...new Set(domains.filter(Boolean))];
  const uniqueSuppliers = [...new Set(supplierIds.filter(Boolean))];

  if (uniqueDomains.length) {
    const rows = await db.execute<{
      domain: string;
      supplier_id: string | null;
      job_id: number;
      req_id: number;
      at: Date;
      started_by_name: string | null;
      job_status: string;
    }>(sql`
      select distinct on (dc.domain, dc.job_id)
        dc.domain,
        coalesce(dc.existing_supplier_id::text, s.id::text) supplier_id,
        dc.job_id,
        dj.request_id req_id,
        coalesce(dj.finished_at, dj.started_at) at,
        u.name started_by_name,
        dj.status job_status
      from discovery_candidates dc
      join discovery_jobs dj on dj.id = dc.job_id
      left join users u on u.id = dj.started_by
      left join suppliers s on s.domain = dc.domain
      where dc.domain in (${sql.join(uniqueDomains.map((d) => sql`${d}`), sql`, `)})
        and ${WEB_DISCOVERY_SOURCE}
      order by dc.domain, dc.job_id, dc.id`);

    const byDomain = new Map<string, DiscoverySupplierHistorySummary>();
    for (const r of rows) {
      let entry = byDomain.get(r.domain);
      if (!entry) {
        entry = {
          domain: r.domain,
          supplierId: r.supplier_id,
          webDiscoveryCount: 0,
          lastWebDiscoveryAt: null,
          lastWebDiscoveryBy: null,
          runs: [],
        };
        byDomain.set(r.domain, entry);
      }
      if (r.supplier_id && !entry.supplierId) entry.supplierId = r.supplier_id;
      const atIso = toIso(r.at) ?? new Date().toISOString();
      const run: DiscoverySupplierRunItem = {
        jobId: r.job_id,
        requestId: r.req_id,
        at: atIso,
        startedByName: r.started_by_name,
        jobStatus: r.job_status,
        scope: r.req_id === requestId ? "this_request" : "other_request",
      };
      entry.runs.push(run);
      entry.webDiscoveryCount += 1;
      if (!entry.lastWebDiscoveryAt || Date.parse(atIso) > Date.parse(entry.lastWebDiscoveryAt)) {
        entry.lastWebDiscoveryAt = atIso;
        entry.lastWebDiscoveryBy = r.started_by_name;
      }
    }
    for (const [domain, entry] of byDomain) {
      entry.runs.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
      historyByDomain[domain] = entry;
    }
    for (const d of uniqueDomains) {
      if (!historyByDomain[d]) {
        historyByDomain[d] = {
          domain: d,
          supplierId: null,
          webDiscoveryCount: 0,
          lastWebDiscoveryAt: null,
          lastWebDiscoveryBy: null,
          runs: [],
        };
      }
    }
  }

  if (uniqueSuppliers.length) {
    const leads = await db.execute<{
      id: string;
      supplier_id: string;
      request_id: number;
      request_title: string;
      request_code: string;
      stage: string;
      owner_name: string | null;
    }>(sql`
      select l.id, l.supplier_id, r.id request_id, r.title request_title, r.code request_code,
        l.stage, u.name owner_name
      from leads l
      join barter_requests r on r.id = l.request_id
      left join users u on u.id = l.owner_id
      where l.supplier_id in (${sql.join(uniqueSuppliers.map((id) => sql`${id}::uuid`), sql`, `)})
        and l.archived_at is null
        and l.stage not in ('won', 'lost')`);

    if (leads.length) {
      const leadIds = leads.map((l) => l.id);
      const lastActs = await db.execute<{
        lead_id: string;
        at: string | Date;
        kind: string;
        by_name: string | null;
      }>(sql`
        with acts as (
          select cl.lead_id, cl.called_at at, 'call' kind, u.name by_name
          from call_logs cl
          left join users u on u.id = cl.user_id
          where cl.lead_id in (${sql.join(leadIds.map((id) => sql`${id}::uuid`), sql`, `)})
          union all
          select n.lead_id, n.created_at at, n.kind, u.name by_name
          from lead_notes n
          left join users u on u.id = n.user_id
          where n.lead_id in (${sql.join(leadIds.map((id) => sql`${id}::uuid`), sql`, `)})
        )
        select distinct on (lead_id) lead_id, at, kind, by_name
        from acts
        where at is not null
        order by lead_id, at desc`);

      const actByLead = new Map(lastActs.map((a) => [a.lead_id, a]));

      for (const l of leads) {
        const act = actByLead.get(l.id);
        const item: DiscoveryPipelineLeadSummary = {
          leadId: l.id,
          requestId: l.request_id,
          requestTitle: l.request_title,
          requestCode: l.request_code,
          stage: l.stage as DiscoveryPipelineLeadSummary["stage"],
          ownerName: l.owner_name,
          lastActionAt: toIso(act?.at) ?? null,
          lastActionKind: act?.kind === "call" || act?.kind === "message" || act?.kind === "note" ? act.kind : null,
          lastActionBy: act?.by_name ?? null,
          isCurrentRequest: l.request_id === requestId,
        };
        const list = pipelineBySupplier[l.supplier_id] ?? [];
        list.push(item);
        pipelineBySupplier[l.supplier_id] = list;
      }
      for (const sid of Object.keys(pipelineBySupplier)) {
        pipelineBySupplier[sid].sort((a, b) => {
          if (a.isCurrentRequest !== b.isCurrentRequest) return a.isCurrentRequest ? -1 : 1;
          return a.requestTitle.localeCompare(b.requestTitle, "fa");
        });
      }
    }
  }

  return { historyByDomain, pipelineBySupplier };
}