/**
 * Lease/Claim enrichment — DB ایزوله؛ بدون API پولی.
 */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDb } from "../../db/client";
import { runMigrations } from "../../db/migrate";
import { seed } from "../../db/seed";
import { barterRequests, discoveryCandidates, discoveryJobs } from "../../db/schema";
import {
  claimNextSectionRun,
  claimSectionRunForCandidate,
  ensureSectionRunsQueued,
  finishSectionRun,
  heartbeatSectionRun,
  reclaimExpiredSectionRuns,
} from "./section-lease";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("enrichment section leases", () => {
  const { db, close } = createDb(url!);
  let candidateId = 0;

  beforeAll(async () => {
    await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await runMigrations(db);
    await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
  });

  beforeEach(async () => {
    await db.execute(sql`truncate enrichment_provider_calls cascade`);
    await db.execute(sql`truncate enrichment_section_runs cascade`);
    await db.execute(sql`truncate discovery_candidates cascade`);
    const [req] = await db.insert(barterRequests).values({
      code: `BC-${randomBytes(3).toString("hex")}`,
      title: "تست lease",
      status: "open",
      kind: "purchase",
    }).returning({ id: barterRequests.id });
    const [job] = await db.insert(discoveryJobs).values({
      requestId: req!.id,
      status: "done",
      query: "q",
    }).returning({ id: discoveryJobs.id });
    const [cand] = await db.insert(discoveryCandidates).values({
      jobId: job!.id,
      requestId: req!.id,
      name: "فروشگاه",
      domain: "lease-test.ir",
      source: "google",
      score: 80,
    }).returning({ id: discoveryCandidates.id });
    candidateId = cand!.id;
  });

  afterAll(async () => { await close(); });

  it("queued با expires_at null و claim موفق", async () => {
    await ensureSectionRunsQueued(db, { candidateId, sections: ["company_info"], inputHash: "h1" });
    const rows = await db.execute<{ status: string; expires_at: string | null }>(sql`
      select status, expires_at::text from enrichment_section_runs where candidate_id = ${candidateId}
    `);
    expect(rows[0]?.status).toBe("queued");
    expect(rows[0]?.expires_at).toBeNull();
    const claim = await claimSectionRunForCandidate(db, "w1", candidateId, "company_info");
    expect(claim?.owner).toBe("w1");
    expect(claim?.fenceToken).toBeTruthy();
  });

  it("دو worker روی یک section — فقط یکی claim می‌گیرد", async () => {
    await ensureSectionRunsQueued(db, { candidateId, sections: ["contact_info"], inputHash: "h2" });
    const [a, b] = await Promise.all([
      claimSectionRunForCandidate(db, "w1", candidateId, "contact_info"),
      claimSectionRunForCandidate(db, "w2", candidateId, "contact_info"),
    ]);
    const claims = [a, b].filter(Boolean);
    expect(claims.length).toBe(1);
  });

  it("reclaim running منقضی به queued با not_before", async () => {
    await ensureSectionRunsQueued(db, { candidateId, sections: ["on_page_seo"], inputHash: "h3" });
    const claim = await claimNextSectionRun(db, "w1");
    expect(claim).toBeTruthy();
    await db.execute(sql`update enrichment_section_runs set expires_at = now() - interval '5 minutes' where id = ${claim!.id}`);
    const n = await reclaimExpiredSectionRuns(db);
    expect(n).toBe(1);
    const [row] = await db.execute<{ status: string }>(sql`select status from enrichment_section_runs where id = ${claim!.id}`);
    expect(row?.status).toBe("queued");
  });

  it("fence کهنه update نتیجه را رد می‌کند", async () => {
    await ensureSectionRunsQueued(db, { candidateId, sections: ["technical_seo"], inputHash: "h4" });
    const claim = await claimSectionRunForCandidate(db, "w1", candidateId, "technical_seo");
    expect(claim).toBeTruthy();
    const oldFence = claim!.fenceToken;
    await heartbeatSectionRun(db, claim!.id, "w1", oldFence);
    await db.execute(sql`update enrichment_section_runs set expires_at = now() - interval '1 minute' where id = ${claim!.id}`);
    await reclaimExpiredSectionRuns(db);
    const ok = await finishSectionRun(db, claim!.id, "w1", oldFence, "done");
    expect(ok).toBe(false);
  });

  it("دو section موازی — هر دو row مستقل", async () => {
    await ensureSectionRunsQueued(db, { candidateId, sections: ["company_info", "contact_info"], inputHash: "h5" });
    const c1 = await claimSectionRunForCandidate(db, "w1", candidateId, "company_info");
    const c2 = await claimSectionRunForCandidate(db, "w2", candidateId, "contact_info");
    expect(c1?.section).toBe("company_info");
    expect(c2?.section).toBe("contact_info");
    await finishSectionRun(db, c1!.id, "w1", c1!.fenceToken, "done");
    await finishSectionRun(db, c2!.id, "w2", c2!.fenceToken, "done");
    const statuses = await db.execute<{ section: string; status: string }>(sql`
      select section, status from enrichment_section_runs where candidate_id = ${candidateId} order by section
    `);
    expect(statuses.every((s) => s.status === "done")).toBe(true);
  });
});