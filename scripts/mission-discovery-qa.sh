#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
PRE_TEST_URL="${TEST_DATABASE_URL:-}"
set -a
[[ -f .env ]] && . ./.env
[[ -f "/Users/mohammad/Downloads/mohammad/تریبون/.env" ]] && . "/Users/mohammad/Downloads/mohammad/تریبون/.env"
set +a
[[ -n "$PRE_TEST_URL" ]] && export TEST_DATABASE_URL="$PRE_TEST_URL"
export QA_REPORT_DIR="${QA_REPORT_DIR:-$(pwd)/qa-artifacts}"
export BENCHMARK_REPORT_PATH="${BENCHMARK_REPORT_PATH:-$QA_REPORT_DIR/offpage-benchmark-integration.json}"
# پس از load env فقط triboon_test مجاز
python3 - <<'PY'
import os, re, sys
u=os.environ.get("TEST_DATABASE_URL","")
if not u: sys.exit("TEST_DATABASE_URL unset")
if "127.0.0.1" not in u and "localhost" not in u: sys.exit("non-local db refused")
if not re.search(r"test", u, re.I): sys.exit("db name must contain test")
os.environ["DATABASE_URL"]=u
PY
exec node scripts/run-mission-qa.mjs