import { describe, expect, it, afterAll, beforeAll } from "vitest";
import { eq } from "drizzle-orm";
import { createDb } from "../db/client";
import { seed } from "../db/seed";
import { barterRequests, discoveryCandidates, discoveryJobs, suppliers } from "../db/schema";
import { countQuotaDiscoveryCandidates } from "./known";
import { ensureCatalogAnchorCandidate } from "./catalog-anchor";
import type { AppDeps } from "../context";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("catalog anchor", () => {
  const { db, close } = createDb(url!);
  const deps = (): AppDeps => ({ db } as AppDeps);
  let requestId: number;
  let supplierId: string;

  beforeAll(async () => {
    const tag = Date.now();
    await seed(db, { username: `ca${tag}`, password: "ca-pass-12345", name: "تست" });
    const code = `CA${tag}`;
    const [req] = await db.insert(barterRequests).values({ code, title: "تلویزیون" }).returning();
    requestId = req.id;
    const [job] = await db.insert(discoveryJobs).values({ requestId, status: "done", query: "q", active: false, kind: "builtin" }).returning();
    const crmDomain = `crm-${tag}.example`;
    const [sup] = await db
      .insert(suppliers)
      .values({ name: "ایستکول", nameKey: `ist${tag}`, domain: crmDomain, source: "manual" })
      .returning();
    supplierId = sup.id;
    await db.insert(discoveryCandidates).values({
      jobId: job.id,
      requestId,
      name: "وب۱",
      domain: `web-${tag}.example`,
      source: "serper",
      score: 70,
      status: "pending",
    });
  });

  afterAll(async () => close());

  it("does not count internal anchor in web quota", async () => {
    expect(await countQuotaDiscoveryCandidates(db, requestId)).toBe(1);
    const existing = await db.select().from(suppliers).where(eq(suppliers.id, supplierId)).limit(1);
    const crmDomain = existing[0]!.domain!;
    expect(crmDomain).toBeTruthy();
    const id = await ensureCatalogAnchorCandidate(deps(), requestId, supplierId, crmDomain, "ایستکول");
    expect(id).toBeGreaterThan(0);
    expect(await countQuotaDiscoveryCandidates(db, requestId)).toBe(1);
    const id2 = await ensureCatalogAnchorCandidate(deps(), requestId, supplierId, crmDomain, "ایستکول");
    expect(id2).toBe(id);
  });
});