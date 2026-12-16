import { and, eq, inArray } from "drizzle-orm";
import {
  SEO_ANALYSIS_PARTS,
  buildEnrichmentCompletionPlan,
  enrichmentSectionsForSeoParts,
  offpageScanNeedsUserRetry,
  partitionSeoRunSections,
  type SeoFacts,
} from "@triboon/shared";
import { createDb } from "../db/client";
import { discoveryCandidates, users } from "../db/schema";
import { isProduction, requireEnv } from "../env";
import { loadEnrichmentContext } from "../discovery/candidate-enrichment/context";
import { enqueueCandidateEnrichment } from "../discovery/candidate-enrichment/runner";
import { scheduleReview } from "../discovery/offpage-worker";
import { parseMasterKey } from "../lib/secrets";
import type { CandidateRow } from "../discovery/candidate-enrichment/access";

function enabledIds(plan: ReturnType<typeof buildEnrichmentCompletionPlan>) {
  return plan.sections
    .filter((s) => s.completeness !== "unavailable" && s.costClass !== "unavailable")
    .map((s) => s.id);
}

const requestId = Number(process.argv[2]);
if (!requestId) {
  console.error("Usage: batch-seo-request <requestId>");
  process.exit(1);
}

const { db, close } = createDb(requireEnv("DATABASE_URL"));
const deps = {
  db,
  secretKey: parseMasterKey(requireEnv("APP_SECRET_KEY")),
  secureCookies: isProduction(),
};
const adminName = process.env.ADMIN_USERNAME ?? process.env.BATCH_SEO_USER ?? "omid";
const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.username, adminName)).limit(1);
if (!admin) {
  console.error(`user ${adminName} not found`);
  process.exit(1);
}

const rows = await db
  .select()
  .from(discoveryCandidates)
  .where(and(eq(discoveryCandidates.requestId, requestId), inArray(discoveryCandidates.status, ["pending", "approved"])));

let started = 0;
let skipped = 0;
let offpageQueued = 0;
const errors: { domain: string; message: string }[] = [];

for (const row of rows) {
  try {
    const requested = enrichmentSectionsForSeoParts([...SEO_ANALYSIS_PARTS]);
    const ctx = await loadEnrichmentContext(deps, row as CandidateRow, true);
    const plan = buildEnrichmentCompletionPlan(ctx, requested);
    const enabled = enabledIds(plan);
    const { run } = partitionSeoRunSections(enabled, plan.sections, false);
    if (!run.length) {
      skipped++;
      continue;
    }
    await enqueueCandidateEnrichment(deps, row as CandidateRow, {
      userId: admin.id,
      sections: run,
      paidApprovalToken: null,
      force: false,
      rescore: true,
    });
    started++;
    const facts = (row.facts ?? {}) as { seo?: SeoFacts };
    if (offpageScanNeedsUserRetry(facts.seo?.scan, facts.seo?.coverage)) {
      if (await scheduleReview(deps, row.id, false, true)) offpageQueued++;
    }
  } catch (e) {
    errors.push({ domain: row.domain, message: e instanceof Error ? e.message : String(e) });
  }
}

await close();
console.log(JSON.stringify({ requestId, candidates: rows.length, started, skipped, offpageQueued, errors }, null, 2));
process.exit(errors.length ? 1 : 0);