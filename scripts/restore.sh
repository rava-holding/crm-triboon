#!/bin/sh
# بازیابی: scripts/restore.sh <فایل.sql.gz> [نام-دیتابیس]  — روی دیتابیس مقصد (پیش‌فرض triboon_restore_test) پاک و بازیابی می‌کند.
# برای «تست بازیابی» از دیتابیس جدا استفاده کنید؛ برای بازیابی واقعی نام triboon را بدهید و app را متوقف کنید.
set -eu
FILE="${1:?فایل پشتیبان را بدهید}"; DB="${2:-triboon_restore_test}"
CONTAINER="${DB_CONTAINER:-triboon-barter-prod-db-1}"
docker exec "$CONTAINER" psql -U triboon -d postgres -c "drop database if exists $DB" -c "create database $DB"
gunzip -c "$FILE" | docker exec -i "$CONTAINER" psql -U triboon -d "$DB" -q >/dev/null
docker exec "$CONTAINER" psql -U triboon -d "$DB" -Atc "select 'users', count(*) from users union all select 'suppliers', count(*) from suppliers union all select 'deals', count(*) from deals"
