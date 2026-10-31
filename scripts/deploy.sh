#!/usr/bin/env bash
# دیپلوی روی سرور production: بکاپ دیتابیس ← rsync کد ← build و بالا آوردن کانتینرها ← انتظار برای سلامت.
# استفاده:  scripts/deploy.sh [--dry-run] [--no-backup]
#   --dry-run    فقط نشان می‌دهد rsync چه فایل‌هایی را عوض می‌کند و چیزی را تغییر نمی‌دهد
#   --no-backup  بکاپ پیش از دیپلوی را رد می‌کند
# تنظیم با متغیر محیطی: DEPLOY_HOST (پیش‌فرض ubuntu@78.157.51.142)، DEPLOY_DIR، DEPLOY_URL
set -euo pipefail

HOST="${DEPLOY_HOST:-ubuntu@78.157.51.142}"
DIR="${DEPLOY_DIR:-triboon-crm}"
URL="${DEPLOY_URL:-https://triboon.dailyrecipeboxx.com}"
KEEP_BACKUPS=10

dry=0 backup=1
for a in "$@"; do
  case "$a" in
    --dry-run) dry=1 ;;
    --no-backup) backup=0 ;;
    -h|--help) sed -n '2,7p' "$0"; exit 0 ;;
    *) echo "گزینهٔ ناشناخته: $a" >&2; exit 2 ;;
  esac
done

cd "$(dirname "$0")/.."
ssh_cmd=(ssh -o BatchMode=yes "$HOST")
compose='sudo docker compose -f docker-compose.prod.yml --env-file .env.production'

# .env.production فقط روی سرور است و با --delete هم پاک نمی‌شود چون در exclude است
rsync_args=(-az --delete --itemize-changes
  --exclude node_modules --exclude '**/node_modules' --exclude '**/dist'
  --exclude .git --exclude .DS_Store --exclude test-results
  --exclude '.env' --exclude '.env.production' --exclude '*.zip')

if [ "$dry" = 1 ]; then
  echo "== dry-run: تغییراتی که rsync اعمال می‌کرد =="
  rsync "${rsync_args[@]}" --dry-run -e "ssh -o BatchMode=yes" ./ "$HOST:$DIR/" | grep -vE '^\.d' || true
  exit 0
fi

echo "== بررسی اتصال و فایل env روی سرور =="
"${ssh_cmd[@]}" "test -f $DIR/.env.production" || { echo "خطا: $DIR/.env.production روی سرور نیست" >&2; exit 1; }

echo "== انتقال کد =="
rsync "${rsync_args[@]}" -e "ssh -o BatchMode=yes" ./ "$HOST:$DIR/" | grep -vE '^\.d' | head -40 || true

# sudo رمز می‌خواهد (sudo بدون رمز حذف شده)؛ پس بکاپ و build در یک نشست تعاملی ssh -t اجرا می‌شوند تا رمز فقط یک‌بار پرسیده شود.
# این اسکریپت را باید در ترمینال خودتان اجرا کنید.
remote="set -e; cd $DIR; sudo -v"
if [ "$backup" = 1 ]; then
  remote+="; umask 077; mkdir -p ~/backups; f=~/backups/pre-deploy-\$(date +%Y%m%d-%H%M%S).dump
    echo '== بکاپ دیتابیس =='; $compose exec -T db pg_dump -U triboon -d triboon -Fc > \$f; ls -lh \$f
    ls -1t ~/backups/pre-deploy-*.dump | tail -n +$((KEEP_BACKUPS + 1)) | xargs -r rm -f"
fi
remote+="; echo '== build و راه‌اندازی =='; $compose up -d --build 2>&1 | grep -E 'Built|Recreate|Started|Running|rror' || true"
ssh -t "$HOST" "$remote"

echo "== انتظار برای سلامت =="
for i in $(seq 1 30); do
  code=$(curl -s -m 5 -o /dev/null -w '%{http_code}' "$URL/api/health" || true)
  if [ "$code" = 200 ]; then echo "سلامت: 200 ($URL)"; exit 0; fi
  sleep 3
done
echo "خطا: سلامت بعد از ۹۰ ثانیه 200 نشد (آخرین کد: ${code:-none}). لاگ را ببینید:" >&2
echo "  ssh -t $HOST 'cd $DIR && $compose logs app --tail 50'" >&2
exit 1
