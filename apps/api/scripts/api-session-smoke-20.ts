/**
 * smoke سبک API: ۲۰ session احرازشده، ۲۰ job مستقل — بدون worker سنگین و بدون API پولی.
 */
import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { createApp } from "../src/app";
import { createDb } from "../src/db/client";
import { runMigrations } from "../src/db/migrate";
import { seed } from "../src/db/seed";
import { barterRequests, discoveryJobs } from "../src/db/schema";
import { ensureDefaultProfile } from "../src/scoring/profiles";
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
useFetchTransportForTests({ trustHost: () => true });
globalThis.fetch = async () => new Response("{}", { status: 404 }) as never;

const loginBody = JSON.stringify({ username: "admin", password: "admin-pass-123" });
const loginOpts = {
  method: "POST",
  headers: { "content-type": "application/json", origin: "http://localhost", "sec-fetch-site": "same-origin" as const },
  body: loginBody,
};

const n = 20;
const cookies = await Promise.all(
  Array.from({ length: n }, async () => {
    const res = await app.request("/api/auth/login", loginOpts);
    if (res.status !== 200) throw new Error(`login ${res.status}`);
    const raw = res.headers.get("set-cookie");
    if (!raw) throw new Error("no session cookie");
    return raw.split(";")[0];
  }),
);
if (new Set(cookies).size !== n) throw new Error("sessions should be distinct cookies");

const requestIds: number[] = [];
for (let i = 0; i < n; i++) {
  const [row] = await db.insert(barterRequests).values({ code: `S20-${i}`, title: `smoke-${i}` }).returning({ id: barterRequests.id });
  const marker = 1000 + i;
  await db.insert(discoveryJobs).values({
    requestId: row.id,
    status: i % 5 === 0 ? "queued" : "done",
    query: `q-${i}`,
    finishedAt: i % 5 === 0 ? null : new Date(),
    active: i % 5 === 0,
    progress: { counts: { saved: marker, requested: 20, found: marker } },
  });
  requestIds.push(row.id);
}

const payloads = await Promise.all(
  requestIds.map(async (requestId, i) => {
    const res = await app.request(`/api/discovery/${requestId}`, {
      headers: { cookie: cookies[i], origin: "http://localhost", "sec-fetch-site": "same-origin" },
    });
    if (res.status !== 200) throw new Error(`GET discovery ${requestId} → ${res.status}`);
    return res.json() as Promise<{ job?: { id: number; progress?: { counts?: { saved?: number } } } | null }>;
  }),
);

for (let i = 0; i < n; i++) {
  const saved = payloads[i].job?.progress?.counts?.saved;
  const expected = 1000 + i;
  if (saved !== expected) throw new Error(`progress bleed: req ${requestIds[i]} expected saved=${expected} got=${saved}`);
}

const cross = await app.request(`/api/discovery/${requestIds[0]}`, {
  headers: { cookie: cookies[19], origin: "http://localhost", "sec-fetch-site": "same-origin" },
});
if (cross.status !== 200) throw new Error(`cross session read ${cross.status}`);
const crossBody = await cross.json() as { job?: { progress?: { counts?: { saved?: number } } } };
if (crossBody.job?.progress?.counts?.saved !== 1000) throw new Error("cross-session wrong job payload");

console.log(`api-session-smoke-20: OK (${n} sessions, ${n} jobs, progress isolated)`);
await close();