/**
 * مقایسه قبل/بعد روی facts ذخیره‌شدهٔ discovery_candidates (فقط خواندن DB محلی).
 * اجرا: DATABASE_URL از .env — vitest run relevance-gate-local-benchmark
 */
import { describe, expect, it } from "vitest";
import { defaultScoringConfig, scoreCandidate, type CandidateFacts, type ScoringConfig } from "@triboon/shared";
import { sql } from "drizzle-orm";
import { createDb } from "../db/client";

const cfg = defaultScoringConfig();
const REQ_IDS = [243, 244, 245, 247, 248, 69, 149] as const;

/** دروازهٔ قبلی (فاز ۱A) برای مقایسهٔ گزارش. */
function legacyGateExcluded(c: ScoringConfig, f: CandidateFacts): boolean {
  if (c.requireProductMatch === false) return false;
  const taggedNoMatch = f.exactProduct === false || f.sameCategory === false;
  if (!taggedNoMatch) return false;
  const aiVouches = c.criteria.some((x) => x.enabled && x.kind === "ai" && (f.external?.[x.id]?.value ?? f.external?.ai_relevance?.value ?? 0) >= 0.5);
  const groupOnly = f.sameGroup === true && !f.sameCategory && !f.exactProduct;
  let pmVal: number | null;
  if (f.exactProduct) pmVal = 1;
  else if (f.sameCategory) pmVal = 0.6;
  else if (f.sameGroup) pmVal = 0.3;
  else if (f.exactProduct === false || f.sameCategory === false) pmVal = f.textMatch ?? 0;
  else pmVal = null;
  if (pmVal === null) return false;
  return (pmVal === 0 || groupOnly) && !aiVouches;
}

function factsFromJson(raw: Record<string, unknown> | null): CandidateFacts {
  if (!raw || typeof raw !== "object") return { name: "?", domain: null };
  return raw as unknown as CandidateFacts;
}

const hasDb = !!process.env.DATABASE_URL?.trim();

describe.skipIf(!hasDb)("relevance gate local benchmark (read-only)", () => {
  it("summarizes candidate pass rate before vs after on stored discovery rows", async () => {
    const { db, close } = createDb(process.env.DATABASE_URL!);
    const rows = await db.execute<{
      request_id: number;
      domain: string;
      facts: Record<string, unknown> | null;
    }>(sql`
      select request_id, domain, facts
      from discovery_candidates
      where request_id in (${sql.join(REQ_IDS.map((id) => sql`${id}`), sql`, `)})
        and facts is not null`);

    let legacyPass = 0;
    let newPass = 0;
    let exactKept = 0;
    let exactTotal = 0;
    const falsePosDomains = ["ashpazoon.com", "irancoffe.com", "steel-zarrin.com", "tajhizfood.com"];
    let fpBefore = 0;
    let fpAfter = 0;

    for (const r of rows) {
      const f = factsFromJson(r.facts);
      const leg = !legacyGateExcluded(cfg, f);
      const neu = !scoreCandidate(cfg, f).excluded;
      if (leg) legacyPass++;
      if (neu) newPass++;
      if (f.exactProduct === true) {
        exactTotal++;
        if (neu) exactKept++;
      }
      if (falsePosDomains.includes(r.domain)) {
        if (leg) fpBefore++;
        if (neu) fpAfter++;
      }
    }

    const top10 = rows
      .map((r) => ({ f: factsFromJson(r.facts), domain: r.domain, req: r.request_id }))
      .map((x) => ({ ...x, neu: !scoreCandidate(cfg, x.f).excluded, leg: !legacyGateExcluded(cfg, x.f) }))
      .filter((x) => x.neu)
      .sort((a, b) => scoreCandidate(cfg, b.f).score - scoreCandidate(cfg, a.f).score)
      .slice(0, 10);
    const p10 = top10.length ? top10.filter((x) => x.f.exactProduct === true || x.f.productNameMatch === true || (x.f.external?.ai_relevance?.value ?? 0) >= 0.5).length / top10.length : NaN;

    // eslint-disable-next-line no-console
    console.log(JSON.stringify({
      rows: rows.length,
      legacyPass,
      newPass,
      removed: legacyPass - newPass,
      exactKept: `${exactKept}/${exactTotal}`,
      sampleFpDomains: { fpBefore, fpAfter },
      precisionAt10Approx: p10,
    }, null, 2));

    expect(exactKept).toBe(exactTotal);
    expect(fpAfter).toBeLessThanOrEqual(fpBefore);
    expect(newPass).toBeLessThanOrEqual(legacyPass);
    await close();
  });
});