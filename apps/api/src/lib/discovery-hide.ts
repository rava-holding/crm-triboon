import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { can, type Role } from "@triboon/shared";
import { barterRequests, discoveryCandidates, discoveryResultHides, leads, suppliers } from "../db/schema";
import { fail } from "../context";
import type { Db } from "../db/client";

type Me = { id: string; role: Role; organizationId: number | null };

export async function assertCanManageDiscoveryResults(db: Db, me: Me, requestId: number) {
  if (!can(me.role, "pipeline.work")) fail(403, "دسترسی ندارید");
  const [r] = await db.select({
    assigneeId: barterRequests.assigneeId,
    createdBy: barterRequests.createdBy,
    organizationId: barterRequests.organizationId,
    archivedAt: barterRequests.archivedAt,
  }).from(barterRequests).where(eq(barterRequests.id, requestId));
  if (!r) fail(404, "نیاز پیدا نشد");
  if (r.archivedAt) fail(409, "نیاز آرشیو شده است");
  if (can(me.role, "requests.assign")) return r;
  if (me.organizationId != null && r.organizationId !== me.organizationId) fail(403, "فقط مسئول نیاز یا مدیر می‌تواند نتایج کشف را مدیریت کند");
  if (r.assigneeId === me.id || r.createdBy === me.id) return r;
  fail(403, "فقط مسئول نیاز یا مدیر می‌تواند نتایج کشف را مدیریت کند");
}

const isSyntheticHideDomain = (d: string) => d.startsWith("supplier:");

export async function hiddenDomainsForRequest(db: Db, requestId: number): Promise<Set<string>> {
  const rows = await db.select({ domain: discoveryResultHides.domain }).from(discoveryResultHides).where(eq(discoveryResultHides.requestId, requestId));
  return new Set(rows.map((r) => r.domain).filter(Boolean));
}

type ResolvedHide = { domain: string; supplierId: string | null; candidateId: number | null; leadId: string | null };

/** کلیدهای فرانت: w:/r:/a:/i: */
async function resolveHideTarget(db: Db, requestId: number, key: string): Promise<ResolvedHide> {
  if (key.startsWith("w:") || key.startsWith("r:")) {
    const id = Number(key.slice(2));
    if (!id) fail(400, "شناسه نامعتبر است");
    const [row] = await db.select({
      id: discoveryCandidates.id, domain: discoveryCandidates.domain, requestId: discoveryCandidates.requestId,
      existingSupplierId: discoveryCandidates.existingSupplierId,
    }).from(discoveryCandidates).where(eq(discoveryCandidates.id, id));
    if (!row || row.requestId !== requestId) fail(404, "کاندید پیدا نشد");
    const [lead] = row.existingSupplierId
      ? await db.select({ id: leads.id }).from(leads)
        .where(and(eq(leads.requestId, requestId), eq(leads.supplierId, row.existingSupplierId), sql`${leads.archivedAt} is null`))
        .limit(1)
      : [undefined];
    return { domain: row.domain, supplierId: row.existingSupplierId, candidateId: row.id, leadId: lead?.id ?? null };
  }
  if (key.startsWith("a:")) {
    const rowId = key.slice(2);
    if (rowId.startsWith("c")) {
      const id = Number(rowId.slice(1));
      const [row] = await db.select({
        id: discoveryCandidates.id, domain: discoveryCandidates.domain, requestId: discoveryCandidates.requestId,
        existingSupplierId: discoveryCandidates.existingSupplierId,
      }).from(discoveryCandidates).where(and(eq(discoveryCandidates.id, id), eq(discoveryCandidates.requestId, requestId)));
      if (!row) fail(404, "نتیجه پیدا نشد");
      const [lead] = row.existingSupplierId
        ? await db.select({ id: leads.id }).from(leads)
          .where(and(eq(leads.requestId, requestId), eq(leads.supplierId, row.existingSupplierId), sql`${leads.archivedAt} is null`))
          .limit(1)
        : [undefined];
      return { domain: row.domain, supplierId: row.existingSupplierId, candidateId: row.id, leadId: lead?.id ?? null };
    }
    if (rowId.startsWith("l")) {
      const leadId = rowId.slice(1);
      const [lead] = await db.select({ id: leads.id, supplierId: leads.supplierId }).from(leads)
        .where(and(eq(leads.id, leadId), eq(leads.requestId, requestId)));
      if (!lead) fail(404, "سرنخ پیدا نشد");
      const [sup] = await db.select({ domain: suppliers.domain }).from(suppliers).where(eq(suppliers.id, lead.supplierId));
      if (!sup?.domain) fail(400, "دامنهٔ تأمین‌کننده برای حذف از نتایج مشخص نیست");
      const [cand] = await db.select({ id: discoveryCandidates.id }).from(discoveryCandidates)
        .where(and(eq(discoveryCandidates.requestId, requestId), eq(discoveryCandidates.domain, sup.domain)));
      return { domain: sup.domain, supplierId: lead.supplierId, candidateId: cand?.id ?? null, leadId: lead.id };
    }
    fail(400, "شناسهٔ افزوده‌شده نامعتبر است");
  }
  if (key.startsWith("i:")) {
    const supplierId = key.slice(2);
    const [sup] = await db.select({ id: suppliers.id, domain: suppliers.domain }).from(suppliers).where(eq(suppliers.id, supplierId));
    if (!sup) fail(404, "تأمین‌کننده پیدا نشد");
    const domain = sup.domain ?? `supplier:${sup.id}`;
    const [lead] = await db.select({ id: leads.id }).from(leads)
      .where(and(eq(leads.requestId, requestId), eq(leads.supplierId, sup.id), sql`${leads.archivedAt} is null`))
      .limit(1);
    const [cand] = sup.domain
      ? await db.select({ id: discoveryCandidates.id }).from(discoveryCandidates)
        .where(and(eq(discoveryCandidates.requestId, requestId), eq(discoveryCandidates.domain, sup.domain)))
      : [{ id: null as number | null }];
    return { domain, supplierId: sup.id, candidateId: cand?.id ?? null, leadId: lead?.id ?? null };
  }
  fail(400, "کلید نامعتبر است");
}

export async function hideDiscoveryResults(db: Db, requestId: number, actorId: string, keys: string[]) {
  const uniqueKeys = [...new Set(keys)];
  const resolved: ResolvedHide[] = [];
  for (const k of uniqueKeys) resolved.push(await resolveHideTarget(db, requestId, k));
  let hidden = 0;
  await db.transaction(async (tx) => {
    for (const r of resolved) {
      const [row] = await tx.insert(discoveryResultHides).values({
        requestId, domain: r.domain, supplierId: r.supplierId, candidateId: r.candidateId, leadId: r.leadId, hiddenBy: actorId,
      }).onConflictDoNothing().returning({ id: discoveryResultHides.id });
      if (row) hidden++;
    }
  });
  return { hidden, skipped: uniqueKeys.length - hidden };
}

export async function unhideDiscoveryResults(db: Db, requestId: number, domains: string[]) {
  const doms = [...new Set(domsainsFilter(domains))];
  if (!doms.length) return { restored: 0 };
  const rows = await db.delete(discoveryResultHides).where(and(eq(discoveryResultHides.requestId, requestId), inArray(discoveryResultHides.domain, doms)))
    .returning({ domain: discoveryResultHides.domain });
  return { restored: rows.length };
}

function domsainsFilter(domains: string[]): string[] {
  return domains.map((d) => d.trim()).filter(Boolean);
}

export type HiddenDiscoveryRow = {
  domain: string | null;
  name: string;
  city: string | null;
  score: number;
  candidateId: number | null;
  supplierId: string | null;
  leadId: string | null;
  leadStage: string | null;
  candidateStatus: string | null;
  addedId: string | null;
  hiddenAt: string;
  hideKey: string;
};

export async function listHiddenDiscoveryResults(
  db: Db,
  requestId: number,
  shownName: (domain: string, fallback: string) => string,
): Promise<HiddenDiscoveryRow[]> {
  const rows = await db.select().from(discoveryResultHides)
    .where(eq(discoveryResultHides.requestId, requestId))
    .orderBy(desc(discoveryResultHides.hiddenAt));
  if (!rows.length) return [];

  const candIds = [...new Set(rows.map((r) => r.candidateId).filter((x): x is number => x != null))];
  const supIds = [...new Set(rows.map((r) => r.supplierId).filter((x): x is string => !!x))];
  const leadIds = [...new Set(rows.map((r) => r.leadId).filter((x): x is string => !!x))];

  const [cands, sups, leadsById, leadsBySup] = await Promise.all([
    candIds.length ? db.select().from(discoveryCandidates).where(inArray(discoveryCandidates.id, candIds)) : Promise.resolve([]),
    supIds.length ? db.select({ id: suppliers.id, name: suppliers.name, domain: suppliers.domain, city: suppliers.city }).from(suppliers).where(inArray(suppliers.id, supIds)) : Promise.resolve([]),
    leadIds.length ? db.select({ id: leads.id, stage: leads.stage, archivedAt: leads.archivedAt, supplierId: leads.supplierId }).from(leads).where(inArray(leads.id, leadIds)) : Promise.resolve([]),
    supIds.length ? db.select({ id: leads.id, stage: leads.stage, archivedAt: leads.archivedAt, supplierId: leads.supplierId }).from(leads)
      .where(and(eq(leads.requestId, requestId), inArray(leads.supplierId, supIds))) : Promise.resolve([]),
  ]);

  const cMap = new Map(cands.map((c) => [c.id, c]));
  const sMap = new Map(sups.map((s) => [s.id, s]));
  const lMap = new Map([...leadsById, ...leadsBySup].map((l) => [l.id, l]));
  const leadBySup = new Map<string, (typeof leadsBySup)[number]>();
  for (const l of leadsBySup) if (!leadBySup.has(l.supplierId)) leadBySup.set(l.supplierId, l);

  return rows.map((h) => {
    const cand = h.candidateId ? cMap.get(h.candidateId) : undefined;
    const sup = h.supplierId ? sMap.get(h.supplierId) : undefined;
    let leadId = h.leadId;
    let leadStage: string | null = null;
    let addedId: string | null = cand ? `c${cand.id}` : null;
    let name = cand?.name ?? sup?.name ?? h.domain;
    let city = cand?.city ?? sup?.city ?? null;
    const score = cand?.score ?? 0;
    const candidateStatus = cand?.status ?? null;

    const leadRow = leadId ? lMap.get(leadId) : (h.supplierId ? leadBySup.get(h.supplierId) : undefined);
    if (leadRow) {
      const closed = leadRow.archivedAt || leadRow.stage === "won" || leadRow.stage === "lost";
      leadId = closed ? null : leadRow.id;
      leadStage = closed ? null : leadRow.stage;
      if (!addedId && leadId) addedId = `l${leadRow.id}`;
    }

  const publicDomain = isSyntheticHideDomain(h.domain) ? (sup?.domain ?? null) : h.domain;
    if (publicDomain) name = shownName(publicDomain, name);
    else if (sup?.name) name = sup.name;

    const hideKey = publicDomain ? `h:${publicDomain}` : (h.supplierId ? `h:supplier:${h.supplierId}` : `h:${h.domain}`);

    return {
      domain: publicDomain,
      name,
      city,
      score,
      candidateId: h.candidateId,
      supplierId: h.supplierId,
      leadId,
      leadStage,
      candidateStatus,
      addedId,
      hiddenAt: h.hiddenAt.toISOString(),
      hideKey,
    };
  });
}

/** بازگردانی با کلیدهای فرانت (`h:domain` یا همان کلیدهای hide) */
export async function unhideDiscoveryByKeys(db: Db, requestId: number, keys: string[]) {
  const domains: string[] = [];
  for (const k of [...new Set(keys)]) {
    if (k.startsWith("h:supplier:")) {
      const sid = k.slice("h:supplier:".length);
      const [row] = await db.select({ domain: discoveryResultHides.domain }).from(discoveryResultHides)
        .where(and(eq(discoveryResultHides.requestId, requestId), eq(discoveryResultHides.supplierId, sid)));
      if (row) domains.push(row.domain);
      continue;
    }
    if (k.startsWith("h:")) domains.push(k.slice(2));
    else domains.push((await resolveHideTarget(db, requestId, k)).domain);
  }
  return unhideDiscoveryResults(db, requestId, domains);
}