import { and, eq } from "drizzle-orm";
import { buildAutoEnrichmentSections } from "@triboon/shared";
import type { AppDeps } from "../../context";
import { discoveryCandidates } from "../../db/schema";
import { loadEnrichmentContext } from "./context";
import { enqueueCandidateEnrichment } from "./runner";
import type { CandidateRow } from "./access";

/** پس از اتمام کشف: تکمیل خودکار بخش‌های ناقص برای هر کاندید ذخیره‌شده (on-page، بک‌لینک، …) */
export async function queueEnrichmentForDiscoveryJob(
  deps: AppDeps,
  args: { jobId: number; requestId: number; userId: string; limit: number },
): Promise<number> {
  if (args.limit <= 0) return 0;
  const rows = await deps.db
    .select()
    .from(discoveryCandidates)
    .where(and(eq(discoveryCandidates.jobId, args.jobId), eq(discoveryCandidates.requestId, args.requestId)))
    .limit(args.limit);
  let queued = 0;
  for (const row of rows) {
    const asRow: CandidateRow = {
      id: row.id,
      jobId: row.jobId,
      requestId: row.requestId,
      domain: row.domain,
      name: row.name,
      score: row.score,
      breakdown: row.breakdown as unknown[] | null,
      aiReason: row.aiReason,
      existingSupplierId: row.existingSupplierId,
      facts: (row.facts ?? {}) as Record<string, unknown>,
    };
    try {
      const ctx = await loadEnrichmentContext(deps, asRow);
      const seoAuto = new Set(["backlink_evidence", "on_page_seo", "technical_seo", "google_visibility", "open_page_score", "broken_links"]);
      const sections = buildAutoEnrichmentSections(ctx).filter((id) => !seoAuto.has(id));
      if (!sections.length) continue;
      await enqueueCandidateEnrichment(deps, asRow, {
        userId: args.userId,
        sections,
        rescore: true,
      });
      queued++;
    } catch {
      /* تکراری یا در جریان — رد می‌شود */
    }
  }
  return queued;
}