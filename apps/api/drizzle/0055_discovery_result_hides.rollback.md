# Rollback مهاجرت ۰۰۵۵ — `discovery_result_hides`

## بازگشت نرم (پیشنهادی، بدون حذف داده)

1. به نسخهٔ قبلی اپلیکیشن برگردید (کدی که از این جدول استفاده نمی‌کند).
2. جدول و ردیف‌های `discovery_result_hides` را **نه** حذف کنید؛ انتخاب‌های کاربران در دیتابیس می‌مانند.
3. پس از ارتقای دوباره، همان داده‌ها دوباره اعمال می‌شوند.

## غیرفعال کردن قابلیت بدون downgrade اپ

- کافی است UI/API نسخهٔ جدید را از انتشار خارج کنید؛ دادهٔ hide بی‌اثر می‌ماند و به پایپ‌لاین آسیب نمی‌زند.

## حذف فیزیکی جدول (فقط پس از پشتیبان و خارج از rollback عادی)

```sql
-- اختیاری: پشتیبان
-- pg_dump ... -t discovery_result_hides > discovery_result_hides_backup.sql

-- فقط وقتی عمداً اسکیمای قدیمی بدون این جدول می‌خواهید:
-- DROP TABLE discovery_result_hides;
-- DELETE FROM drizzle.__drizzle_migrations WHERE tag = '0055_discovery_result_hides';
```

حذف جدول **روش عادی بازگشت نیست**؛ برای rollback عملیاتی از downgrade اپ + نگه‌داشتن جدول استفاده کنید.