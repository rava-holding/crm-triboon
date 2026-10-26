#!/bin/sh
# پشتیبان از دیتابیس triboon در /backups؛ فایل‌های قدیمی‌تر از KEEP_DAYS حذف می‌شوند.
set -eu
STAMP=$(date +%Y%m%d-%H%M%S)
FILE="/backups/triboon-$STAMP.sql.gz"
pg_dump -h "${PGHOST:-db}" -U "${PGUSER:-triboon}" -d "${PGDATABASE:-triboon}" --no-owner | gzip > "$FILE.tmp"
mv "$FILE.tmp" "$FILE"
find /backups -name 'triboon-*.sql.gz' -mtime +"${KEEP_DAYS:-14}" -delete
echo "backup ok: $FILE ($(wc -c < "$FILE") bytes)"
