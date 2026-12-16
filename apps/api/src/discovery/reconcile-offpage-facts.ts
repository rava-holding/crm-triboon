import {
  offpageCoverageIsMateriallyIncomplete,
  offpageScanStaleInFlight,
  type CandidateEnrichmentState,
  type SeoFacts,
} from "@triboon/shared";
import type { CandidateFacts } from "@triboon/shared";
import { discoveryCandidates } from "../db/schema";
import { eq, and, inArray } from "drizzle-orm";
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
    const cov = seo.coverage;
    const material = offpageCoverageIsMateriallyIncomplete(cov);
    const scan = seo.scan;
    if (offpageScanStaleInFlight(seo, enrichment?.sections)) {
      seo.scan = { ...scan, status: material ? "partial" : "done", finishedAt: scan.finishedAt ?? new Date().toISOString() };
      if (cov && !material) seo.coverage = { ...cov, partial: false };
      facts.seoNote = material ? facts.seoNote : null;
      const hosts = seo.referringHosts ?? 0;
      const samples = seo.samples?.length ?? 0;
      facts.seoActivityStatus = hosts || samples ? "completed_with_evidence" : "completed_no_evidence";
      await db.update(discoveryCandidates).set({ facts: facts as Record<string, unknown> }).where(eq(discoveryCandidates.id, row.id));
      fixed++;
      continue;
    }
    if (scan.status === "partial" && !material) {
      seo.scan = { ...scan, status: "done" };
      if (cov) seo.coverage = { ...cov, partial: false };
      facts.seoNote = null;
      const hosts = seo.referringHosts ?? 0;
      const samples = seo.samples?.length ?? 0;
      facts.seoActivityStatus = hosts || samples ? "completed_with_evidence" : "completed_no_evidence";
      await db.update(discoveryCandidates).set({ facts: facts as Record<string, unknown> }).where(eq(discoveryCandidates.id, row.id));
      fixed++;
    } else if (
      facts.seoActivityStatus === "failed" &&
      scan.status !== "failed" &&
      !material &&
      (scan.status === "done" || scan.status === "partial")
    ) {
      const hosts = seo.referringHosts ?? 0;
      const samples = seo.samples?.length ?? 0;
      facts.seoActivityStatus = hosts || samples ? "completed_with_evidence" : "completed_no_evidence";
      if (!material) facts.seoNote = null;
      await db.update(discoveryCandidates).set({ facts: facts as Record<string, unknown> }).where(eq(discoveryCandidates.id, row.id));
      fixed++;
    }
  }
  return { scanned: rows.length, fixed };
}