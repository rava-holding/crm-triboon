# Discovery Engine v3.2 — کنترل قبل از انتشار

## ممیزی بودجه (موج ۰) — اجباری قبل از Production

- اسکریپت read-only: `apps/api/scripts/budget-reservations-audit-readonly.sql` یا `budget-reservations-audit-readonly.ts`
- فقط `SELECT`؛ بدون `UPDATE` / release
- دسته‌ها: `undispatched`، `dispatched_uncertain`، نمونهٔ `job_id = 74` در صورت وجود
- اجرا فقط روی دیتابیس هدف با تأیید مالک؛ نه از محیط توسعه بدون دادهٔ واقعی

## ممیزی بازیابی شنبه ۲۱ آذر ۱۴۰۵ (۱۴:۰۰–۲۱:۰۰ تهران)

- گزارش تطبیق: `docs/saturday-recovery-audit-2026-12-12.md` (وضعیت حفظ / حذف / جایگزین)
- قبل از merge: تأیید مالک که **بازگردانی feed `830e7a1`** با **کارت/سئو on-demand امروز** تداخل ندارد
- **ممنوع:** `git reset --hard`، revert سراسری، یا بازگردانی `94f6b00` (سئوی خودکار پس از کشف)
- Stashهای محلی مربوط به این بازه: **هیچ** (قدیمی‌تر از ۷–۶ آذر)

## موج ۴ (UX) — قبل از انتشار

- مهلت نرم ۸ دقیقه با تمدید کنترل‌شده (`soft-deadline.ts`)؛ سقف ایمنی ۱۲ دقیقه
- Browser QA هدفمند: `scripts/final-release-gate-browser-qa.mjs` (Mock)
- مودال آماده‌سازی کشف: `RequestModalLayout` + عرض `44rem`

## موج ۳ — باز برای Final Release Gate

- `ENRICHMENT_SECTION_LEASES` + migrate `0064` روی Production (فقط پس از تست DB)
- صف بادوام enrichment و بازیابی facts بدون HTTP اضافی (ادامه در `discovery-facts-merge.ts`)
- مسیرهای پولی: gate کامل Budget Hub + `provider-call-gate` قبل از `ENRICHMENT_PAID_EXECUTION_ENABLED=true`

## موج ۲

- مسیر جدید: `discovery.pipelineV2` یا `DISCOVERY_PIPELINE_V2=1`
- Lease enrichment (موج ۳): `discovery.enrichmentSectionLeases` یا `ENRICHMENT_SECTION_LEASES=1` — **فقط پس از migrate 0064 روی Production**
- قبل از فعال‌سازی چند Worker پولی: migration + QA lease + `ENRICHMENT_PAID_EXECUTION_ENABLED` با تأیید مالک
- Rollback: `DISCOVERY_PIPELINE_V2=0`