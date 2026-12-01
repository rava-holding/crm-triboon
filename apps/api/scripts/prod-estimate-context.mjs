/**
 * برآورد با نرخ‌های خوانده‌شده از Production (بدون کشف/AI).
 * ورودی: فایل TSV از SSH یا env PROD_MODEL
 */
import { randomBytes } from "node:crypto";
import { encryptSecret } from "../src/lib/secrets.js";
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { defaultScoringConfig } from "@triboon/shared";
import { createDb } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { seed } from "../src/db/seed.js";
import { ensureDefaultProfile } from "../src/scoring/profiles.js";
import { estimateDiscovery } from "../src/discovery/estimate.js";
import { estimateAdaptiveCalls, preScoreCap, marginalAiBreachesBudget } from "../src/discovery/adaptive.js";
import { aiUsage } from "../src/db/schema.js";

const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
if (!url) {
  console.error("TEST_DATABASE_URL required");
  process.exit(1);
}

const MODEL = process.env.PROD_MODEL ?? "anthropic/claude-haiku-5.5";
const enrichTop = Number(process.env.PROD_ENRICH_TOP ?? 12);
const seoCheckTop = Number(process.env.PROD_SEO_CHECK_TOP ?? 8);
const ratesFile = process.env.PROD_RATES_FILE;

const defaultRates = {
  ai_search: { [MODEL]: 0.0009 },
  query_gen: { [MODEL]: 0.000231 },
  discovery_score: { [MODEL]: 0.000821 },
  company_profile: { [MODEL]: 0.001265 },
};

const secretKey = randomBytes(32);
const { db, close } = createDb(url);
await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
await runMigrations(db);
await seed(db, { username: "e", password: "admin-pass-123", name: "e" });
await ensureDefaultProfile(db);
await db.execute(sql`
  insert into settings (key, value) values
    ('discovery.enrichTop', ${JSON.stringify(enrichTop)}::jsonb),
    ('seo.checkTop', ${JSON.stringify(seoCheckTop)}::jsonb),
    ('reach.enabled', 'true'::jsonb),
    ('ai.model', ${JSON.stringify(MODEL)}::jsonb)
  on conflict (key) do update set value = excluded.value
`);
await db.execute(sql`
  insert into settings (key, value, secret_ciphertext) values
    ('ai.openrouterApiKey', null, ${encryptSecret("sk-estimate-only", secretKey)})
  on conflict (key) do update set secret_ciphertext = excluded.secret_ciphertext, value = null
`);
await db.execute(sql`update scoring_profiles set config = jsonb_set(config, '{fetchSites}', 'false'::jsonb) where is_default`);

for (const [purpose, models] of Object.entries(defaultRates)) {
  for (const [model, cost] of Object.entries(models)) {
    for (let i = 0; i < 6; i++) {
      await db.insert(aiUsage).values({ purpose, model, promptTokens: 1000, completionTokens: 50, costUsd: String(cost) });
    }
  }
}

const queries = ["q1", "q2", "q3", "q4", "q5", "q6", "q7"];
const deps = { db, secretKey, secureCookies: false };
const rows = [];
for (const maxResults of [10, 15, 30, 50]) {
  const cfg = {
    ...defaultScoringConfig(),
    maxResults,
    minScore: 50,
    sources: { torob: true, emalls: false, google: true, web: true, custom: false, ai: true, aiModels: [MODEL] },
    fetchSites: false,
    criteria: defaultScoringConfig().criteria,
  };
  const est = await estimateDiscovery(deps, 1, cfg, { phrases: 7, queryList: queries });
  const ad = estimateAdaptiveCalls(maxResults, 0, 7);
  const soft = est.usdMax * 1.5;
  const marginal = est.usdTypical * 0.25;
  const atSpend = est.usdTypical * 0.85;
  const sum = (pred) => est.items.filter(pred).reduce((s, i) => s + i.usd, 0);
  rows.push({
    quota: maxResults,
    typical: est.usdTypical,
    max: est.usdMax,
    softBudget: soft,
    deepCap: preScoreCap(maxResults),
    queryGen: sum((i) => i.step === "query_gen"),
    aiMainAndSupplement: sum((i) => i.step.startsWith("ai_search")),
    score: sum((i) => i.step === "discovery_score"),
    enrich: sum((i) => i.step === "company_profile"),
    supplementRoundsEst: ad.supplementAiCalls,
    complementEst: ad.complementCalls,
    marginalBreachesSoftAt85pctTypical: marginalAiBreachesBudget(atSpend, soft, marginal),
    items: est.items.map((i) => ({ label: i.label, usd: i.usd, calls: i.calls })),
  });
}
console.log(JSON.stringify({ model: MODEL, enrichTop, seoCheckTop, seoInEstimateUsd: "سئو در runner با seo.checkTop؛ ردیف جدا در estimateDiscovery نیست", rows }, null, 2));
await close();