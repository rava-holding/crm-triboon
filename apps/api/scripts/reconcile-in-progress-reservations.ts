/**
 * تعیین تکلیف دستی رزروهای in_progress فقط با شواهد قطعی HTTP 400 غیرقابل‌صورتحساب.
 * پیش‌فرض: dry-run. اجرای واقعی: DRY_RUN=0
 *
 * الزامی برای apply:
 *   DATABASE_URL
 *   JOB_ID (عدد صحیح > 0)
 *   SINCE و UNTIL (ISO) — محدوده created_at رزرو
 * یا: APPROVED_KEYS=key1,key2 (بدون JOB_ID در این حالت هر کلید جداگانه اعتبارسنجی می‌شود)
 */
import { sql } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { reservationQueryFromIdempotencyKey } from "../src/discovery/search-billing";

const dryRun = process.env.DRY_RUN !== "0";
const jobIdRaw = process.env.JOB_ID?.trim();
const since = process.env.SINCE?.trim() ?? null;
const until = process.env.UNTIL?.trim() ?? null;
const approvedKeys = (process.env.APPROVED_KEYS ?? "")
  .split(",").map((s) => s.trim()).filter(Boolean);

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL required");
  process.exit(1);
}

function parseJobId(): number | null {
  if (!jobIdRaw) return null;
  const n = Number(jobIdRaw);
  if (!Number.isInteger(n) || n <= 0) return NaN as unknown as number;
  return n;
}

const jobId = parseJobId();
if (jobIdRaw != null && jobId != null && Number.isNaN(jobId)) {
  console.error("JOB_ID نامعتبر است؛ باید عدد صحیح مثبت باشد.");
  process.exit(1);
}

if (!dryRun) {
  const hasKeys = approvedKeys.length > 0;
  const hasScope = jobId != null && since && until;
  if (!hasKeys && !hasScope) {
    console.error("برای اجرای واقعی: JOB_ID + SINCE + UNTIL یا APPROVED_KEYS لازم است.");
    process.exit(1);
  }
}

const { db, close } = createDb(url);

type Row = {
  idempotency_key: string;
  job_id: number | null;
  scope: string;
  reserved_usd: string;
  spent_usd: string;
  lease_token: string;
  lease_expires_at: string | null;
  provider_dispatched_at: string | null;
  created_at: string;
  result_json: unknown;
  su_id: number | null;
  su_http: number | null;
  su_ok: boolean | null;
  su_credits: number | null;
  su_query: string | null;
};

const scopeFilter = approvedKeys.length
  ? sql`br.idempotency_key = any(${approvedKeys}::text[])`
  : sql`br.job_id = ${jobId!} and br.created_at >= ${since!}::timestamptz and br.created_at <= ${until!}::timestamptz`;

const rows = await db.execute<Row>(sql`
  select br.idempotency_key, br.job_id, br.scope, br.reserved_usd::text, br.spent_usd::text,
    br.lease_token::text, br.lease_expires_at::text, br.provider_dispatched_at::text,
    br.created_at::text, br.result_json,
    su.id as su_id, su.http_status as su_http, su.ok as su_ok, su.credits as su_credits, su.query as su_query
  from budget_reservations br
  left join lateral (
    select s.id, s.http_status, s.ok, s.credits, s.query
    from search_usage s
    where s.job_id is not distinct from br.job_id
      and s.ok = false
      and s.http_status = 400
      and s.credits = 0
      and s.at between br.created_at - interval '2 minutes' and br.created_at + interval '15 minutes'
      and s.query = (
        case when strpos(br.idempotency_key, '|p') > 0
          then substring(br.idempotency_key from '.*\\|p[0-9]+\\|(.*)$')
          else null end
      )
    order by abs(extract(epoch from (s.at - br.provider_dispatched_at))) nulls last, s.id desc
    limit 1
  ) su on true
  where br.status = 'in_progress'
    and br.provider_dispatched_at is not null
    and coalesce(br.spent_usd::numeric, 0) = 0
    and ${scopeFilter}
  order by br.created_at`);

type Bucket = "eligible" | "uncertain" | "active_lease" | "no_proof";
const buckets: Record<Bucket, Row[]> = { eligible: [], uncertain: [], active_lease: [], no_proof: [] };

for (const r of rows) {
  const leaseActive = r.lease_expires_at && new Date(r.lease_expires_at).getTime() > Date.now();
  if (leaseActive) {
    buckets.active_lease.push(r);
    continue;
  }
  const qKey = reservationQueryFromIdempotencyKey(r.idempotency_key);
  const linked = r.su_id != null && r.su_query != null && qKey != null && r.su_query === qKey
    && r.su_http === 400 && r.su_ok === false && r.su_credits === 0;
  if (!linked) {
    buckets.no_proof.push(r);
    continue;
  }
  if (r.result_json && typeof r.result_json === "object" && (r.result_json as { reconciliation?: boolean }).reconciliation) {
    buckets.uncertain.push(r);
    continue;
  }
  buckets.eligible.push(r);
}

const report = {
  dryRun,
  jobId: jobId ?? undefined,
  since,
  until,
  approvedKeys: approvedKeys.length ? approvedKeys.length : undefined,
  scanned: rows.length,
  eligible: buckets.eligible.length,
  uncertain: buckets.uncertain.length,
  activeLease: buckets.active_lease.length,
  noProof: buckets.no_proof.length,
};
console.log(JSON.stringify(report, null, 2));

for (const label of [["eligible", "قابل آزادسازی قطعی"], ["uncertain", "نامشخص — فقط گزارش"], ["active_lease", "lease فعال — رد"], ["no_proof", "بدون اتصال HTTP 400 — رد"]] as const) {
  const list = buckets[label[0]];
  if (!list.length) continue;
  console.log(`\n## ${label[1]} (${list.length})`);
  for (const r of list.slice(0, 30)) {
    console.log(`- ${r.idempotency_key} job=${r.job_id ?? "—"} su=${r.su_id ?? "—"}`);
  }
  if (list.length > 30) console.log(`… ${list.length - 30} مورد دیگر`);
}

let updated = 0;
if (!dryRun && buckets.eligible.length) {
  updated = await db.transaction(async (tx) => {
    let n = 0;
    for (const r of buckets.eligible) {
      const res = await tx.execute(sql`
        update budget_reservations
        set status = 'completed',
            spent_usd = 0,
            finalized_at = now(),
            result_json = coalesce(result_json, '{}'::jsonb) || jsonb_build_object(
              'reconciled', true,
              'billable', false,
              'billingReason', 'http_400_search_usage_proof',
              'searchUsageId', ${r.su_id}
            )
        where idempotency_key = ${r.idempotency_key}
          and status = 'in_progress'
          and provider_dispatched_at is not null
          and coalesce(spent_usd::numeric, 0) = 0
          and coalesce(lease_expires_at, created_at) < now()
          and job_id is not distinct from ${r.job_id}
        returning idempotency_key`);
      n += res.length;
    }
    return n;
  });
  console.log("\napplied rows:", updated);
}

await close();
if (!dryRun && updated !== buckets.eligible.length) {
  console.warn("هشدار: تعداد به‌روزرسانی با eligible برابر نیست؛ احتمال race یا تغییر هم‌زمان.");
  process.exit(2);
}