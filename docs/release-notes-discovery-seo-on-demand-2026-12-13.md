# Release Notes — Discovery SEO on-demand (۱۴۰۴/۰۹/۲۲)

## خلاصه

انتشار **سئوی درخواستی (on-demand)** برای کارت‌های کشف، **مرکز ابزارهای سئو** با ذخیرهٔ تنظیمات، **فید لندینگ** مطابق طراحی `830e7a1`، و **قطع سئوی خودکار** در اجرای کشف. مرتب‌سازی پیش‌فرض: **تطابق نیاز** (`need_match`).

## SHA و برچسب‌ها

| مورد | مقدار |
|------|--------|
| Production پیش از انتشار (پشتیبان) | `04063b6ef390f41cadeed2414a755c790db653db` |
| Tag پشتیبان | `prod-backup-20251213` |
| برنچ توسعه | `cursor/discovery-seo-on-demand` |
| Tag نهایی (پس از merge به `main`) | `v3.2.0-discovery-seo-on-demand` |

## تصمیمات محصول

- سئوی خودکار در کشف: **خاموش** (`discoveryAllowsAutomaticSeo()` و صف post-discovery).
- هر **کشف جدید**: هدف ذخیره = `maxResults` (تأمین‌کنندهٔ تازه)، بدون کسر از کشف‌های قبلی؛ **تکمیل کسری** همچنان با `gap` و ۴۰۹ برای تکرار همان اجرا.
- `feedDemo` / پیش‌نمایش فید: فقط **DEV** (`import.meta.env.DEV`).
- فید API: محدودهٔ سازمانی برای هر کاربر با `organizationId` به‌جز **admin**.

## فایل‌های مهم

- `packages/shared/src/discovery-seo-policy.ts` — سیاست سئو
- `apps/api/src/discovery/runner.ts` — هدف ذخیرهٔ کشف
- `apps/api/src/discovery/feed.ts` + `GET /api/discovery/feed`
- `apps/api/src/discovery/candidate-enrichment/*` — plan/run تحلیل انتخابی
- `apps/web/src/components/DiscoverySupplierCard.tsx`, `SeoAnalysisButton.tsx`, `SeoToolHub.tsx`

## تست‌های اجراشده (سبز)

- بستهٔ gate کشف (۳۵ تست): enrichment، feed، adaptive-runner، paid-budget-opr، creatine e2e، seo-tools gates/hub
- `packages/shared`: discovery-seo-policy، scoring-customization، scoring-engine-v3
- `phase6e` — SSRF guard
- `pnpm exec tsc` (api)، `pnpm --filter web build`

## تست‌های AI (ایزوله — شکست شناخته‌شدهٔ harness)

فایل‌های `suggest-request.integration.test.ts`, `catalog-smart.test.ts`, `aisearch.test.ts` روی DB تست `:5544` شکست می‌خورند: **mock `global.fetch` دیگر فراخوانی LLM را intercept نمی‌کند** (مسیر `chatJsonDetailed` / `safeFetch`). علت رفتاری محصول در این انتشار نیست؛ بازرسی جداگانهٔ harness پیشنهاد می‌شود.

## Deploy

- اسکریپت: `scripts/deploy.sh` (بکاپ DB پیش‌فرض روشن)
- URL: `https://triboon.dailyrecipeboxx.com`
- عملیات پولی enrichment و CRM اصلی: بدون تغییر روشن‌سازی در این release