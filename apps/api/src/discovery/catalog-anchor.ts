import { and, desc, eq, sql } from "drizzle-orm";
import { normalizeDomain, type CandidateFacts } from "@triboon/shared";
import type { AppDeps } from "../context";
import { discoveryCandidates, discoveryJobs } from "../db/schema";

/** کاندید لنگر برای CRM/دامنه بدون مصرف سهمیهٔ وب — merge facts از آخرین رکورد همان دامنه. */
export async function ensureCatalogAnchorCandidate(
  deps: AppDeps,
  requestId: number,
  supplierId: string,
  domain: string,
  name: string,
): Promise<number> {
  const dom = normalizeDomain(domain);
  if (!dom) throw new Error("دامنه نامعتبر");

  // The unique key is (request, domain), including rows found before the CRM match.
  const key = and(eq(discoveryCandidates.requestId, requestId), eq(discoveryCandidates.domain, dom));
  return deps.db.transaction(async db => {
    await db.execute(sql`select pg_advisory_xact_lock(186, ${requestId})`);
    const [existing] = await db.select({ id: discoveryCandidates.id }).from(discoveryCandidates).where(key);
    if (existing) return existing.id;

    const [prior] = await db.select({
      facts: discoveryCandidates.facts,
      score: discoveryCandidates.score,
      breakdown: discoveryCandidates.breakdown,
      aiReason: discoveryCandidates.aiReason,
      evidence: discoveryCandidates.evidence,
    }).from(discoveryCandidates)
      .where(and(eq(discoveryCandidates.domain, dom), sql`${discoveryCandidates.facts} is not null`))
      .orderBy(desc(discoveryCandidates.id))
      .limit(1);

    const [job] = await db.select({ id: discoveryJobs.id })
      .from(discoveryJobs)
      .where(and(eq(discoveryJobs.requestId, requestId), sql`${discoveryJobs.kind} in ('builtin', 'catalog')`))
      .orderBy(desc(discoveryJobs.id))
      .limit(1);
    // A CRM-only request may not have a web discovery run yet.
    const jobId = job?.id ?? (await db.insert(discoveryJobs).values({
      requestId, kind: "catalog", query: "تحلیل تأمین‌کنندگان CRM",
      status: "done", active: false, finishedAt: new Date(),
    }).returning({ id: discoveryJobs.id }))[0].id;

    // A previous request may still be running. Never copy its work-in-progress flags.
    const previous = prior?.facts as Partial<CandidateFacts> | null | undefined;
    const seo = previous?.seo;
    const facts = {
      domain: dom,
      name,
      seo: seo?.authorityPending || seo?.scan?.status === "queued" || seo?.scan?.status === "running" ? undefined : seo,
      seoAnalysis: previous?.seoAnalysis,
      anchor: { supplierId, at: new Date().toISOString(), kind: "catalog" },
    };

    const [row] = await db.insert(discoveryCandidates).values({
      jobId,
      requestId,
      name: name.slice(0, 120),
      domain: dom,
      source: "internal+catalog",
      score: prior?.score ?? 0,
      breakdown: prior?.breakdown ?? [],
      aiReason: prior?.aiReason ?? null,
      evidence: prior?.evidence ?? null,
      facts,
      status: "saved",
      existingSupplierId: supplierId,
    }).onConflictDoNothing().returning({ id: discoveryCandidates.id });
    if (row) return row.id;
    // A web discovery worker can insert the same domain concurrently.
    const [winner] = await db.select({ id: discoveryCandidates.id }).from(discoveryCandidates).where(key);
    return winner.id;
  });
}
