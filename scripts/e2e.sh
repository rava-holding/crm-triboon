#!/usr/bin/env bash
# اجرای مسیر کامل در مرورگر روی سرور تازه و دیتابیس تست (محتوای triboon_test پاک می‌شود).
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
export DATABASE_URL="$TEST_DATABASE_URL" AUTO_MIGRATE=1 WEB_DIST="$PWD/apps/web/dist" API_PORT=8799 NODE_ENV=development
lsof -ti :8799 | xargs kill 2>/dev/null || true
docker exec "${E2E_DB_CONTAINER:-triboon-barter-db-1}" psql -U triboon -d triboon_test -qc 'drop schema public cascade; create schema public; drop schema if exists drizzle cascade' >/dev/null
pnpm --filter web build >/dev/null
(cd apps/api && npx tsx src/index.ts > /tmp/triboon-e2e-server.log 2>&1) &
SERVER=$!
stop() { kill $SERVER 2>/dev/null || true; lsof -ti :8799 | xargs kill 2>/dev/null || true; }
trap stop EXIT
for i in $(seq 1 40); do curl -sf http://127.0.0.1:8799/api/health >/dev/null && break; sleep 0.5; done
node e2e/golden-path.mjs
