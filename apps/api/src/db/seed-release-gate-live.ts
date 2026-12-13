/**
 * دادهٔ لوکال برای Final Release Gate: یک نیاز + کشف smart تمام‌شده + ≥۱۰ کاندید با breakdown واقعی.
 * فقط DATABASE_URL لوکال. اجرا: pnpm --filter @triboon/api db:seed-release-gate-live
 */
import { eq, sql } from "drizzle-orm";
import {
  applyOverrides,
  defaultScoringConfig,
  scoreCandidate,
  stampAnalysisExecutionOnRun,
  type CandidateFacts,
  type DiscoveryAnalysisMode,
} from "@triboon/shared";
import { requireEnv } from "../env";
import { createDb } from "./client";
import { ensureDefaultProfile } from "../scoring/profiles";
import {
  barterRequests,
  discoveryCandidates,
  discoveryJobs,
  organizations,
  users,
} from "./schema";

const REQUEST_CODE = "BTR-RG-V4";
const url = requireEnv("DATABASE_URL");
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(url) || process.env.NODE_ENV === "production") {
  throw new Error("seed-release-gate-live فقط روی دیتابیس لوکال اجرا می‌شود");
}

function breakdownFor(facts: CandidateFacts) {
  const cfg = defaultScoringConfig();
  return scoreCandidate(cfg, facts).breakdown;
}

const SUPPLIERS: { name: string; domain: string; score: number; facts: CandidateFacts }[] = [
  { name: "ایرانیان‌پک", domain: "rg-v4-iranianpack.ir", score: 84, facts: { name: "ایرانیان‌پک", domain: "rg-v4-iranianpack.ir", exactProduct: true, productNameMatch: true, sameCategory: true, textMatch: 0.9, city: "تهران", calls: 12, answered: 10, deals: 2, partner: true, searchedSources: 2, sources: ["google"], rank: 1 } },
  { name: "آوین‌پک", domain: "rg-v4-avinpack.ir", score: 82, facts: { name: "آوین‌پک", domain: "rg-v4-avinpack.ir", exactProduct: true, productNameMatch: true, textMatch: 0.85, city: "کرج", calls: 8, answered: 6, deals: 1, searchedSources: 2, sources: ["google"], rank: 2 } },
  { name: "گودپک", domain: "rg-v4-goodpack.ir", score: 81, facts: { name: "گودپک", domain: "rg-v4-goodpack.ir", productNameMatch: true, textMatch: 0.8, calls: 5, answered: 3, searchedSources: 1, sources: ["google"], rank: 3 } },
  { name: "رئال‌پک", domain: "rg-v4-realpack.ir", score: 79, facts: { name: "رئال‌پک", domain: "rg-v4-realpack.ir", exactProduct: true, productNameMatch: true, textMatch: 0.75, city: "اصفهان", searchedSources: 2, sources: ["torob"], rank: 4 } },
  { name: "بسته‌بر", domain: "rg-v4-bastebar.ir", score: 76, facts: { name: "بسته‌بر", domain: "rg-v4-bastebar.ir", productNameMatch: true, textMatch: 0.7, calls: 2, answered: 1, searchedSources: 1, sources: ["google"], rank: 5 } },
  { name: "پک‌نو", domain: "rg-v4-packno.ir", score: 74, facts: { name: "پک‌نو", domain: "rg-v4-packno.ir", textMatch: 0.65, productNameMatch: true, searchedSources: 2, sources: ["google"], rank: 6 } },
  { name: "کارتن‌ساز", domain: "rg-v4-kartonsaz.ir", score: 71, facts: { name: "کارتن‌ساز", domain: "rg-v4-kartonsaz.ir", textMatch: 0.6, calls: 1, answered: 0, searchedSources: 1, sources: ["google"], rank: 7 } },
  { name: "ظرف‌پلاس", domain: "rg-v4-zarfplus.ir", score: 68, facts: { name: "ظرف‌پلاس", domain: "rg-v4-zarfplus.ir", productNameMatch: false, textMatch: 0.55, evidenceTextMatch: 1, searchedSources: 1, sources: ["google"], rank: 8 } },
  { name: "بسته‌بندی شرق", domain: "rg-v4-shargh.ir", score: 65, facts: { name: "بسته‌بندی شرق", domain: "rg-v4-shargh.ir", textMatch: 0.5, city: "مشهد", searchedSources: 1, sources: ["google"], rank: 9 } },
  { name: "آرتاپک", domain: "rg-v4-artapack.ir", score: 62, facts: { name: "آرتاپک", domain: "rg-v4-artapack.ir", textMatch: 0.45, productNameMatch: true, searchedSources: 1, sources: ["ai:test"], rank: 10 } },
  { name: "پلاستیک‌فا", domain: "rg-v4-plastikfa.ir", score: 58, facts: { name: "پلاستیک‌فا", domain: "rg-v4-plastikfa.ir", textMatch: 0.4, searchedSources: 1, sources: ["google"], rank: 11 } },
  { name: "عمده‌پک", domain: "rg-v4-omdepack.ir", score: 55, facts: { name: "عمده‌پک", domain: "rg-v4-omdepack.ir", textMatch: 0.35, calls: 0, answered: 0, searchedSources: 1, sources: ["google"], rank: 12 } },
];

async function main() {
  const { db, close } = createDb(url);
  const profile = await ensureDefaultProfile(db);
  const mode: DiscoveryAnalysisMode = "smart";
  const maxResults = 10;
  const snapshot = applyOverrides(defaultScoringConfig(), {
    maxResults,
    discoveryRun: stampAnalysisExecutionOnRun({ analysisMode: mode }, maxResults),
  });
  const [tri] = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.code, "triboon"));
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.username, "admin")).limit(1);
  if (!tri || !admin) throw new Error("ابتدا pnpm db:seed را روی همین دیتابیس بزنید");

  let [req] = await db.select({ id: barterRequests.id }).from(barterRequests).where(eq(barterRequests.code, REQUEST_CODE));
  if (!req) {
    [req] = await db
      .insert(barterRequests)
      .values({
        code: REQUEST_CODE,
        title: "جعبه پیتزا عمده (Release Gate V4)",
        organizationId: tri.id,
        purpose: "internal_need",
        status: "open",
        searchQueries: ["جعبه پیتزا عمده", "تولیدکننده جعبه پیتزا", "بسته‌بندی پیتزا"],
        description: "نیاز آزمایشی پنل امتیاز زنده و کشف هوشمند — فقط لوکال",
      })
      .returning({ id: barterRequests.id });
  } else {
    await db.update(barterRequests).set({
      title: "جعبه پیتزا عمده (Release Gate V4)",
      searchQueries: ["جعبه پیتزا عمده", "تولیدکننده جعبه پیتزا", "بسته‌بندی پیتزا"],
      status: "open",
    }).where(eq(barterRequests.id, req.id));
    await db.delete(discoveryCandidates).where(eq(discoveryCandidates.requestId, req.id));
    await db.execute(sql`delete from discovery_jobs where request_id = ${req.id} and kind = 'builtin'`);
  }

  const finished = new Date();
  const started = new Date(finished.getTime() - 180_000);
  const [job] = await db
    .insert(discoveryJobs)
    .values({
      requestId: req.id,
      query: "جعبه پیتزا عمده",
      kind: "builtin",
      status: "done",
      startedBy: admin.id,
      profileId: profile.id,
      profileSnapshot: snapshot,
      active: false,
      startedAt: started,
      finishedAt: finished,
      log: ["کشف هوشمند (seed release gate)", "۱۲ فینالیست · تحقیق و بک‌لینک برای همه"],
      estimate: { usdTypical: 0.042, usdMax: 0.055, pricedBy: "blended", analysisMode: "smart" },
    })
    .returning({ id: discoveryJobs.id });

  const ranked = [...SUPPLIERS].sort((a, b) => b.score - a.score);
  for (const s of ranked) {
    const breakdown = breakdownFor(s.facts);
    await db.insert(discoveryCandidates).values({
      jobId: job.id,
      requestId: req.id,
      name: s.name,
      domain: s.domain,
      source: "google",
      score: s.score,
      aiReason: "شواهد تطابق نیاز (seed)",
      breakdown,
      facts: {
        siteText: `${s.name} — جعبه پیتزا و بسته‌بندی`,
        discoveryScores: { scoringEngineVersion: "v3", needFit: { displayScore: s.score } },
        backlinkStatus: "done",
        companyResearchStatus: "done",
      },
      status: "pending",
    });
  }

  await close();
  console.log(JSON.stringify({ requestId: req.id, jobId: job.id, candidates: ranked.length, url: `/discovery?request=${req.id}` }));
}

main().catch((e) => { console.error(e); process.exit(1); });