import { and, desc, eq, sql } from "drizzle-orm";
import type { AppDeps } from "../context";
import { discoveryCandidates, discoveryJobs } from "../db/schema";

const INTERNAL_SRC = sql`${discoveryCandidates.source} ~ '(^|[+])(history|internal)([+]|$)'`;

/** کاندید لنگر برای CRM/دامنه بدون مصرف سهمیهٔ وب — merge facts از آخرین رکورد همان دامنه. */
export async function ensureCatalogAnchorCandidate(
  deps: AppDeps,
  requestId: number,
  supplierId: string,
  domain: string,
  name: string,
): Promise<number> {
  const dom = domain.trim().toLowerCase().replace(/^www\./, "");
  if (!dom) throw new Error("دامنه نامعتبر");

  const [existing] = await deps.db.select({ id: discoveryCandidates.id })
    .from(discoveryCandidates)
    .where(and(
      eq(discoveryCandidates.requestId, requestId),
      eq(discoveryCandidates.domain, dom),
      eq(discoveryCandidates.existingSupplierId, supplierId),
    ))
    .orderBy(desc(discoveryCandidates.id))
    .limit(1);
  if (existing) return existing.id;

  const [prior] = await deps.db.select({
    facts: discoveryCandidates.facts,
    score: discoveryCandidates.score,
    breakdown: discoveryCandidates.breakdown,
    aiReason: discoveryCandidates.aiReason,
    evidence: discoveryCandidates.evidence,
  }).from(discoveryCandidates)
    .where(and(eq(discoveryCandidates.domain, dom), sql`${discoveryCandidates.facts} is not null`))
    .orderBy(desc(discoveryCandidates.id))
    .limit(1);

  const [job] = await deps.db.select({ id: discoveryJobs.id })
    .from(discoveryJobs)
    .where(and(eq(discoveryJobs.requestId, requestId), eq(discoveryJobs.kind, "builtin")))
    .orderBy(desc(discoveryJobs.id))
    .limit(1);
  const jobId = job?.id;
  if (!jobId) throw new Error("اجرای کشف برای این نیاز پیدا نشد");

  const facts = {
    ...(prior?.facts as object ?? {}),
    anchor: { supplierId, at: new Date().toISOString(), kind: "catalog" },
  };

  const [row] = await deps.db.insert(discoveryCandidates).values({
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
  }).returning({ id: discoveryCandidates.id });
  return row.id;
}