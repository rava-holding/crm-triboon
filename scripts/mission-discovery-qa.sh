#!/usr/bin/env bash
# اجرای ۷۲ سناریوی مأموریت — نیازمند TEST_DATABASE_URL برای تست‌های PG
set -euo pipefail
cd "$(dirname "$0")/.."
OUT_DIR="${QA_REPORT_DIR:-$(pwd)/qa-artifacts}"
mkdir -p "$OUT_DIR"
REPORT="$OUT_DIR/mission-qa-$(date +%Y%m%d-%H%M%S).json"
: >"$REPORT.tmp"

if [[ -z "${TEST_DATABASE_URL:-}" ]]; then
  echo '{"error":"TEST_DATABASE_URL unset — سناریوهای migration/catalog = Fail"}' | tee "$REPORT"
  exit 1
fi
export TEST_DATABASE_URL
set -a; [[ -f .env ]] && . ./.env; set +a

echo "{" >"$REPORT"
echo '"startedAt":"'$(date -u +%Y-%m-%dT%H:%M:%SZ)'",' >>"$REPORT"
echo '"suites":[' >>"$REPORT"
first=1
while read -r line; do
  ids=$(echo "$line" | jq -r '.ids | join(",")')
  ev=$(echo "$line" | jq -r '.evidence')
  cmd=$(echo "$line" | jq -r '.cmd')
  status="pass"
  log="$OUT_DIR/suite-${ids//,/-}.log"
  if [[ "$cmd" == test\ * ]]; then
    eval "$cmd" >"$log" 2>&1 || status="fail"
  else
    bash -lc "$cmd" >"$log" 2>&1 || status="fail"
  fi
  if grep -qE 'Tests\s+.*skipped' "$log" 2>/dev/null && ! grep -qE 'Tests\s+.*passed' "$log" 2>/dev/null; then
    status="fail"
  fi
  [[ $first -eq 1 ]] || echo "," >>"$REPORT"
  first=0
  printf '{"ids":"%s","evidence":"%s","status":"%s","log":"%s"}' "$ids" "$ev" "$status" "$log" >>"$REPORT"
done < <(jq -c '.suites[]' scripts/mission-discovery-qa.manifest.json)

echo "]," >>"$REPORT"
echo '"benchmark":' >>"$REPORT"
if pnpm --filter @triboon/api exec vitest run src/discovery/offpage-scale-benchmark.test.ts >"$OUT_DIR/benchmark.log" 2>&1; then
  echo '"pass"' >>"$REPORT"
else
  echo '"fail"' >>"$REPORT"
fi
echo "}" >>"$REPORT"
mv "$REPORT" "${REPORT%.json}-final.json"
echo "QA report: ${REPORT%.json}-final.json"
if grep -q '"status":"fail"' "${REPORT%.json}-final.json"; then
  echo "حداقل یک suite شکست خورد."
  exit 1
fi