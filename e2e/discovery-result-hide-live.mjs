/**
 * E2E واقعی فاز۱: حذف/بازگردانی نتایج کشف — UI + API + DB تست
 * اجرا: scripts/e2e-discovery-hide.sh
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { execSync } from "node:child_process";

const base = process.env.E2E_BASE ?? "http://127.0.0.1:8799";
const pass = process.env.E2E_PASS ?? process.env.ADMIN_PASSWORD;
const dbUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const outDir = join(process.cwd(), "ux-audit-out", "shots", "discovery-hide-phase1");
mkdirSync(outDir, { recursive: true });

if (!pass) throw new Error("ADMIN_PASSWORD یا E2E_PASS لازم است");

const shot = async (page, name) => {
  await page.screenshot({ path: join(outDir, `${name}.png`), fullPage: false });
};

async function api(ctx, path, init = {}) {
  const res = await ctx.request.fetch(`${base}/api${path}`, {
    method: init.method ?? "GET",
    headers: { ...(init.body !== undefined ? { "content-type": "application/json", origin: base } : {}) },
    data: init.body,
  });
  const text = await res.text();
  let body;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { status: res.status(), body };
}

function psql(sql) {
  if (!dbUrl) throw new Error("TEST_DATABASE_URL لازم است");
  const d = new URL(dbUrl.replace(/^postgres:/, "http:"));
  const env = { ...process.env, PGPASSWORD: decodeURIComponent(d.password || "") };
  execSync(
    `psql -h ${d.hostname} -p ${d.port || "5432"} -U ${decodeURIComponent(d.username)} -d ${d.pathname.slice(1)} -v ON_ERROR_STOP=1 -c ${JSON.stringify(sql)}`,
    { env, stdio: "pipe" },
  );
}

function seedDiscovery(requestId) {
  const dd = new URL(dbUrl.replace(/^postgres:/, "http:"));
  const env = { ...process.env, PGPASSWORD: decodeURIComponent(dd.password || "") };
  const d = dd;
  const raw = execSync(
    `psql -h ${d.hostname} -p ${d.port || "5432"} -U ${decodeURIComponent(d.username)} -d ${d.pathname.slice(1)} -tAc "INSERT INTO discovery_jobs (request_id, status, query, active, finished_at) VALUES (${requestId}, 'done', 'e2e-hide', false, now()) RETURNING id"`,
    { env, encoding: "utf8" },
  ).trim();
  const jobId = raw.match(/\d+/)?.[0];
  psql(
    `INSERT INTO discovery_candidates (job_id, request_id, name, domain, city, source, score, status) VALUES (${jobId}, ${requestId}, 'Hide Pending', 'hide-ui-pend.ir', 'تهران', 'google', 88, 'pending'), (${jobId}, ${requestId}, 'Hide Reject', 'hide-ui-rej.ir', null, 'google', 40, 'rejected')`,
  );
  psql(`INSERT INTO suppliers (name, name_key, domain) VALUES ('InPipe Co', 'inpipe-co', 'hide-ui-pipe.ir') ON CONFLICT DO NOTHING`);
  psql(
    `INSERT INTO discovery_candidates (job_id, request_id, name, domain, source, score, status, existing_supplier_id) SELECT ${jobId}, ${requestId}, 'In Pipe', 'hide-ui-pipe.ir', 'google', 92, 'approved', s.id FROM suppliers s WHERE s.domain='hide-ui-pipe.ir' LIMIT 1`,
  );
  return jobId;
}

async function openCardMenu(page, card) {
  await card.getByRole("button", { name: /^اقدامات/ }).click();
}

async function runViewport(browser, { width, height, suffix, colorScheme }) {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: "fa-IR", colorScheme });
  const page = await ctx.newPage();
  const problems = [];
  page.on("response", (r) => { if (r.status() >= 400 && r.url().includes("/api/") && !r.url().includes("/auth/me")) problems.push(`${r.status()} ${r.url()}`); });

  const loginRes = await ctx.request.post(`${base}/api/auth/login`, {
    headers: { "content-type": "application/json", origin: base },
    data: { username: process.env.E2E_USER ?? "admin", password: pass },
  });
  if (!loginRes.ok()) throw new Error(`ورود نشد: ${loginRes.status()}`);

  const { body: req } = await api(ctx, "/requests", { method: "POST", body: { title: `QA hide ${suffix}` } });
  const requestId = req.id;
  seedDiscovery(requestId);
  const disc0 = await api(ctx, `/discovery/${requestId}`);
  const pipeCand = disc0.body.candidates?.find((c) => c.domain === "hide-ui-pend.ir");
  const addedPipe = disc0.body.added?.find((x) => x.domain === "hide-ui-pipe.ir");
  if (!pipeCand) throw new Error("کاندید pending نیست");
  const supplierId = addedPipe?.supplierId;
  if (!supplierId) throw new Error("supplier پایپ‌لاین نیست");
  if (!addedPipe?.leadId) {
    const addLead = await api(ctx, `/requests/${requestId}/leads`, { method: "POST", body: { supplierIds: [supplierId] } });
    if ((addLead.body.added ?? 0) < 1 && (addLead.body.reactivated ?? 0) < 1) throw new Error(`سرنخ ساخته نشد: ${JSON.stringify(addLead.body)}`);
  }
  const disc1 = await api(ctx, `/discovery/${requestId}`);
  const activeRow = disc1.body.added?.find((x) => x.domain === "hide-ui-pipe.ir");
  if (!activeRow?.leadId) throw new Error("seed ناقص");
  const reqBaseline = await api(ctx, `/requests/${requestId}`);
  const activeLeadsBaseline = reqBaseline.body.leads?.active ?? 0;

  await page.goto(`${base}/discovery?request=${requestId}`);
  await page.waitForLoadState("networkidle");

  const pendCard = page.locator("article").filter({ hasText: "hide-ui-pend.ir" });
  await pendCard.waitFor({ timeout: 20000 });
  await openCardMenu(page, pendCard);
  await shot(page, `01-card-menu-normal-${suffix}`);
  await page.keyboard.press("Escape");

  const pipeCard = page.locator("article").filter({ hasText: /hide-ui-pipe\.ir|InPipe/i });
  await openCardMenu(page, pipeCard);
  await shot(page, `02-card-menu-in-pipeline-${suffix}`);
  await page.keyboard.press("Escape");

  await openCardMenu(page, pipeCard);
  await page.getByRole("menuitem", { name: /حذف از نتایج کشف/ }).click();
  await shot(page, `02b-modal-hide-confirm-${suffix}`);
  await page.getByRole("button", { name: /حذف از نتایج/, exact: true }).click();
  await page.getByText(/از نتایج کشف حذف شد|قبلاً حذف/, { exact: false }).waitFor({ timeout: 10000 });
  await shot(page, `03-after-hide-in-pipe-${suffix}`);

  const reqAfterHide = await api(ctx, `/requests/${requestId}`);
  if ((reqAfterHide.body.leads?.active ?? 0) !== activeLeadsBaseline) throw new Error("شمارنده سرنخ فعال عوض شد");

  const discH = await api(ctx, `/discovery/${requestId}`);
  if (!discH.body.hidden?.some((h) => h.domain === "hide-ui-pipe.ir")) throw new Error("hidden API نیست");
  if (discH.body.added?.some((x) => x.domain === "hide-ui-pipe.ir")) throw new Error("هنوز در added است");
  const leadStill = await api(ctx, `/leads/${activeRow.leadId}`);
  if (leadStill.status !== 200 || leadStill.body.archivedAt) throw new Error("سرنخ آرشیو شد");

  await page.getByRole("button", { name: /حذف‌شده‌ها/ }).click();
  await page.waitForTimeout(400);
  await shot(page, `04-filter-hidden-${suffix}`);

  const hiddenCard = page.locator("article").filter({ hasText: /hide-ui-pipe\.ir|InPipe/i });
  await openCardMenu(page, hiddenCard.first());
  await page.getByRole("menuitem", { name: /بازگردانی به نتایج/ }).click();
  await page.getByText(/به نتایج برگشت/, { exact: false }).waitFor({ timeout: 10000 });
  await shot(page, `05-restore-single-${suffix}`);

  await page.goto(`${base}/discovery?request=${requestId}`);
  await page.waitForLoadState("networkidle");
  const pend = page.locator("article").filter({ hasText: "hide-ui-pend.ir" });
  const pipeAgain = page.locator("article").filter({ hasText: /hide-ui-pipe\.ir|InPipe/i });
  await openCardMenu(page, pend);
  await page.getByRole("menuitem", { name: /حذف از نتایج کشف/ }).click();
  await page.getByRole("button", { name: /حذف از نتایج/, exact: true }).click();
  await page.getByText(/از نتایج کشف حذف شد|قبلاً حذف/, { exact: false }).waitFor({ timeout: 10000 });
  await openCardMenu(page, pipeAgain);
  await page.getByRole("menuitem", { name: /حذف از نتایج کشف/ }).click();
  await page.getByRole("button", { name: /حذف از نتایج/, exact: true }).click();
  await page.getByText(/از نتایج کشف حذف شد|قبلاً حذف/, { exact: false }).waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: /حذف‌شده‌ها/ }).click();
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: "انتخاب همه" }).click();
  const bulkRestore = page.getByRole("button", { name: /بازگردانی .*مورد/ });
  await bulkRestore.click();
  await page.getByText(/به نتایج برگشت/, { exact: false }).waitFor({ timeout: 10000 });
  await shot(page, `06-restore-bulk-${suffix}`);

  await api(ctx, `/discovery/${requestId}/hide`, { method: "POST", body: { keys: ["h:hide-ui-pipe.ir"] } });
  psql(
    `INSERT INTO discovery_candidates (job_id, request_id, name, domain, source, score, status) SELECT id, ${requestId}, 'ShouldSkip', 'hide-ui-pipe.ir', 'google', 50, 'pending' FROM discovery_jobs WHERE request_id=${requestId} ORDER BY id DESC LIMIT 1 ON CONFLICT (request_id, domain) DO NOTHING`,
  );
  const discRediscover = await api(ctx, `/discovery/${requestId}`);
  const dup = discRediscover.body.candidates?.find((c) => c.domain === "hide-ui-pipe.ir" && c.name === "ShouldSkip");
  if (dup) throw new Error("کاندید تکراری پس از hide در فهرست است");

  await browser.close();
  if (problems.length) throw new Error(problems.join("\n"));
  return { requestId, outDir };
}

const browser = await chromium.launch({ headless: true, ...(process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME } : {}) });
await runViewport(browser, { width: 1440, height: 900, suffix: "desktop-light", colorScheme: "light" });
const browser2 = await chromium.launch({ headless: true, ...(process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME } : {}) });
await runViewport(browser2, { width: 1440, height: 900, suffix: "desktop-dark", colorScheme: "dark" });
const browser3 = await chromium.launch({ headless: true, ...(process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME } : {}) });
await runViewport(browser3, { width: 390, height: 844, suffix: "mobile-light", colorScheme: "light" });
console.log(JSON.stringify({ ok: true, shots: outDir }));