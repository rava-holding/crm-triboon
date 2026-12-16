#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
PRE_TEST_URL="${TEST_DATABASE_URL:-}"
set -a
[[ -f .env ]] && . ./.env
[[ -f "../تریبون/.env" ]] && . "../تریبون/.env"
[[ -f "/Users/mohammad/Downloads/mohammad/تریبون/.env" ]] && . "/Users/mohammad/Downloads/mohammad/تریبون/.env"
set +a
[[ -n "$PRE_TEST_URL" ]] && export TEST_DATABASE_URL="$PRE_TEST_URL"
# روی DB تست ایزوله رمز کوتاه .env محلی را override نمی‌کنیم
export ADMIN_PASSWORD="${E2E_ADMIN_PASSWORD:-admin-pass-12345}"
export E2E_PASS="$ADMIN_PASSWORD"
export DATABASE_URL="${TEST_DATABASE_URL:?TEST_DATABASE_URL}"
python3 - <<'PY' || { echo "TEST_DATABASE_URL باید triboon_test محلی باشد"; exit 1; }
import os, re
u=os.environ.get("TEST_DATABASE_URL","")
if "127.0.0.1" not in u and "localhost" not in u: raise SystemExit(1)
if not re.search(r"test", u, re.I): raise SystemExit(1)
PY

export AUTO_MIGRATE=1 WEB_DIST="$PWD/apps/web/dist" API_PORT="${E2E_API_PORT:-8797}" NODE_ENV=development
export E2E_BASE="http://127.0.0.1:${API_PORT}"
export PW_OUT_DIR="${PW_OUT_DIR:-$PWD/qa-artifacts/playwright}"

DB_CONTAINER="${E2E_DB_CONTAINER:-triboon-test-db}"
docker exec "$DB_CONTAINER" psql -U triboon -d triboon_test -qc 'drop schema public cascade; create schema public; drop schema if exists drizzle cascade' >/dev/null

lsof -ti ":${API_PORT}" | xargs kill 2>/dev/null || true
pnpm --filter @triboon/web build
( cd apps/api && npx tsx src/index.ts ) > /tmp/triboon-pw-api.log 2>&1 &
srv=$!
trap 'kill $srv 2>/dev/null; lsof -ti ":'"${API_PORT}"'" | xargs kill 2>/dev/null || true' EXIT
for i in $(seq 1 60); do curl -sf "${E2E_BASE}/api/health" >/dev/null && break; sleep 0.5; done
curl -sf "${E2E_BASE}/api/health" >/dev/null
sleep 1
node e2e/discovery-recovery-playwright.mjs