import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import type { SeoFacts } from "@triboon/shared";
import { createDb } from "../db/client";
import { assertIsolatedTestDatabase } from "../test-db-guard";
import { barterRequests, discoveryCandidates, discoveryJobs } from "../db/schema";
import * as authority from "../seo-tools/offpage-authority-batch";
import { makeDeps, setupBenchDb } from "./offpage-benchmark-harness";
import { flushDeferredOffpageAuthority, resetDeferredOffpageAuthority } from "./offpage-request-authority-flush";

const { db, close } = createDb(assertIsolatedTestDatabase(process.env.TEST_DATABASE_URL));
const deps = makeDeps(db);
beforeAll(async () => { await setupBenchDb(db, deps.secretKey); });
afterAll(async () => { resetDeferredOffpageAuthority(deps); vi.restoreAllMocks(); await close(); });

it("retains the lease-backed retry, retries only transient providers, and settles exhausted tasks", async () => {
  const [req] = await db.insert(barterRequests).values({ code: "retry", title: "میز و صندلی" }).returning();
  const [job] = await db.insert(discoveryJobs).values({
    requestId: req.id, query: req.title, status: "done", active: false, kind: "builtin",
  }).returning();
  const domains = ["recover.example", "offline.example"];
  for (const domain of domains) {
    const [row] = await db.insert(discoveryCandidates).values({
      jobId: job.id, requestId: req.id, name: domain, domain, source: "google", score: 75,
      facts: { seo: { referringHosts: 2, reportageHosts: 0, authorityPending: true, scan: { status: "done" },
        offpageProviders: { serper_search: { state: "completed" } } } },
    }).returning();
    await db.execute(sql`insert into offpage_tasks(candidate_id) values (${row.id})`);
  }
  const batch = vi.spyOn(authority, "runAuthorityProvidersBatch").mockImplementation(async (_, keys, _reg, _signal, opts) => {
    const byDomain = new Map<string, authority.DomainAuthorityPatch>();
    for (const key of keys) {
      const first = !opts?.onlyProviders;
      const success = !first && key === domains[0];
      byDomain.set(key, {
        patch: first ? { opr: 4, opsProfileScore: 35 } : success ? { ahrefsDr: 33 } : {},
        providers: {
          ...(first ? { open_pagerank: { state: "completed" as const }, openpagescore: { state: "completed" as const } } : {}),
          ahrefs_dr: { state: success ? "completed" : "retry_pending" },
        },
      });
    }
    return { byDomain, metrics: { wallMs: 1, oprHttpRequests: 0, ahrefsHttpRequests: 1, opsHttpRequests: 0 } };
  });
  async function step() {
    await flushDeferredOffpageAuthority(deps);
    resetDeferredOffpageAuthority(deps);
    return db.execute<{ seo: SeoFacts; waiting: boolean }>(sql`select c.facts->'seo' seo,
      (t.lease is null and t.ready_at>now()) as waiting from discovery_candidates c
      left join offpage_tasks t on c.id=t.candidate_id where job_id=${job.id} order by c.id`);
  }
  const first = await step();
  expect(first[0].waiting).toBe(true);
  expect(first[0].seo.scan?.retryAt).toBeTruthy();
  await step();
  expect(batch).toHaveBeenCalledTimes(1);
  await db.execute(sql`update offpage_tasks set ready_at=now()`);
  const second = await step();
  expect(batch.mock.calls[1][4]?.onlyProviders).toEqual(["ahrefs_dr"]);
  expect(second[0].seo).toMatchObject({ opr: 4, opsProfileScore: 35, ahrefsDr: 33, scan: { status: "done" } });
  expect(second[0].seo.scan?.retryAt).toBeUndefined();
  await db.execute(sql`update offpage_tasks set ready_at=now()`);
  const last = await step();
  expect(batch.mock.calls[2][1]).toEqual(["offline.example"]);
  expect(last[1].seo.offpageProviders?.ahrefs_dr?.state).toBe("failed");
  expect(last[1].seo.scan?.status).toBe("partial");
  expect(last[1].seo.authorityPending).toBeUndefined();
  expect(await db.execute(sql`select * from offpage_tasks`)).toHaveLength(0);
});
