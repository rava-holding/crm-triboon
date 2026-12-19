#!/usr/bin/env bash
set -euo pipefail
cd ~/triboon-crm
COMPOSE=(docker compose -f docker-compose.prod.yml --env-file .env.production)

CT="$("${COMPOSE[@]}" exec -T db psql -U triboon -d triboon -tAc "SELECT secret_ciphertext FROM settings WHERE key='discovery.webSearchKey';")"
CT="$(echo "$CT" | tr -d '[:space:]')"
RELAY="$("${COMPOSE[@]}" exec -T db psql -U triboon -d triboon -tAc "SELECT value#>>'{}' FROM settings WHERE key='discovery.searchRelayUrl';")"
RELAY="$(echo "$RELAY" | tr -d '[:space:]')"
SK="$(grep -E '^APP_SECRET_KEY=' .env.production | cut -d= -f2-)"

export CT SK RELAY
"${COMPOSE[@]}" exec -T -e CT -e SK -e RELAY app node <<'NODE'
const crypto = require("crypto");
const ct = process.env.CT;
const sk = Buffer.from(process.env.SK, "base64");
const relay = (process.env.RELAY || "").trim().replace(/\/+$/, "");

function decrypt(payload) {
  const [v, ivB64, tagB64, ctB64] = payload.split(":");
  if (v !== "v1") throw new Error("bad format");
  const d = crypto.createDecipheriv("aes-256-gcm", sk, Buffer.from(ivB64, "base64"));
  d.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([d.update(Buffer.from(ctB64, "base64")), d.final()]).toString("utf8");
}

const key = decrypt(ct);
const prefix = key.slice(0, 6);

(async () => {
  const accountUrl = relay ? `${relay}/serper/account` : "https://google.serper.dev/account";
  const searchUrl = relay ? `${relay}/serper/search` : "https://google.serper.dev/search";
  const r1 = await fetch(accountUrl, { headers: { "X-API-KEY": key } });
  const t1 = await r1.text();
  console.log(JSON.stringify({ keyPrefix: prefix, relay: relay || null, account: { status: r1.status, body: t1.slice(0, 500) } }));
  const r2 = await fetch(searchUrl, {
    method: "POST",
    headers: { "X-API-KEY": key, "content-type": "application/json" },
    body: JSON.stringify({ q: "فروشگاه اینترنتی", gl: "ir", hl: "fa", num: 3 }),
  });
  const t2 = await r2.text();
  console.log(JSON.stringify({ search: { status: r2.status, body: t2.slice(0, 500) } }));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
NODE