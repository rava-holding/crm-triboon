#!/usr/bin/env node
/**
 * یک نیاز + کشف(ها) را از DB پروداکشن (SSH + docker compose) به دیتابیس لوکال می‌کشد.
 * فقط DATABASE_URL لوکال (۱۲۷.۰.۰.۱ / localhost).
 *
 *   node scripts/pull-prod-discovery-request.mjs 273
 *   REQUEST_ID=273 node scripts/pull-prod-discovery-request.mjs
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const require = createRequire(join(process.cwd(), "apps/api/package.json"));
const postgres = require("postgres");

const requestId = Number(process.argv[2] ?? process.env.REQUEST_ID);
if (!requestId || Number.isNaN(requestId)) {
  console.error("شناسهٔ نیاز لازم است: node scripts/pull-prod-discovery-request.mjs <requestId>");
  process.exit(1);
}

const dbUrl =
  process.env.DATABASE_URL ??
  (() => {
    try {
      for (const line of readFileSync(join(process.cwd(), ".env"), "utf8").split("\n")) {
        const m = line.match(/^DATABASE_URL=(.*)$/);
        if (m) return m[1].trim().replace(/^["']|["']$/g, "");
      }
    } catch {
      /* */
    }
    return "postgres://triboon:triboon@127.0.0.1:5436/triboon";
  })();

if (!/@(127\.0\.0\.1|localhost)[:\/]/.test(dbUrl)) {
  console.error("DATABASE_URL باید لوکال باشد.");
  process.exit(1);
}

const SSH_HOST = process.env.PROD_SSH_HOST ?? "ubuntu@78.157.51.142";
const REMOTE_DIR = process.env.PROD_COMPOSE_DIR ?? "/home/ubuntu/triboon-crm";
const remoteSql = (query) => {
  const inner = `cd ${REMOTE_DIR} && docker compose -f docker-compose.prod.yml --env-file .env.production exec -T db psql -U triboon -d triboon -v ON_ERROR_STOP=1 -t -A -c ${JSON.stringify(query)}`;
  const cmd = `ssh -o BatchMode=yes -o ConnectTimeout=15 ${SSH_HOST} ${JSON.stringify(inner)}`;
  const r = spawnSync(cmd, { encoding: "utf8", shell: true });
  if (r.status !== 0) {
    console.error(r.stderr || r.stdout);
    process.exit(1);
  }
  return (r.stdout ?? "").trim();
};

const fetchJson = (sqlBody) => {
  const out = remoteSql(`SELECT coalesce(json_agg(row_to_json(t)), '[]'::json) FROM (${sqlBody}) t`);
  if (!out) return [];
  return JSON.parse(out);
};

async function main() {
  const sql = postgres(dbUrl, { max: 1 });
  const [admin] = await sql`SELECT id FROM users WHERE username = 'admin' LIMIT 1`;
  if (!admin?.id) {
    console.error("کاربر admin در DB لوکال نیست — pnpm db:seed");
    process.exit(1);
  }
  const adminId = admin.id;

  const reqRows = fetchJson(`SELECT * FROM barter_requests WHERE id = ${requestId}`);
  if (!reqRows.length) {
    console.error(`نیاز ${requestId} روی پروداکشن نیست.`);
    process.exit(1);
  }
  const req = reqRows[0];
  console.log(`پروداکشن: ${req.code} — ${req.title}`);

  const productIds = fetchJson(
    `SELECT product_id AS id FROM request_products WHERE request_id = ${requestId} UNION SELECT product_id AS id FROM barter_requests WHERE id = ${requestId} AND product_id IS NOT NULL`,
  ).map((r) => r.id);
  const prodArr = productIds.length ? `ARRAY[${productIds.join(",")}]::int[]` : "ARRAY[]::int[]";
  const catIds = fetchJson(
    `WITH RECURSIVE chain AS ( SELECT c.* FROM categories c WHERE c.id IN ( SELECT category_id AS id FROM barter_requests WHERE id = ${requestId} AND category_id IS NOT NULL UNION SELECT category_id AS id FROM products WHERE id = ANY(${prodArr}) ) UNION ALL SELECT p.* FROM categories p JOIN chain ch ON p.id = ch.parent_id ) SELECT DISTINCT id FROM chain WHERE id IS NOT NULL ORDER BY id`,
  ).map((r) => r.id);

  const categories = catIds.length
    ? fetchJson(`SELECT * FROM categories WHERE id = ANY(ARRAY[${catIds.join(",")}]::int[])`)
    : [];
  const products = productIds.length
    ? fetchJson(`SELECT * FROM products WHERE id = ANY(ARRAY[${productIds.join(",")}]::int[])`)
    : [];

  const jobs = fetchJson(`SELECT * FROM discovery_jobs WHERE request_id = ${requestId} ORDER BY id`);
  const jobIds = jobs.map((j) => j.id);
  const candidates = fetchJson(`SELECT * FROM discovery_candidates WHERE request_id = ${requestId} ORDER BY id`);
  const domains = [...new Set(candidates.map((c) => c.domain).filter(Boolean))];
  const profiles = domains.length
    ? fetchJson(`SELECT * FROM company_profiles WHERE domain = ANY(ARRAY[${domains.map((d) => `'${d.replace(/'/g, "''")}'`).join(",")}]::text[])`)
    : [];
  const requestProducts = fetchJson(`SELECT * FROM request_products WHERE request_id = ${requestId}`);
  const phrasePools = fetchJson(`SELECT * FROM discovery_phrase_pools WHERE request_id = ${requestId}`);
  const sourceRuns =
    jobIds.length > 0
      ? fetchJson(`SELECT * FROM discovery_source_runs WHERE job_id = ANY(ARRAY[${jobIds.join(",")}]::int[])`)
      : [];
  const hides = fetchJson(`SELECT * FROM discovery_result_hides WHERE request_id = ${requestId}`);

  const remapUser = (v) => (v ? adminId : null);
  const scrubReq = {
    ...req,
    created_by: remapUser(req.created_by),
    assignee_id: remapUser(req.assignee_id),
    assigned_by: remapUser(req.assigned_by),
    archived_by: remapUser(req.archived_by),
    organization_id: req.organization_id === 1 ? req.organization_id : null,
  };
  const scrubJobs = jobs.map((j) => ({
    ...j,
    started_by: remapUser(j.started_by),
    profile_id: j.profile_id != null ? 1 : null,
    active: false,
  }));
  const scrubCandidates = candidates.map((c) => ({
    ...c,
    decided_by: remapUser(c.decided_by),
    existing_supplier_id: null,
  }));

  await sql.begin(async (tx) => {
    await tx`DELETE FROM barter_requests WHERE id = ${requestId} OR code = ${req.code}`;
    await tx`DELETE FROM discovery_jobs WHERE request_id = ${requestId}`;
    for (const c of categories.sort((a, b) => a.id - b.id)) {
      await tx`
        INSERT INTO categories ${tx(c)}
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          parent_id = EXCLUDED.parent_id,
          keywords = EXCLUDED.keywords,
          sort_order = EXCLUDED.sort_order,
          torob_ref = EXCLUDED.torob_ref,
          emalls_ref = EXCLUDED.emalls_ref
      `;
    }
    for (const p of products) {
      await tx`
        INSERT INTO products ${tx(p)}
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          category_id = EXCLUDED.category_id,
          keywords = EXCLUDED.keywords
      `;
    }
    for (const p of profiles) {
      await tx`
        INSERT INTO company_profiles ${tx(p)}
        ON CONFLICT (domain) DO UPDATE SET
          status = EXCLUDED.status,
          name = EXCLUDED.name,
          summary = EXCLUDED.summary,
          activity = EXCLUDED.activity,
          founded_year = EXCLUDED.founded_year,
          phone_sources = EXCLUDED.phone_sources,
          phones = EXCLUDED.phones,
          emails = EXCLUDED.emails,
          socials = EXCLUDED.socials,
          addresses = EXCLUDED.addresses,
          sources = EXCLUDED.sources,
          error = EXCLUDED.error,
          updated_at = EXCLUDED.updated_at
      `;
    }
    await tx`INSERT INTO barter_requests ${tx(scrubReq)}`;
    for (const rp of requestProducts) {
      await tx`INSERT INTO request_products ${tx(rp)} ON CONFLICT DO NOTHING`;
    }
    for (const j of scrubJobs) {
      await tx`INSERT INTO discovery_jobs ${tx(j)}`;
    }
    for (const sr of sourceRuns) {
      await tx`INSERT INTO discovery_source_runs ${tx(sr)}`;
    }
    for (const pp of phrasePools) {
      await tx`INSERT INTO discovery_phrase_pools ${tx(pp)} ON CONFLICT DO NOTHING`;
    }
    for (const cand of scrubCandidates) {
      await tx`INSERT INTO discovery_candidates ${tx(cand)}`;
    }
    for (const h of hides) {
      await tx`INSERT INTO discovery_result_hides ${tx({ ...h, hidden_by: remapUser(h.hidden_by) })} ON CONFLICT DO NOTHING`;
    }
    const seq = [
      ["barter_requests_id_seq", "barter_requests"],
      ["discovery_jobs_id_seq", "discovery_jobs"],
      ["discovery_candidates_id_seq", "discovery_candidates"],
      ["discovery_source_runs_id_seq", "discovery_source_runs"],
      ["discovery_result_hides_id_seq", "discovery_result_hides"],
      ["products_id_seq", "products"],
      ["categories_id_seq", "categories"],
    ];
    for (const [seqName, table] of seq) {
      await tx.unsafe(
        `SELECT setval('${seqName}', GREATEST((SELECT COALESCE(max(id), 1) FROM ${table}), 1))`,
      );
    }
  });

  const lastJob = jobs[jobs.length - 1];
  console.log(
    JSON.stringify(
      {
        requestId,
        code: req.code,
        title: req.title,
        jobs: jobs.length,
        candidates: candidates.length,
        lastJobId: lastJob?.id ?? null,
        localDiscoveryUrl: `http://127.0.0.1:5173/discovery?request=${requestId}`,
      },
      null,
      2,
    ),
  );

  const metaPath = join(process.cwd(), "e2e/release-gate/seed-meta.json");
  try {
    const { writeFileSync, mkdirSync } = await import("node:fs");
    mkdirSync(join(process.cwd(), "e2e/release-gate"), { recursive: true });
    writeFileSync(metaPath, `${JSON.stringify({ requestId }, null, 2)}\n`);
  } catch {
    /* */
  }

  await sql.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});