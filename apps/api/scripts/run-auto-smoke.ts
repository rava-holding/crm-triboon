/** smoke run-auto enrichment با mock — بدون API پولی */
import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { createApp } from "../src/app";
import { createDb } from "../src/db/client";
import { runMigrations } from "../src/db/migrate";
import { seed } from "../src/db/seed";
import { barterRequests, discoveryCandidates, discoveryJobs, settings } from "../src/db/schema";
import { ensureDefaultProfile } from "../src/scoring/profiles";
import { processEnrichmentJob } from "../src/discovery/candidate-enrichment/runner";
import { useFetchTransportForTests } from "../src/lib/safe-fetch";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("TEST_DATABASE_URL required");

const { db, close } = createDb(url);
const secretKey = randomBytes(32);
const deps = { db, secretKey, secureCookies: false };
const app = createApp(deps);

await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
await runMigrations(db);
await seed(db, { username: "admin", password: "admin-pass-123", name: "مدیر" });
await ensureDefaultProfile(db);
await db.insert(settings).values({ key: "discovery.scoringEngineV3", value: true }).onConflictDoUpdate({ target: settings.key, set: { value: sql`excluded.value` } });

const login = await app.request("/api/auth/login", {
  method: "POST",
  headers: { "content-type": "application/json", origin: "http://localhost", "sec-fetch-site": "same-origin" },
  body: JSON.stringify({ username: "admin", password: "admin-pass-123" }),
});
const cookie = login.headers.get("set-cookie")!.split(";")[0];

useFetchTransportForTests({ trustHost: () => true });
globalThis.fetch = async () => new Response("<html><head><title>T</title></head><body/></html>", { status: 200 }) as never;

const [req] = await db.insert(barterRequests).values({ code: "AUTO", title: "auto" }).returning({ id: barterRequests.id });
const [job] = await db.insert(discoveryJobs).values({ requestId: req.id, status: "done", query: "q", finishedAt: new Date(), active: false }).returning({ id: discoveryJobs.id });
const [cand] = await db.insert(discoveryCandidates).values({
  jobId: job.id, requestId: req.id, name: "Shop", domain: "auto-smoke.ir", source: "google", score: 50, facts: { siteText: "test" },
}).returning({ id: discoveryCandidates.id });

const runAuto = await app.request(`/api/discovery/${req.id}/candidates/${cand.id}/enrichment/run-auto`, {
  method: "POST",
  headers: { cookie, "content-type": "application/json", origin: "http://localhost", "sec-fetch-site": "same-origin" },
  body: JSON.stringify({ rescore: true }),
});
const body = await runAuto.json() as { jobId?: number; sections?: string[] };
if (runAuto.status !== 202 || !body.jobId) throw new Error(`run-auto failed ${runAuto.status} ${JSON.stringify(body)}`);
await processEnrichmentJob(deps, body.jobId);
const [row] = await db.select({ status: discoveryJobs.status }).from(discoveryJobs).where(eq(discoveryJobs.id, body.jobId));
if (row?.status !== "done") throw new Error(`enrichment job ${row?.status}`);
console.log("run-auto-smoke: OK sections", body.sections?.join(","));
await close();