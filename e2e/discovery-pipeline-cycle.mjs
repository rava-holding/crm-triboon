/**
 * E2E واقعی: فرانت + API + DB تست — افزودن → خارج کردن → بازیابی + refresh و گروهی
 * اجرا: scripts/e2e-discovery-pipeline.sh
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { execSync } from "node:child_process";

const base = process.env.E2E_BASE ?? "http://127.0.0.1:8799";
const pass = process.env.E2E_PASS ?? process.env.ADMIN_PASSWORD;
const dbUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const outDir = join(process.cwd(), "ux-audit-out", "shots", "discovery-pipeline-cycle-live");
mkdirSync(outDir, { recursive: true });

if (!pass) throw new Error("ADMIN_PASSWORD یا E2E_PASS لازم است");

const shot = async (page, name) => {
  await page.screenshot({ path: join(outDir, `${name}.png`), fullPage: false });
};

async function api(ctx, path, init = {}) {
  const method = init.method ?? "GET";
  const res = await ctx.request.fetch(`${base}/api${path}`, {
    method,
    headers: {
      ...(init.body !== undefined ? { "content-type": "application/json", origin: base } : {}),
    },
    data: init.body,
  });
  const text = await res.text();
  let body;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { status: res.status(), body };
}

function sqlSeedCandidates(requestId) {
  if (!dbUrl) throw new Error("TEST_DATABASE_URL برای seed لازم است");
  const d = new URL(dbUrl.replace(/^postgres:/, "http:"));
  const env = { ...process.env, PGPASSWORD: decodeURIComponent(d.password || "") };
  const psql = (sql) =>
    execSync(`psql -h ${d.hostname} -p ${d.port || "5432"} -U ${decodeURIComponent(d.username)} -d ${d.pathname.slice(1)} -v ON_ERROR_STOP=1 -c ${JSON.stringify(sql)}`, { env, stdio: "pipe" });
  const raw = execSync(
    `psql -h ${d.hostname} -p ${d.port || "5432"} -U ${decodeURIComponent(d.username)} -d ${d.pathname.slice(1)} -tAc "INSERT INTO discovery_jobs (request_id, status, query, active, finished_at) VALUES (${requestId}, 'done', 'e2e-mock', false, now()) RETURNING id"`,
    { env, encoding: "utf8" },
  ).trim();
  const jid = raw.match(/\d+/)?.[0];
  if (!jid) throw new Error(`job id نامعتبر: ${raw}`);
  psql(`INSERT INTO discovery_candidates (job_id, request_id, name, domain, city, source, score, status) VALUES (${jid}, ${requestId}, 'E2E Pipeline Shop', 'e2e-pipe.ir', 'تهران', 'google', 91, 'pending'), (${jid}, ${requestId}, 'E2E Active', 'e2e-active.ir', null, 'google', 90, 'pending')`);
  return jid;
}

async function runTheme(colorScheme, suffix) {
  const browser = await chromium.launch({ headless: true, ...(process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME } : {}) });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fa-IR", colorScheme });
  const page = await ctx.newPage();
  const problems = [];
  page.on("response", (r) => { if (r.status() >= 400 && r.url().includes("/api/") && !r.url().includes("/auth/me")) problems.push(`${r.status()} ${r.url()}`); });

  const loginRes = await ctx.request.post(`${base}/api/auth/login`, {
    headers: { "content-type": "application/json", origin: base },
    data: { username: process.env.E2E_USER ?? "admin", password: pass },
  });
  if (!loginRes.ok()) {
    const err = await loginRes.text();
    throw new Error(`ورود API نشد (${loginRes.status()}): ${err}`);
  }
  await page.goto(`${base}/discovery`);
  await page.waitForLoadState("networkidle");

  const { body: req } = await api(ctx, "/requests", { method: "POST", body: { title: `چرخه پایپ‌لاین e2e ${suffix}` } });
  const requestId = req.id;
  sqlSeedCandidates(requestId);

  const disc = await api(ctx, `/discovery/${requestId}`);
  const pending = disc.body.candidates ?? [];
  const main = pending.find((c) => c.domain === "e2e-pipe.ir");
  const activeCand = pending.find((c) => c.domain === "e2e-active.ir");
  if (!main) throw new Error("کاندید e2e-pipe.ir در DB نیست");
  await api(ctx, "/discovery/decide", { method: "POST", body: { ids: [main.id], action: "approve" } });
  await api(ctx, "/discovery/decide", { method: "POST", body: { ids: [activeCand.id], action: "approve" } });

  const afterAdd = await api(ctx, `/discovery/${requestId}`);
  const addedRow = afterAdd.body.added?.find((x) => x.domain === "e2e-pipe.ir");
  if (!addedRow?.leadId) throw new Error("سرنخ فعال بعد از approve نیست");
  const leadId = addedRow.leadId;
  const supplierId = addedRow.supplierId;
  const note = await api(ctx, `/leads/${leadId}/notes`, { method: "POST", body: { kind: "note", body: "یادداشت e2e قبل از خارج شدن" } });
  if (note.status >= 400) throw new Error(`ثبت یادداشت نشد: ${note.status}`);

  await page.goto(`${base}/discovery?request=${requestId}`);
  const pipeCard = page.locator("article").filter({ hasText: "e2e-pipe.ir" });
  await pipeCard.waitFor({ timeout: 15000 });
  await pipeCard.getByText("در پایپ‌لاین", { exact: false }).waitFor();
  await shot(page, `01-active-pipeline-${suffix}`);

  const unpipeViaUi = async () => {
    await pipeCard.scrollIntoViewIfNeeded();
    await pipeCard.getByRole("button", { name: /^اقدامات/ }).click();
    const unpipeItem = page.getByRole("menuitem", { name: /خارج کردن از پایپ‌لاین/ });
    await unpipeItem.waitFor({ state: "visible" });
    await unpipeItem.evaluate((el) => el.click());
    await page.getByRole("heading", { name: /خارج کردن از پایپ‌لاین/ }).waitFor({ timeout: 10000 });
    const reasonField = page.getByPlaceholder(/اولویت|دلیل/);
    if (await reasonField.count()) await reasonField.fill("تست e2e خروج از پایپ‌لاین");
    await page.getByRole("button", { name: "خارج کردن", exact: true }).click();
    await page.getByText("از پایپ‌لاین خارج شد", { exact: false }).waitFor({ timeout: 15000 });
  };

  if (colorScheme === "light") {
    await unpipeViaUi();
    const discU = await api(ctx, `/discovery/${requestId}`);
    const afterUn = discU.body.added?.find((x) => x.domain === "e2e-pipe.ir");
    if (afterUn?.leadId) throw new Error("leadId هنوز فعال است پس از unpipe");
    const discRefresh = page.waitForResponse((r) => r.url().includes(`/api/discovery/${requestId}`) && r.status() === 200);
    await page.reload();
    await discRefresh;
    await page.waitForLoadState("networkidle");
    const removedCard = page.locator("article").filter({ hasText: "e2e-pipe.ir" });
    await removedCard.waitFor({ timeout: 15000 });
    await removedCard.getByText("خارج از پایپ‌لاین", { exact: false }).waitFor({ timeout: 15000 });
    await shot(page, `02-removed-readdable-${suffix}`);

    await removedCard.getByRole("button", { name: "انتخاب" }).click();
    await page.getByRole("button", { name: /افزودن.*به پایپ‌لاین/ }).click();
    await page.getByText(/بازیابی شد|سرنخ جدید/, { exact: false }).waitFor({ timeout: 10000 });
    await page.getByText("در پایپ‌لاین", { exact: false }).first().waitFor({ timeout: 10000 });
    await shot(page, `03-reactivated-${suffix}`);

    await page.reload();
    await page.getByText("در پایپ‌لاین", { exact: false }).first().waitFor({ timeout: 10000 });
    await shot(page, `04-after-refresh-${suffix}`);

    const disc2 = await api(ctx, `/discovery/${requestId}`);
    const row2 = disc2.body.added?.find((x) => x.domain === "e2e-pipe.ir");
    if (row2?.leadId !== leadId) throw new Error(`شناسه سرنخ عوض شد: ${row2?.leadId} !== ${leadId}`);
  } else {
    const prev = (await api(ctx, `/leads/${leadId}/unpipeline-preview`)).body;
    await api(ctx, `/leads/${leadId}/unpipeline`, { method: "POST", body: { version: prev.version, reason: "تست e2e گروهی" } });
    const archived = await api(ctx, `/discovery/${requestId}`);
    const archRow = archived.body.added?.find((x) => x.domain === "e2e-pipe.ir");
    if (!archRow?.supplierId) throw new Error("supplierId پس از unpipe نیست");
    const activeSup = archived.body.added?.find((x) => x.domain === "e2e-active.ir")?.supplierId;
    const bulk = await api(ctx, `/requests/${requestId}/leads`, {
      method: "POST",
      body: { supplierIds: [supplierId, activeSup].filter(Boolean) },
    });
    if (!(bulk.body.reactivated >= 1)) throw new Error(`بازیابی گروهی نشد: ${JSON.stringify(bulk.body)}`);
    if (!(bulk.body.skippedActive >= 1)) throw new Error(`انتظار skippedActive برای مورد فعال: ${JSON.stringify(bulk.body)}`);
    const n2 = await api(ctx, `/discovery/${requestId}`);
    const row3 = n2.body.added?.find((x) => x.domain === "e2e-pipe.ir");
    if (row3?.leadId !== leadId) throw new Error("بعد از بازیابی گروهی شناسه سرنخ عوض شد");
    const leadDetail = await api(ctx, `/leads/${leadId}`);
    if (!JSON.stringify(leadDetail.body).includes("یادداشت e2e")) throw new Error("یادداشت پس از بازیابی نیست");
  }

  await browser.close();
  if (problems.length) throw new Error(problems.join("\n"));
  return { requestId, leadId, supplierId };
}

console.log("E2E discovery pipeline — light");
await runTheme("light", "light");
console.log("E2E discovery pipeline — dark (API bulk)");
await runTheme("dark", "dark");
console.log("OK — shots in", outDir);