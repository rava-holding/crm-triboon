#!/usr/bin/env bash
# E2E فاز۲ — اسکرین‌شات مودال‌های خروج از پایپ‌لاین
set -euo pipefail
cd "$(dirname "$0")/.."
PRE_TEST_URL="${TEST_DATABASE_URL:-}"
set -a; . ./.env; set +a
[[ -n "$PRE_TEST_URL" ]] && export TEST_DATABASE_URL="$PRE_TEST_URL"
export DATABASE_URL="${TEST_DATABASE_URL:?TEST_DATABASE_URL}"
export AUTO_MIGRATE=1
export WEB_DIST="$PWD/apps/web/dist"
export API_PORT="${E2E_API_PORT:-8797}"
export E2E_BASE="http://127.0.0.1:${API_PORT}"
export E2E_PASS="${ADMIN_PASSWORD}"

DB_CONTAINER="${E2E_DB_CONTAINER:-}"
if docker ps --format '{{.Names}}' | grep -q '^triboon-vitest-pg$'; then DB_CONTAINER=triboon-vitest-pg; fi
if [[ -n "$DB_CONTAINER" ]]; then
  docker exec "$DB_CONTAINER" psql -U triboon -d triboon_test -qc 'drop schema public cascade; create schema public; drop schema if exists drizzle cascade' >/dev/null
fi

if [[ "${SKIP_VITEST:-}" != 1 ]]; then
  pnpm --filter @triboon/api exec vitest run src/unpipeline-phase2.test.ts
fi

if [[ -n "$DB_CONTAINER" ]]; then
  docker exec "$DB_CONTAINER" psql -U triboon -d triboon_test -qc 'drop schema public cascade; create schema public; drop schema if exists drizzle cascade' >/dev/null
fi

lsof -ti ":${API_PORT}" | xargs kill 2>/dev/null || true
pnpm --filter @triboon/web build
(cd apps/api && npx tsx src/index.ts > /tmp/triboon-e2e-unpipeline.log 2>&1) &
SERVER=$!
stop() { kill $SERVER 2>/dev/null || true; lsof -ti ":${API_PORT}" | xargs kill 2>/dev/null || true; }
trap stop EXIT
for i in $(seq 1 60); do curl -sf "http://127.0.0.1:${API_PORT}/api/health" >/dev/null && break; sleep 0.5; done
sleep 1
export E2E_BASE="http://127.0.0.1:${API_PORT}"
node e2e/unpipeline-modal.mjs
node e2e/discovery-pipeline-cycle.mjs
echo "E2E unpipeline phase2 تمام شد."