# Discovery v3.2 — Runbook انتشار (بدون اجرای خودکار)

## پیش‌نیاز

- تأیید صریح مالک برای محیط هدف (Staging سپس Production).
- `ENRICHMENT_PAID_EXECUTION_ENABLED=false` تا پایان smoke.
- Backup کامل DB قبل از هر migrate روی Staging/Production.

## ترتیب (گام‌به‌گام)

### ۱. Backup

- Snapshot/logical backup از PostgreSQL (اسکیمای `public`، شامل `discovery_jobs` و جداول جدید lease).
- نگه‌داری مسیر backup و زمان شروع برای rollback.

### ۲. Migration

- فایل: `apps/api/drizzle/0064_enrichment_section_leases.sql`
- روی **Staging** اول: `DATABASE_URL=... pnpm --filter @triboon/api run db:migrate`
- پس از smoke مالک، همان روی Production (فقط با تأیید).

### ۳. Deploy برنامه

- Build: `pnpm --filter @triboon/web build` و استقرار API + Web **هم‌زمان**.
- فلگ‌ها در این مرحله:

| تنظیم | مقدار اولیه |
|--------|-------------|
| `DISCOVERY_PIPELINE_V2` | `0` / `discovery.pipelineV2=false` |
| `ENRICHMENT_SECTION_LEASES` | `false` |
| `ENRICHMENT_PAID_EXECUTION_ENABLED` | **`false`** |
| Google First / provider | بدون تغییر |
| CRM adapter | بدون تغییر |

### ۴. ممیزی بودجه (read-only)

- **فقط پس از تأیید مالک** و فقط SELECT:
  - SQL: `apps/api/scripts/budget-reservations-audit-readonly.sql`
  - یا: `DATABASE_URL=... pnpm exec tsx apps/api/scripts/budget-reservations-audit-readonly.ts`
- خروجی را ذخیره کنید؛ هیچ UPDATE/DELETE.

### ۵. Smoke مالک (فلگ‌ها خاموش)

- کشف builtin + نمایش نتایج بدون انتظار SEO.
- تکمیل enrichment **رایگان** روی یک کاندید.
- بررسی Drawer جزئیات از کارت و دکمه «جزئیات و امتیازدهی».
- تأیید نبود درخواست پولی در `enrichment_provider_calls` (فقط reserved/dispatched بدون اجرای paid).

### ۶. فعال‌سازی تدریجی (پس از smoke)

1. `DISCOVERY_PIPELINE_V2=1` یا setting `discovery.pipelineV2=true` → smoke کوتاه.
2. `ENRICHMENT_SECTION_LEASES=1` یا `discovery.enrichmentSectionLeases=true` **فقط بعد از migrate 0064 روی همان DB** → smoke enrichment + restart worker.
3. `ENRICHMENT_PAID_EXECUTION_ENABLED` — **فقط با تأیید جداگانهٔ مالک**؛ هرگز در همین بسته پیش‌فرض نیست.

## Rollback

| مشکل | اقدام |
|------|--------|
| رفتار کشف v3.2 | `DISCOVERY_PIPELINE_V2=0` |
| lease enrichment | `ENRICHMENT_SECTION_LEASES=0` / setting `false` |
| نسخهٔ اپ | deploy build قبلی API+Web |
| DB 0064 | جداول lease جدیدند؛ rollback کد بدون `DROP` امن است؛ دادهٔ lease را می‌توان بعداً آرشیو کرد |

## یادآوری ایمنی

- رزروهای `uncertain` را دستی بررسی کنید؛ دوباره dispatch خودکار برای همان `idempotency_key` مسدود است (`provider-call-gate`).
- پس از restart، `reclaimStaleJobs` / `reclaimStaleEnrichmentJobs` jobهای نیمه‌کاره را صف می‌کند؛ sectionهای `done` حفظ می‌شوند.