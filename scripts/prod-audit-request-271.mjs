#!/usr/bin/env node
/**
 * ممیزی پروداکشن نیاز ۲۷۱ (یخچال): وضعیت DB + (اختیاری) API کشف.
 * استفاده: E2E_USER=... E2E_PASS=... node scripts/prod-audit-request-271.mjs
 */
import { chromium } from "playwright";
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const requestId = 271;
const base = process.env.E2E_BASE ?? "https://triboon.dailyrecipeboxx.com";
const pass = process.env.E2E_PASS;
const user = process.env.E2E_USER ?? "omid";
const host = process.env.DEPLOY_HOST ?? "ubuntu@78.157.51.142";
const outDir = join(process.cwd(), "ux-audit-out", `prod-request-${requestId}`);
mkdirSync(outDir, { recursive: true });

const report = { requestId, base, at: new Date().toISOString(), checks: [] };

function check(name, ok, detail) {
  report.checks.push({ name, ok, detail });
}

function dbSql(sql) {
  const inner = sql.replace(/\s+/g, " ").trim();
  const remote = `cd triboon-crm && docker compose -f docker-compose.prod.yml --env-file .env.production exec -T db psql -U triboon -d triboon -t -A -c ${JSON.stringify(inner)}`;
  return execSync(`ssh -o BatchMode=yes ${host} ${JSON.stringify(remote)}`, { encoding: "utf8" }).trim();
}

try {
  report.deployedCommit = execSync(`ssh -o BatchMode=yes ${host} "cat triboon-crm/.deployed-commit"`, { encoding: "utf8" }).trim();
} catch {
  report.deployedCommit = null;
}

const jobLines = dbSql(
  `select id,status,(profile_snapshot->>'maxResults')::int,(profile_snapshot->'discoveryRun'->>'analysisMode'),coalesce((progress->'outcome'->>'saved')::int,0) from discovery_jobs where request_id=${requestId} order by id;`,
)
  .split("\n")
  .filter(Boolean)
  .map((line) => {
    const [id, status, maxResults, mode, saved] = line.split("|");
    return { id: +id, status, maxResults: +maxResults, mode, outcomeSaved: +saved };
  });

const byJob = dbSql(
  `select job_id,count(*) from discovery_candidates where request_id=${requestId} and status='pending' group by job_id order by job_id;`,
)
  .split("\n")
  .filter(Boolean)
  .map((l) => {
    const [jobId, n] = l.split("|");
    return { jobId: +jobId, pending: +n };
  });

report.db = {
  jobs: jobLines,
  pendingByJob: byJob,
  totalPending: +(dbSql(`select count(*) from discovery_candidates where request_id=${requestId} and status='pending';`) || "0"),
  internalsCheckpoint: dbSql(
    `select id,coalesce(jsonb_array_length(checkpoint->'internals'),0) from discovery_jobs where request_id=${requestId} order by id;`,
  ),
};

const pro = jobLines.find((j) => j.mode === "professional");
const fast = jobLines.find((j) => j.mode === "fast");
if (pro) {
  check("کشف حرفه‌ای: هدف ۵", pro.maxResults === 5, `maxResults=${pro.maxResults}`);
  const p = byJob.find((b) => b.jobId === pro.id);
  check("کشف حرفه‌ای: ۵ در صف", p?.pending === 5, `pending=${p?.pending ?? 0}`);
}
if (fast) {
  check("کشف سریع: هدف ۱۰ در snapshot", fast.maxResults === 10, `maxResults=${fast.maxResults}`);
  check(
    "اثر باگ سقف تجمعی (قبل از fix)",
    fast.outcomeSaved === 5 && fast.maxResults === 10,
    `outcome.saved=${fast.outcomeSaved} — با ۵ تا از قبل فقط ۵ جای خالی تا سقف ۱۰ پر شد`,
  );
}

report.expectedAfterFix =
  "پس از دیپلوی: هر اجرای جدید N دامنهٔ تازه اضافه می‌کند؛ برای رسیدن به ۱۰+۵+۳≈۱۸ می‌توانید یک اجرای سریع ۱۰ تازه دیگر بزنید (جمع وب ≈۲۰).";

if (pass) {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ locale: "fa-IR" });
  const login = await ctx.request.post(`${base}/api/auth/login`, {
    headers: { "content-type": "application/json", origin: base },
    data: { username: user, password: pass },
  });
  if (login.ok()) {
    const res = await ctx.request.get(`${base}/api/discovery/${requestId}`, { headers: { origin: base } });
    report.api = await res.json().catch(() => ({ error: res.status() }));
  } else report.api = { loginFailed: login.status() };
  await browser.close();
} else report.api = { skipped: "E2E_PASS not set" };

writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));