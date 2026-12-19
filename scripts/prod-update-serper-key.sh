#!/usr/bin/env bash
# On prod host: bash scripts/prod-update-serper-key.sh 'NEW_SERPER_API_KEY'
set -euo pipefail
if [[ $# -ne 1 ]] || [[ -z "${1// }" ]]; then
  echo "Usage: $0 <serper-api-key>" >&2
  exit 1
fi
KEY="$1"
cd ~/triboon-crm
COMPOSE=(docker compose -f docker-compose.prod.yml --env-file .env.production)
SK="$(grep -E '^APP_SECRET_KEY=' .env.production | cut -d= -f2-)"
export KEY SK
CT="$("${COMPOSE[@]}" exec -T -e KEY -e SK app node <<'NODE'
const crypto = require("crypto");
const plain = process.env.KEY;
const sk = Buffer.from(process.env.SK, "base64");
const iv = crypto.randomBytes(12);
const cipher = crypto.createCipheriv("aes-256-gcm", sk, iv);
const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
process.stdout.write(["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), ct.toString("base64")].join(":"));
NODE
)"
ESCAPED="$(printf '%s' "$CT" | sed "s/'/''/g")"
"${COMPOSE[@]}" exec -T db psql -U triboon -d triboon -c "UPDATE settings SET secret_ciphertext = '${ESCAPED}', updated_at = now() WHERE key = 'discovery.webSearchKey';"
echo "Updated discovery.webSearchKey."
bash "$(dirname "$0")/prod-serper-diagnose.sh"