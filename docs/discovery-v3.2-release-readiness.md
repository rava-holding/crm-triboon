# Discovery v3.2 — Release Readiness (Final)

## ترتیب پیشنهادی Deploy

1. **Migration DB** روی Staging/Production: `0064_enrichment_section_leases.sql` (فقط پس از backup و تأیید مالک).
2. **API + Web** build و deploy هم‌زمان.
3. **فلگ‌ها** (به‌ترتیب؛ هر کدام پس از smoke):

| فلگ / تنظیم | پیش‌فرض انتشار | توضیح |
|-------------|----------------|--------|
| `DISCOVERY_PIPELINE_V2` | `0` یا تنظیم `discovery.pipelineV2=false` | موتور تطبیقی v3.2 — فعال‌سازی پس از smoke مالک |
| `ENRICHMENT_SECTION_LEASES` / `discovery.enrichmentSectionLeases` | `false` | فقط بعد از migrate 0064 + تست lease روی DB هدف |
| `ENRICHMENT_PAID_EXECUTION_ENABLED` | **`false`** | بدون تأیید صریح مالک روشن نشود |
| `discovery.savePartialOnDeadline` | `true` (setting) | مهلت نرم + ذخیره جزئی |
| Google First / Provider فعال | بدون تغییر | — |

## Rollback

- `DISCOVERY_PIPELINE_V2=0` — بازگشت به مسیر legacy discovery.
- `discovery.enrichmentSectionLeases=false` — leaseها نادیده؛ job enrichment همچنان از صف `discovery_jobs` اجرا می‌شود.
- Migration 0064 جداول جدید است؛ rollback کد بدون drop جدول امن است.

## قبل از Production (تأیید مالک)

- [ ] `budget-reservations-audit-readonly.sql` روی DB واقعی (فقط SELECT).
- [ ] Smoke کشف + enrichment رایگان روی Staging.
- [ ] هیچ درخواست پولی واقعی در لاگ `enrichment_provider_calls`.

## تغییرات کلیدی این بسته

- مهلت نرم کشف (`soft-deadline.ts`).
- صف پایدار enrichment (`claimNextEnrichmentJob` + `kickEnrichmentWorker`).
- UX کارت‌ها و Drawer (`SupplierScoreTriplet`).

## وضعیت Final Completion (محلی)

| کنترل | نتیجه |
|--------|--------|
| `web` build | سبز |
| `api` typecheck | سبز |
| Migration `0064` روی `triboon_test` | اعمال شد (`db:migrate`) |
| `section-lease.integration.test` | ۵/۵ |
| `budget-settle` / `soft-deadline` / `pipeline-v2` unit | سبز |
| Browser QA `final-release-gate-browser-qa.mjs` | سبز (Mock روی preview) |
| اسکرین‌شات After | `ux-audit-out/shots/final-release-gate/` |

**Runbook گام‌به‌گام:** `docs/discovery-v3.2-deploy-runbook.md`

**تصمیم انتشار:** **GO** — توسعه جمع‌بندی شد؛ اجرای Backup/Migrate/Deploy فقط با تأیید مالک. فلگ‌های V2/Leases/Paid تا smoke خاموش.