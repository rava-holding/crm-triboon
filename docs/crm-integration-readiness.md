# آمادگی اتصال CRM تریبون (فاز ۵)

این سند فقط **آماده‌سازی داخلی** است؛ هیچ API فرضی شرکت پیاده‌سازی نشده و فراخوانی HTTP زنده به‌طور پیش‌فرض خاموش است.

## وضعیت فعلی

| جزء | مسیر |
|-----|------|
| آداپتور و گیت HTTP | `apps/api/src/integrations/crm.ts` |
| قرارداد داخلی و نگاشت امتیاز | `packages/shared/src/crm-integration.ts` |
| کش حافظه | `apps/api/src/integrations/crm-cache.ts` |
| خرید برای امتیاز کشف | `apps/api/src/scoring/seo-discovery-scores.ts` → `loadTribunePurchases` |
| معیار `crm_history` در کشف | `apps/api/src/discovery/runner.ts` |
| شناسه خارجی تأمین‌کننده | `suppliers.crm_external_id` (schema) |
| تنظیمات | `crm.enabled`, `crm.liveHttpEnabled`, `crm.baseUrl`, `crm.apiToken`, `crm.cacheTtlMinutes` |
| تست اتصال | `POST /api/integrations/crm/test` |

**پرچم‌ها:** `crm.enabled` و `crm.liveHttpEnabled` هر دو باید برای HTTP زنده روشن باشند؛ پیش‌فرض هر دو `false`.

## چه چیزهایی از شرکت لازم است

قبل از روشن کردن `crm.liveHttpEnabled` این موارد باید تأیید شود:

1. **مستندات API یا OpenAPI** (نسخهٔ پایدار، محیط تست/استیجینگ)
2. **Base URL** (فقط HTTPS عمومی؛ بدون IP داخلی)
3. **احراز هویت** (مثلاً Bearer، API key در هدر — روش دقیق و چرخش توکن)
4. **دسترسی read-only** برای جست‌وجوی مشتری و سوابق خرید
5. **قرارداد جست‌وجوی مشتری** — ترجیحاً:
   - جست‌وجو با `externalId` و/یا `domain` نرمال‌شده (`www` حذف، lowercase)
   - پاسخ یک مشتری یا لیست با قواعد قطعیت (نه فقط شباهت نام)
6. **قرارداد سوابق خرید خدمات تریبون** (متمایز از تهاتر داخلی)
   - تعداد خرید، نوع خدمت، تاریخ، مبلغ، واحد پول (ترجیحاً ریال یا تومان با قرارداد ثابت)
   - وضعیت تراکنش (قطعی / استرداد / پیش‌نویس)
7. **Pagination** برای تاریخچهٔ بلند
8. **Rate limit** رسمی (درخواست در دقیقه/روز) و هدرهای `Retry-After`
9. **نمونه درخواست و پاسخ** (بدون دادهٔ حساس واقعی)
10. **حساب/توکن تست** غیرحساس

## فایل‌هایی که با API واقعی تغییر می‌کنند

| فایل | کار |
|------|-----|
| `apps/api/src/integrations/crm.ts` | مسیرهای HTTP، اعتبارسنجی JSON، نگاشت به `CrmCustomerSnapshot` |
| `packages/shared/src/crm-integration.ts` | در صورت نیاز، گسترش قرارداد داخلی (فیلدهای nullable) |
| `packages/shared/src/settings.ts` | فقط اگر کلید تنظیمات جدید لازم شد |
| `docs/crm-integration-readiness.md` | به‌روزرسانی نمونه‌ها و چک‌لیست |

**نیازی به تغییر موتور امتیاز v3 نیست** مگر شکل `TribunePurchaseSnapshot` از طرف شرکت فیلد جدید الزام کند — آن فیلدها باید nullable بمانند.

## قرارداد داخلی (خلاصه)

- وضعیت‌های یکپارچه‌سازی: `integration_disabled`, `not_configured`, `not_checked`, `not_found`, `customer_found`, `purchase_history_unknown`, `no_purchases_confirmed`, `purchases_found`, `stale`, `authentication_failed`, `service_unavailable`, `ambiguous`
- تطبیق مشتری: `matchCrmCustomer` — اول `supplierExternalId`، بعد دامنهٔ نرمال؛ نام تأیید هویت نیست.
- امتیاز: `purchaseContext` در v3 برای `unknown` امتیاز صفر نمی‌سازد؛ `none` یعنی «بدون خرید تأییدشده»؛ `stale` جدا از `unavailable`.

## امنیت (پیاده‌سازی‌شده)

- توکن فقط از `readSecret`؛ در log/UI نیست
- `parsePublicUrl` روی Base URL (SSRF)
- Timeout روی fetch
- Retry محدود روی ۵xx
- Rate limit درون‌پردازه‌ای (۱۲۰/دقیقه)
- کش TTL (`crm.cacheTtlMinutes`)

## چک‌لیست روشن‌کردن تولید

- [ ] مستندات API امضا شده
- [ ] مسیرها در `HttpCrmAdapter` هم‌تراز شد
- [ ] تست استیجینگ با `crm.liveHttpEnabled=true`
- [ ] بررسی barter و `crm_history` روی چند نمونه
- [ ] مانیتورینگ خطای 401/429