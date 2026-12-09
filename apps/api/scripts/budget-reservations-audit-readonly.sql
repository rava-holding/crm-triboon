-- Discovery Engine v3.2 — موج ۰: ممیزی read-only روی budget_reservations
-- فقط SELECT؛ هیچ UPDATE/DELETE/INSERT. برای اجرا: psql "$DATABASE_URL" -f apps/api/scripts/budget-reservations-audit-readonly.sql

\echo '=== ساختار جدول (information_schema) ==='
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'budget_reservations'
ORDER BY ordinal_position;

\echo ''
\echo '=== خلاصه وضعیت‌ها ==='
SELECT status, count(*)::int AS cnt,
       coalesce(sum(reserved_usd::numeric), 0) AS sum_reserved_usd,
       coalesce(sum(spent_usd::numeric), 0) AS sum_spent_usd
FROM budget_reservations
GROUP BY status
ORDER BY status;

\echo ''
\echo '=== رزروهای in_progress (همه) ==='
SELECT idempotency_key, scope, job_id, candidate_id,
       reserved_usd, spent_usd, credits,
       provider_dispatched_at IS NOT NULL AS dispatched,
       provider_dispatched_at,
       lease_expires_at,
       result_json IS NOT NULL AS has_result,
       created_at
FROM budget_reservations
WHERE status = 'in_progress'
ORDER BY created_at DESC;

\echo ''
\echo '=== in_progress — دسته‌بندی ممیزی ==='
SELECT
  CASE
    WHEN provider_dispatched_at IS NULL THEN 'undispatched'
    WHEN result_json IS NULL AND finalized_at IS NULL THEN 'dispatched_uncertain'
    ELSE 'dispatched_other'
  END AS bucket,
  count(*)::int AS cnt,
  coalesce(sum(reserved_usd::numeric), 0) AS sum_reserved_usd
FROM budget_reservations
WHERE status = 'in_progress'
GROUP BY 1
ORDER BY 1;

\echo ''
\echo '=== in_progress undispatched (آزادسازی مجاز در موج ۳ فقط اگر کد تأیید کند) ==='
SELECT idempotency_key, scope, job_id, reserved_usd, created_at
FROM budget_reservations
WHERE status = 'in_progress' AND provider_dispatched_at IS NULL
ORDER BY created_at DESC
LIMIT 200;

\echo ''
\echo '=== in_progress dispatched بدون نتیجه (uncertain) ==='
SELECT idempotency_key, scope, job_id, reserved_usd, provider_dispatched_at, created_at
FROM budget_reservations
WHERE status = 'in_progress'
  AND provider_dispatched_at IS NOT NULL
  AND (result_json IS NULL OR finalized_at IS NULL)
ORDER BY provider_dispatched_at DESC
LIMIT 200;

\echo ''
\echo '=== job_id = 74 (در صورت وجود) ==='
SELECT idempotency_key, status, scope, reserved_usd, spent_usd,
       provider_dispatched_at IS NOT NULL AS dispatched,
       result_json IS NOT NULL AS has_result,
       created_at, finalized_at
FROM budget_reservations
WHERE job_id = 74
ORDER BY created_at;