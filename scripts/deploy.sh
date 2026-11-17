#!/usr/bin/env bash
# دیپلوی روی سرور production: بکاپ دیتابیس ← rsync کد ← build و بالا آوردن کانتینرها ← انتظار برای سلامت.
# استفاده:  scripts/deploy.sh [--dry-run] [--no-backup]
#   --dry-run    فقط نشان می‌دهد rsync چه فایل‌هایی را عوض می‌کند و چیزی را تغییر نمی‌دهد
#   --no-backup  بکاپ پیش از دیپلوی را رد می‌کند
#   --force      سد ایمنی کد را رد می‌کند (فقط برای برگرداندن عمدی نسخهٔ قبلی)
# تنظیم با متغیر محیطی: DEPLOY_HOST (پیش‌فرض ubuntu@78.157.51.142)، DEPLOY_DIR، DEPLOY_URL
set -euo pipefail

HOST="${DEPLOY_HOST:-ubuntu@78.157.51.142}"
DIR="${DEPLOY_DIR:-triboon-crm}"
URL="${DEPLOY_URL:-https://triboon.dailyrecipeboxx.com}"
KEEP_BACKUPS=10

dry=0 backup=1 force=0
for a in "$@"; do
  case "$a" in
    --dry-run) dry=1 ;;
    --no-backup) backup=0 ;;
    --force) force=1 ;;
    -h|--help) sed -n '2,8p' "$0"; exit 0 ;;
    *) echo "گزینهٔ ناشناخته: $a" >&2; exit 2 ;;
  esac
done

cd "$(dirname "$0")/.."
ssh_cmd=(ssh -o BatchMode=yes "$HOST")
compose='docker compose -f docker-compose.prod.yml --env-file .env.production'

# .env.production فقط روی سرور است و با --delete هم پاک نمی‌شود چون در exclude است
rsync_args=(-az --delete --itemize-changes
  --exclude node_modules --exclude '**/node_modules' --include '/apps/web/dist/' --exclude '**/dist'
  --exclude .git --exclude .claude --exclude _reference-prototypes --exclude .DS_Store --exclude test-results
  --exclude '.env' --exclude '.env.production' --exclude '*.zip' --exclude .deployed-commit)

# سد ایمنی: rsync --delete پوشهٔ فعلی را عیناً روی سرور می‌ریزد؛ پس هر کامیتی که روی سرور هست باید اینجا هم باشد،
# وگرنه کد پروداکشن پاک می‌شود و دیتابیسِ مایگریشن‌خورده با کد ناسازگار می‌ماند.
commit=$(git rev-parse HEAD)
if [ "$force" = 0 ]; then
  if [ -n "$(git status --porcelain)" ]; then
    echo "خطا: تغییر کامیت‌نشده هست؛ اول کامیت کنید تا چیزی که دیپلوی می‌شود در گیت باشد." >&2; exit 1
  fi
  live=$("${ssh_cmd[@]}" "cat $DIR/.deployed-commit 2>/dev/null" || true)
  if [ -z "$live" ]; then
    echo "هشدار: کامیت دیپلوی‌شده روی سرور ثبت نشده؛ این بار سد ایمنی بررسی نشد." >&2
  elif ! git cat-file -e "$live^{commit}" 2>/dev/null || ! git merge-base --is-ancestor "$live" HEAD; then
    echo "خطا: کامیت روی سرور ($live) در این پوشه نیست و دیپلوی آن را پاک می‌کند. اول روی origin/main بیاورید: git fetch && git rebase origin/main" >&2; exit 1
  fi
fi

if [ "$dry" = 1 ]; then
  echo "== dry-run: تغییراتی که rsync اعمال می‌کرد =="
  rsync "${rsync_args[@]}" --dry-run -e "ssh -o BatchMode=yes" ./ "$HOST:$DIR/" | grep -vE '^\.d' || true
  exit 0
fi

# فرانت اینجا ساخته می‌شود، نه روی سرور ۲ هسته‌ای؛ Dockerfile فقط apps/web/dist آماده را کپی می‌کند.
echo "== build فرانت (محلی) =="
pnpm install --frozen-lockfile --silent
pnpm --filter web build >/dev/null
test -f apps/web/dist/index.html || { echo "خطا: apps/web/dist/index.html ساخته نشد" >&2; exit 1; }

echo "== بررسی اتصال و فایل env روی سرور =="
"${ssh_cmd[@]}" "test -f $DIR/.env.production" || { echo "خطا: $DIR/.env.production روی سرور نیست" >&2; exit 1; }

echo "== انتقال کد =="
rsync "${rsync_args[@]}" -e "ssh -o BatchMode=yes" ./ "$HOST:$DIR/" | grep -vE '^\.d' | head -40 || true

# فقط همین دو دستور در /etc/sudoers.d/91-triboon-deploy بدون رمزند (docs/server.md)؛ sudo -n اگر قاعده نباشد به‌جای پرسیدن رمز خطا می‌دهد.
remote="set -e; cd $DIR"
if [ "$backup" = 1 ]; then
  remote+="; umask 077; mkdir -p ~/backups; f=~/backups/pre-deploy-\$(date +%Y%m%d-%H%M%S).dump
    echo '== بکاپ دیتابیس =='; sudo -n $compose exec -T db pg_dump -U triboon -d triboon -Fc > \$f; ls -lh \$f
    ls -1t ~/backups/pre-deploy-*.dump | tail -n +$((KEEP_BACKUPS + 1)) | xargs -r rm -f"
fi
# اگر build شکست بخورد (مثلاً Docker Hub از سرور در دسترس نباشد) باید دیپلوی همان‌جا خطا بدهد؛ وگرنه کانتینر قدیمی سالم می‌ماند و «سلامت: 200» کاذب می‌گیریم.
remote+="; echo '== build و راه‌اندازی =='; rc=0; out=\$(sudo -n $compose up -d --build 2>&1) || rc=\$?
    echo \"\$out\" | grep -iE 'Built|Recreate|Started|Running|error|failed' | head -20 || true
    if [ \$rc -ne 0 ]; then echo 'خطا: build یا راه‌اندازی کانتینر شکست خورد؛ نسخهٔ قبلی هنوز در حال اجراست' >&2; exit 1; fi"
"${ssh_cmd[@]}" "$remote"

echo "== انتظار برای سلامت =="
for i in $(seq 1 30); do
  code=$(curl -s -m 5 -o /dev/null -w '%{http_code}' "$URL/api/health" || true)
  if [ "$code" = 200 ]; then echo "سلامت: 200 ($URL)"; "${ssh_cmd[@]}" "echo $commit > $DIR/.deployed-commit"; exit 0; fi
  sleep 3
done
echo "خطا: سلامت بعد از ۹۰ ثانیه 200 نشد (آخرین کد: ${code:-none}). لاگ را ببینید:" >&2
echo "  ssh -t $HOST 'cd $DIR && sudo $compose logs app --tail 50'" >&2
exit 1
