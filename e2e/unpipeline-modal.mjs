/**
 * E2E فاز۲: اسکرین‌شات سه نوع مودال خروج از پایپ‌لاین
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { execSync } from "node:child_process";

const base = process.env.E2E_BASE ?? "http://127.0.0.1:8797";
const pass = process.env.E2E_PASS ?? process.env.ADMIN_PASSWORD;
const dbUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const outDir = join(process.cwd(), "ux-audit-out", "shots", "unpipeline-phase2");
mkdirSync(outDir, { recursive: true });

if (!pass || !dbUrl) throw new Error("E2E_PASS و TEST_DATABASE_URL لازم است");

const pgEnv = () => {
  const d = new URL(dbUrl.replace(/^postgres:/, "http:"));
  return {
    env: { ...process.env, PGPASSWORD: decodeURIComponent(d.password || "") },
    h: d.hostname,
    p: d.port || "5432",
    u: decodeURIComponent(d.username),
    db: d.pathname.slice(1),
  };
};

function psql(sql) {
  const { env, h, p, u, db } = pgEnv();
  execSync(`psql -h ${h} -p ${p} -U ${u} -d ${db} -v ON_ERROR_STOP=1 -c ${JSON.stringify(sql)}`, { env, stdio: "pipe" });
}

function psqlScalar(sql) {
  const { env, h, p, u, db } = pgEnv();
  return execSync(`psql -h ${h} -p ${p} -U ${u} -d ${db} -tAc ${JSON.stringify(sql)}`, { env, encoding: "utf8" }).trim();
}

async function api(ctx, path, init = {}) {
  const res = await ctx.request.fetch(`${base}/api${path}`, {
    method: init.method ?? "GET",
    headers: { ...(init.body !== undefined ? { "content-type": "application/json", origin: base } : {}) },
    data: init.body,
  });
  const text = await res.text();
  return { status: res.status(), body: text ? JSON.parse(text) : null };
}

const shot = async (page, name) => page.screenshot({ path: join(outDir, `${name}.png`), fullPage: false });

function seedSimple(requestId) {
  psql(`INSERT INTO discovery_jobs (request_id, status, query, active, finished_at) VALUES (${requestId}, 'done', 'e2e-up', false, now())`);
  const jid = psqlScalar(`select id from discovery_jobs where request_id=${requestId} order by id desc limit 1`);
  psql(`INSERT INTO discovery_candidates (job_id, request_id, name, domain, source, score, status) VALUES (${jid}, ${requestId}, 'SimpleCo', 'e2e-simple.ir', 'google', 90, 'pending')`);
}

function seedApproved(requestId, domain, name) {
  psql(`INSERT INTO discovery_jobs (request_id, status, query, active, finished_at) VALUES (${requestId}, 'done', 'e2e-up', false, now())`);
  const jid = psqlScalar(`select id from discovery_jobs where request_id=${requestId} order by id desc limit 1`);
  psql(`INSERT INTO suppliers (name, name_key, domain) VALUES ('${name}', '${name.toLowerCase().replace(/\s/g, "-")}', '${domain}') ON CONFLICT DO NOTHING`);
  const sid = psqlScalar(`select id from suppliers where domain='${domain}' limit 1`);
  psql(`INSERT INTO discovery_candidates (job_id, request_id, name, domain, source, score, status, existing_supplier_id) VALUES (${jid}, ${requestId}, '${name}', '${domain}', 'google', 91, 'approved', '${sid}')`);
  return sid;
}

async function openUnpipe(page, match) {
  const card = page.locator("article").filter({ hasText: match });
  await card.getByRole("button", { name: /^اقدامات/ }).click();
  await page.getByRole("menuitem", { name: /خارج کردن از پایپ‌لاین/ }).click();
}

async function runViewport(browser, { suffix, colorScheme, width, height }) {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: "fa-IR", colorScheme });
  const page = await ctx.newPage();
  await ctx.request.post(`${base}/api/auth/login`, { headers: { "content-type": "application/json", origin: base }, data: { username: "admin", password: pass } });

  const { body: r1 } = await api(ctx, "/requests", { method: "POST", body: { title: `simple ${suffix}` } });
  seedSimple(r1.id);
  const disc1 = await api(ctx, `/discovery/${r1.id}`);
  const c1 = disc1.body.candidates.find((c) => c.domain === "e2e-simple.ir");
  await api(ctx, "/discovery/decide", { method: "POST", body: { ids: [c1.id], action: "approve" } });
  await page.goto(`${base}/discovery?request=${r1.id}`);
  await page.waitForLoadState("networkidle");
  await openUnpipe(page, "e2e-simple.ir");
  await page.waitForTimeout(500);
  await shot(page, `01-modal-simple-${suffix}`);
  await page.keyboard.press("Escape");

  const { body: r2 } = await api(ctx, "/requests", { method: "POST", body: { title: `warn ${suffix}` } });
  const sid2 = seedApproved(r2.id, "e2e-warn.ir", "WarnCo");
  await api(ctx, `/requests/${r2.id}/leads`, { method: "POST", body: { supplierIds: [sid2] } });
  const leadW = (await api(ctx, `/discovery/${r2.id}`)).body.added?.find((x) => x.domain === "e2e-warn.ir")?.leadId;
  await api(ctx, `/leads/${leadW}/notes`, { method: "POST", body: { kind: "message", channel: "whatsapp", direction: "out", body: "e2e msg" } });
  await page.goto(`${base}/discovery?request=${r2.id}`);
  await page.waitForLoadState("networkidle");
  await openUnpipe(page, /e2e-warn|WarnCo/);
  await page.waitForTimeout(600);
  await shot(page, `02-modal-warning-${suffix}`);
  await page.getByPlaceholder(/اولویت/).fill("دیگر اولویت نیاز نیست");
  await shot(page, `02b-warning-filled-${suffix}`);
  await page.keyboard.press("Escape");

  const { body: r3 } = await api(ctx, "/requests", { method: "POST", body: { title: `forbid ${suffix}` } });
  const sid3 = seedApproved(r3.id, "e2e-meet.ir", "MeetBan");
  await api(ctx, `/requests/${r3.id}/leads`, { method: "POST", body: { supplierIds: [sid3] } });
  const leadM = (await api(ctx, `/discovery/${r3.id}`)).body.added?.find((x) => x.domain === "e2e-meet.ir")?.leadId;
  await api(ctx, `/leads/${leadM}/meetings`, { method: "POST", body: { scheduledAt: new Date(Date.now() + 86_400_000).toISOString() } });
  await page.goto(`${base}/discovery?request=${r3.id}`);
  await page.waitForLoadState("networkidle");
  await openUnpipe(page, /e2e-meet|MeetBan/);
  await page.waitForTimeout(600);
  await shot(page, `03-modal-forbidden-${suffix}`);
  await ctx.close();
}

const browser = await chromium.launch({ headless: true });
await runViewport(browser, { suffix: "desktop-light", colorScheme: "light", width: 1440, height: 900 });
await browser.close();
const browser2 = await chromium.launch({ headless: true });
await runViewport(browser2, { suffix: "desktop-dark", colorScheme: "dark", width: 1440, height: 900 });
await browser2.close();
const browser3 = await chromium.launch({ headless: true });
await runViewport(browser3, { suffix: "mobile-light", colorScheme: "light", width: 390, height: 844 });
await browser3.close();
console.log(JSON.stringify({ ok: true, shots: outDir }));