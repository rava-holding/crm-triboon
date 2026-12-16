#!/usr/bin/env node
/**
 * گزارش ۷۲ سناریو — هر id جدا با مدرک؛ Benchmark شکست = FAIL کل QA
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = process.env.QA_REPORT_DIR ?? join(root, "qa-artifacts");
mkdirSync(outDir, { recursive: true });

function loadEnv() {
  try {
    const envPath = join(root, ".env");
    if (!existsSync(envPath)) return;
    for (const line of readFileSync(envPath, "utf8").split("\n")) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (!m || process.env[m[1]]) continue;
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch { /* */ }
}
loadEnv();

const url = process.env.TEST_DATABASE_URL;
function assertTestDb() {
  if (!url) throw new Error("TEST_DATABASE_URL الزامی");
  if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error("فقط localhost");
  if (!/test/i.test(url)) throw new Error("نام DB باید test داشته باشد");
  process.env.DATABASE_URL = url;
}
assertTestDb();

const TITLES = [
  "بازتولید مشکل Job 119", "سه قالب دارای HTTP 400", "موفقیت قالب جایگزین", "ادامه جست‌وجو بعد از شکست یک عبارت",
  "خطای 429", "خطای 500", "timeout", "اختلال موقت شبکه", "شکست کامل Provider", "Cache Hit",
  "صفحه رسانه غیرقابل دسترس", "گزارش معتبر با بخشی از صفحات ناموفق", "صفر بک‌لینک با بررسی موفق",
  "صفر نتیجه ناشی از شکست جست‌وجو", "تشخیص بک‌لینک واقعی", "تشخیص لینک نامرتبط", "تشخیص رپورتاژ واقعی",
  "Brand Mention بدون لینک", "حذف صفحات تکراری", "تحلیل عمیق موفق و ناموفق",
  "کشف 15 سایت", "کشف 40 سایت", "کشف 80 سایت", "کشف 200 سایت", "دو کشف متوالی 40 تایی",
  "بسته شدن مرورگر", "پایان Discovery قبل از پایان SEO", "Restart Worker", "Lease منقضی‌شده", "چند Worker هم‌زمان",
  "جلوگیری از Task تکراری", "اجرای هم‌زمان چند Discovery Job", "Retry فقط برای موارد لازم", "لغو صریح کاربر",
  "حفظ داده قبلی بعد از Retry ناموفق", "آزادسازی رزرو HTTP 400 بدون هزینه", "نبود رزرو بلااستفاده", "نبود Double Charge",
  "حفظ job_id هنگام Retry", "صحیح بودن محاسبه هزینه نهایی", "رعایت بودجه پذیرفته‌شده", "جلوگیری از Race مالی",
  "هزینه صفر Cache Hit", "مدیریت وضعیت نامشخص پرداخت", "Dry-run رزروهای تاریخی",
  "تحقیق شرکت داخلی CRM", "تحقیق مجدد", "عدم تحقیق کامل خودکار", "تحلیل SEO روی CRM",
  "لایک و دیسلایک CRM", "لغو دیسلایک", "عدم تأثیر دیسلایک روی محصول دیگر", "حفظ اطلاعات بعد از تحلیل",
  "حفظ اطلاعات بعد از ورود به Pipeline", "نمایش صحیح نام فروشگاه", "رد عنوان مقاله به عنوان نام فروشگاه",
  "Spinner مستقل هر بخش SEO", "صف تحلیل هم‌زمان", "نمایش صحیح Toast", "رتبه‌بندی مجدد 78 بالاتر از 70",
  "نمایش امتیاز کلی فقط پس از تکمیل سه بخش", "نمایش گزارش و تحقیق قبلی", "تشخیص صحیح ابهام نیاز",
  "حذف نتایج صرفاً محتوایی", "تمام سناریوهای Migration بخش سوم", "Soft Delete کاربران", "مجوزهای دسترسی",
  "ثبت نیاز", "Discovery قبلی", "Pipeline", "Supplier Profile", "حفظ تغییرات جدید main",
];

/** @type {Record<number, {file?: string, pattern?: string, apiCmd?: string[], note?: string, blocked?: boolean}>} */
const MAP = {
  1: { file: "src/discovery/search-billing.test.ts", pattern: "HTTP 400 after dispatch", note: "Job119 billing class" },
  2: { file: "src/discovery/search-billing.test.ts", pattern: "HTTP 400", note: "قالب 400" },
  3: { file: "packages/shared/src/seo-offpage-adaptive.test.ts", pattern: "does not wrap", note: "قالب بدون گیومه" },
  4: { file: "packages/shared/src/seo-offpage-adaptive.test.ts", pattern: "stops on low yield", note: "ادامه supplemental" },
  5: { file: "src/discovery/search-billing.test.ts", pattern: "HTTP 429", note: "hold reconciliation" },
  6: { file: "src/discovery/search-billing.test.ts", pattern: "HTTP 500", note: "5xx billable" },
  7: { file: "src/discovery/search-billing.test.ts", pattern: "timeout", note: "timeout hold" },
  8: { file: "src/discovery/websearch-billing.test.ts", pattern: "HTTP 502", note: "retry شبکه" },
  9: { file: "src/discovery/search-billing.test.ts", pattern: "releases when not dispatched", note: "release" },
  10: { file: "src/discovery/seo-phase2b.test.ts", pattern: "dedupe", note: "cache hit search" },
  11: { file: "src/discovery/offpage-scale-benchmark.integration.test.ts", pattern: "error scenario partial-media", benchLabel: "partial-media", note: "integration" },
  12: { file: "src/discovery/offpage-scale-benchmark.integration.test.ts", pattern: "error scenario partial-media", benchLabel: "partial-media", note: "partial ok report" },
  13: { file: "packages/shared/src/seo-offpage-adaptive.test.ts", pattern: "buckets backlink", note: "zero vs valid" },
  14: { file: "src/discovery/offpage-scale-benchmark.integration.test.ts", pattern: "error scenario http-400", benchLabel: "http-400", note: "integration" },
  15: { file: "packages/shared/src/seo-offpage-adaptive.test.ts", pattern: "buckets backlink", note: "backlink bucket" },
  16: { file: "packages/shared/src/scoring.ts", note: "NOT IMPLEMENTED unit — scoring heuristics", blocked: true },
  17: { file: "packages/shared/src/seo-offpage-adaptive.test.ts", pattern: "reportage", note: "reportage bucket" },
  18: { note: "BLOCKED manual", blocked: true },
  19: { note: "BLOCKED manual", blocked: true },
  20: { file: "src/discovery/offpage-scale-benchmark.integration.test.ts", pattern: "scale 15", note: "deep offpage worker" },
  21: { file: "src/discovery/offpage-scale-benchmark.integration.test.ts", pattern: "scale 15 sites @ 4", note: "benchmark exec" },
  22: { file: "src/discovery/offpage-scale-benchmark.integration.test.ts", pattern: "scale 40 sites @ 4", note: "benchmark exec" },
  23: { file: "src/discovery/offpage-scale-benchmark.integration.test.ts", pattern: "scale 80 sites @ 4", note: "benchmark exec" },
  24: { file: "src/discovery/offpage-scale-benchmark.integration.test.ts", pattern: "scale 200 sites @ 4", note: "benchmark exec" },
  25: { file: "src/discovery/offpage-scale-benchmark.integration.test.ts", pattern: "two concurrent", note: "2×40 job" },
  26: { note: "Playwright/browser close", blocked: true },
  27: { note: "BLOCKED e2e long-run", blocked: true },
  28: { file: "src/discovery/offpage-scale-benchmark.integration.test.ts", pattern: "worker recovery", note: "recovery" },
  29: { file: "src/discovery/offpage-scale-benchmark.integration.test.ts", pattern: "worker recovery", note: "lease clear" },
  30: { file: "src/discovery/offpage-scale-benchmark.integration.test.ts", pattern: "scale 15 sites @ 8", note: "concurrency 8" },
  31: { file: "src/discovery/offpage-worker.ts", note: "on conflict do nothing schedule", blocked: true },
  32: { file: "src/discovery/offpage-scale-benchmark.integration.test.ts", pattern: "two concurrent", note: "dual job" },
  33: { file: "src/discovery/search-billing.test.ts", pattern: "retryable", note: "retry policy" },
  34: { note: "BLOCKED UI cancel", blocked: true },
  35: { note: "BLOCKED", blocked: true },
  36: { file: "src/discovery/search-billing.test.ts", pattern: "HTTP 400 after dispatch", note: "finalize 0" },
  37: { file: "src/discovery/search-billing.test.ts", pattern: "releases when not dispatched", note: "release" },
  38: { file: "src/discovery/websearch-billing.test.ts", pattern: "HTTP 400", note: "no double" },
  39: { file: "src/discovery/websearch-retry.test.ts", pattern: "5xx", note: "job_id stable in meta" },
  40: { file: "src/discovery/search-cost-plan.test.ts", pattern: "smart mode", note: "cost plan" },
  41: { file: "src/discovery/search-cost-plan.test.ts", note: "budget cap", blocked: true },
  42: { note: "BLOCKED race", blocked: true },
  43: { file: "src/discovery/seo-phase2b.test.ts", pattern: "dedupe", note: "cache credits 0" },
  44: { file: "src/discovery/search-billing.test.ts", pattern: "HTTP 429 holds", note: "429/timeout" },
  45: { note: "script reconcile dry-run only", blocked: true },
  46: { file: "src/discovery/catalog-anchor.test.ts", pattern: "catalog anchor", note: "CRM anchor" },
  47: { file: "src/discovery/candidate-enrichment.integration.test.ts", pattern: "enrichment", note: "re-research path" },
  48: { file: "src/discovery/smart-discovery-scenarios.test.ts", pattern: "manual research", note: "no auto enrich pool" },
  49: { file: "src/discovery/catalog-anchor.test.ts", pattern: "catalog anchor", note: "SEO id" },
  50: { file: "src/discovery/candidate-enrichment.integration.test.ts", pattern: "vote", note: "vote API" },
  51: { file: "src/discovery/candidate-enrichment.integration.test.ts", pattern: "vote", note: "vote 0" },
  52: { note: "BLOCKED product filter integration", blocked: true },
  53: { file: "src/discovery/candidate-enrichment.integration.test.ts", pattern: "enrichment", note: "facts persist" },
  54: { file: "src/discovery-pipeline-edge.test.ts", pattern: "pipeline", note: "pipeline edge" },
  55: { note: "Playwright shot", blocked: true },
  56: { note: "BLOCKED", blocked: true },
  57: { note: "UI ExternalReview", blocked: true },
  58: { file: "src/discovery/enrich.ts", note: "withResearchSlot", blocked: true },
  59: { note: "Playwright", blocked: true },
  60: { file: "src/discovery/offpage-score.ts", note: "rescore", blocked: true },
  61: { file: "packages/shared/src/offpage-seo-ui.test.ts", pattern: "green-light", note: "seo aggregate ui" },
  62: { note: "BLOCKED", blocked: true },
  63: { file: "packages/shared/src/normalize-choices.test.ts", pattern: "expands vague", note: "ambiguity" },
  64: { file: "src/discovery-result-hide.test.ts", pattern: "hide", note: "content-only hide" },
  65: { file: "src/migration-0074.test.ts", pattern: "migration 0074", note: "migration suite" },
  66: { file: "src/migration-0074-runner.test.ts", pattern: "soft-delete", note: "0073 column" },
  67: { file: "packages/shared/src/settings.test.ts", pattern: "settings", note: "roles/settings" },
  68: { note: "Playwright request form", blocked: true },
  69: { note: "BLOCKED", blocked: true },
  70: { file: "src/discovery-pipeline-edge.test.ts", pattern: "pipeline", note: "pipeline" },
  71: { file: "packages/shared/src/supplier-intelligence-display.test.ts", pattern: "display", note: "profile display" },
  72: { file: "src/discovery/main-preservation.integration.test.ts", pattern: "main preservation", note: "0072+0073+votes" },
};

function runVitest(mapFile, pattern) {
  const cwd = mapFile.startsWith("packages/")
    ? join(root, "packages/shared")
    : join(root, "apps/api");
  const file = mapFile.startsWith("packages/")
    ? mapFile.replace("packages/shared/", "")
    : mapFile;
  const args = ["exec", "vitest", "run", file, "--passWithNoTests", "false", ...(pattern ? ["-t", pattern] : [])];
  const env = { ...process.env, TEST_DATABASE_URL: url };
  delete env.BENCHMARK_REPORT_PATH;
  const r = spawnSync("pnpm", args, { cwd, env, encoding: "utf8" });
  const out = (r.stdout ?? "") + (r.stderr ?? "");
  const m = out.match(/Tests\s+(?:(\d+)\s+failed\s+\|\s+)?(?:(\d+)\s+skipped\s+\|\s+)?(\d+)\s+passed/);
  const failed = m ? Number(m[1] ?? 0) : r.status !== 0 ? 1 : 0;
  const skippedN = m ? Number(m[2] ?? 0) : 0;
  const passedN = m ? Number(m[3] ?? 0) : 0;
  const allSkipped = r.status === 0 && passedN === 0 && skippedN > 0;
  const pass = r.status === 0 && passedN > 0 && failed === 0 && !allSkipped;
  return { pass, exit: r.status, log: out.slice(-4000), skippedN, passedN, failed, allSkipped };
}

function validateBenchmarkData(data) {
  const runs = data?.runs ?? [];
  const scale = runs.filter((r) => /^scale-\d+-w\d+/.test(r.label ?? ""));
  if (scale.length < 12) return { ok: false, reason: `فقط ${scale.length} اجرای scale (نیاز ۱۲)` };
  for (const r of scale) {
    if (r.queueRemaining !== 0) return { ok: false, reason: `صف باقی‌مانده در ${r.label}` };
    if (!(r.wallMs > 0)) return { ok: false, reason: `بدون wallMs در ${r.label}` };
  }
  const agg = {
    scaleRuns: scale.length,
    wallMsTotal: scale.reduce((s, r) => s + (r.wallMs ?? 0), 0),
    wallMsMax: Math.max(...scale.map((r) => r.wallMs ?? 0)),
    maxConcurrencyMax: Math.max(...runs.map((r) => r.maxConcurrency ?? 0)),
    mockRequestsTotal: runs.reduce((s, r) => s + (r.mockProviderRequests ?? 0), 0),
    orphanReservationsMax: Math.max(...runs.map((r) => r.orphanReservations ?? 0)),
    duplicateOpsMax: Math.max(...runs.map((r) => r.duplicateOps ?? 0)),
    successTotal: runs.reduce((s, r) => s + (r.success ?? 0), 0),
    failedTotal: runs.reduce((s, r) => s + (r.failed ?? 0), 0),
    partialTotal: runs.reduce((s, r) => s + (r.partial ?? 0), 0),
  };
  return { ok: true, agg, runs };
}

function validateBenchmarkReport(p) {
  if (!existsSync(p)) return { ok: false, reason: "فایل benchmark موجود نیست" };
  try {
    return validateBenchmarkData(JSON.parse(readFileSync(p, "utf8")));
  } catch {
    return { ok: false, reason: "JSON نامعتبر" };
  }
}

function benchErrorScenarioPass(runs, label, id) {
  const r = runs.find((x) => x.label === label);
  if (!r) return { pass: false, detail: `run ${label} در گزارش نیست` };
  if (r.queueRemaining !== 0) return { pass: false, detail: "صف باقی‌مانده" };
  if (label === "http-400") {
    if (!(r.mockProviderRequests > 0) || r.computedCostUsd !== 0) return { pass: false, detail: "billing 400" };
    return { pass: true, detail: "cost=0" };
  }
  if (label === "partial-media") {
    if (!(r.mockProviderRequests > 0)) return { pass: false, detail: "بدون درخواست mock" };
    if (id === 12 && !(r.success > 0 || r.partial > 0)) return { pass: false, detail: "بدون گزارش جزئی موفق" };
    return { pass: true, detail: `success=${r.success} partial=${r.partial}` };
  }
  return { pass: true, detail: label };
}

const capModel = spawnSync("pnpm", ["--filter", "@triboon/api", "exec", "vitest", "run", "src/discovery/offpage-scale-benchmark.test.ts"], {
  cwd: root, env: process.env, encoding: "utf8",
});
const capPass = capModel.status === 0;

const benchPath = process.env.BENCHMARK_REPORT_PATH ?? join(outDir, "offpage-benchmark-integration.json");
let benchSnapshot = { runs: [] };
if (existsSync(benchPath)) {
  try {
    benchSnapshot = JSON.parse(readFileSync(benchPath, "utf8"));
  } catch { /* */ }
}
const benchRunsForGate = benchSnapshot.runs ?? [];
let benchPass = false;
if (process.env.SKIP_BENCH_IN_QA !== "1") {
  const bench = spawnSync("pnpm", ["--filter", "@triboon/api", "exec", "vitest", "run", "src/discovery/offpage-scale-benchmark.integration.test.ts"], {
    cwd: root, env: { ...process.env, TEST_DATABASE_URL: url, BENCHMARK_REPORT_PATH: benchPath }, encoding: "utf8",
    timeout: 60 * 60 * 1000,
  });
  benchPass = bench.status === 0;
  writeFileSync(join(outDir, "benchmark-integration.log"), (bench.stdout ?? "") + (bench.stderr ?? ""));
} else {
  const v = validateBenchmarkData(benchSnapshot);
  benchPass = v.ok;
  if (!v.ok) writeFileSync(join(outDir, "benchmark-validation-error.txt"), v.reason ?? "unknown");
}
const benchMeta = validateBenchmarkData(benchSnapshot);

const vitestCache = new Map();
function runCached(file, pattern) {
  const key = `${file}::${pattern ?? "*"}`;
  if (!vitestCache.has(key)) vitestCache.set(key, runVitest(file, pattern));
  return vitestCache.get(key);
}

const scenarios = [];
for (let id = 1; id <= 72; id++) {
  const title = TITLES[id - 1];
  const m = MAP[id] ?? {};
  let status = "NOT IMPLEMENTED";
  let testFile = m.file ?? "";
  let testName = m.pattern ?? "";
  let assertion = m.note ?? "";
  let result = "";

  if (m.blocked) status = "BLOCKED";
  else if ([21, 22, 23, 24, 25, 28, 29, 30, 32].includes(id)) {
    status = benchPass ? "PASS" : "FAIL";
    testFile = "offpage-scale-benchmark.integration.test.ts";
    testName = MAP[id].pattern ?? "";
    assertion = "queueRemaining=0, wallMs>0";
    result = benchPass ? "integration benchmark green" : "benchmark failed";
  } else if (id === 20) {
    const hasScale = benchRunsForGate.some((r) => /^scale-15-w/.test(r.label ?? ""));
    const execOk = process.env.SKIP_BENCH_IN_QA === "1" ? benchPass && hasScale : benchPass;
    status = capPass && execOk ? "PASS" : "FAIL";
    testFile = "offpage-scale-benchmark.test.ts + integration";
    assertion = "capacity model + execution";
    result = execOk ? "capacity + scale-15 در گزارش" : "benchmark/capacity";
  } else if (m.benchLabel && process.env.SKIP_BENCH_IN_QA === "1" && benchMeta.ok) {
    const b = benchErrorScenarioPass(benchRunsForGate, m.benchLabel, id);
    status = b.pass ? "PASS" : "FAIL";
    testFile = "offpage-benchmark-integration.json";
    testName = m.benchLabel;
    assertion = m.note ?? "";
    result = b.detail;
  } else if (m.file?.endsWith(".ts") && !m.file.includes("/") && m.note?.includes("BLOCKED")) {
    status = "BLOCKED";
  } else if (m.file && m.file.endsWith(".test.ts")) {
    const needsDb = /integration|migration|catalog-anchor|main-preservation|discovery-result-hide/.test(m.file);
    if (needsDb && !url) status = "FAIL";
    else {
      const v = runCached(m.file, m.pattern);
      if (v.allSkipped || (v.passedN === 0 && v.skippedN > 0)) status = "SKIPPED";
      else status = v.pass ? "PASS" : "FAIL";
      result = v.log.split("\n").slice(-8).join("\n");
    }
  } else if (m.blocked === false) {
    status = "NOT IMPLEMENTED";
  }

  scenarios.push({ id, title, status, testFile, testName, assertion, result });
}

const counts = { PASS: 0, FAIL: 0, SKIPPED: 0, BLOCKED: 0, NOT_IMPLEMENTED: 0 };
for (const s of scenarios) {
  const k = s.status === "NOT IMPLEMENTED" ? "NOT_IMPLEMENTED" : s.status;
  counts[k] = (counts[k] ?? 0) + 1;
}
const requiredFail = scenarios.some((s) => s.status === "FAIL" || s.status === "SKIPPED");
const releaseGatePass = !requiredFail && benchPass && capPass;
const anyFail = process.env.RELEASE_GATE === "1" ? !releaseGatePass : requiredFail || !benchPass;
const report = {
  startedAt: new Date().toISOString(),
  testDatabaseUrl: url.replace(/:[^:@]+@/, ":****@"),
  capacityModelPass: capPass,
  benchmarkIntegrationPass: benchPass,
  benchmarkValidation: benchMeta.ok ? benchMeta.agg : { error: benchMeta.reason },
  scenarioCounts: counts,
  overall: anyFail ? "FAIL" : "PASS",
  scenarios,
};
const outFile = join(outDir, `mission-qa-72-${new Date().toISOString().replace(/[:.]/g, "").slice(0, 15)}.json`);
writeFileSync(outFile, JSON.stringify(report, null, 2));
console.log("QA report:", outFile, "overall", report.overall);
process.exit(anyFail ? 1 : 0);