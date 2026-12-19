import {
  offpageScanEffectiveStatus,
  type CandidateEnrichmentState,
  type SeoFacts,
} from "@triboon/shared";
import type { CandidateFacts } from "@triboon/shared";
import { discoveryCandidates } from "../db/schema";
import { eq, and, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client";

/** هم‌تراز کردن scan/activity با قواعد جدید برای رکوردهای قدیمی همان نیاز. */
export async function reconcileOffpageFactsForRequest(db: Db, requestId: number) {
  const rows = await db.select({ id: discoveryCandidates.id, facts: discoveryCandidates.facts })
    .from(discoveryCandidates)
    .where(and(eq(discoveryCandidates.requestId, requestId), inArray(discoveryCandidates.status, ["pending", "approved"])));
  let fixed = 0;
  for (const row of rows) {
    const facts = (row.facts ?? {}) as CandidateFacts & Record<string, unknown>;
    const seo = facts.seo as SeoFacts | undefined;
    if (!seo?.scan) continue;
    const enrichment = facts.enrichment as CandidateEnrichmentState | undefined;
    if (seo.authorityPending) continue;
    const status = offpageScanEffectiveStatus(seo, enrichment?.sections);
    if (!status || status === "running" || status === "queued") continue;
    const success = status === "done";
    if (status === seo.scan.status && !(success && facts.seoActivityStatus === "failed")) continue;
    const updated = {
      ...facts,
      seo: { ...seo, scan: { ...seo.scan, status, finishedAt: seo.scan.finishedAt ?? new Date().toISOString() } },
      seoNote: success ? null : facts.seoNote,
      seoActivityStatus: !success ? "failed" : seo.referringHosts || seo.samples?.length
        ? "completed_with_evidence" : "completed_no_evidence",
    };
    const changed = await db.update(discoveryCandidates).set({ facts: updated }).where(and(
      eq(discoveryCandidates.id, row.id),
      sql`${discoveryCandidates.facts} = ${JSON.stringify(row.facts)}::jsonb`,
      sql`not exists (select 1 from offpage_tasks where candidate_id = ${row.id})`,
    )).returning({ id: discoveryCandidates.id });
    fixed += changed.length;
  }
  return { scanned: rows.length, fixed };
}
