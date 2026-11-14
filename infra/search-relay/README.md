# رلهٔ جست‌وجو (Cloudflare Worker)

IP سرور تریبون در Serper (و Exa) مسدود است؛ این Worker درخواست را از شبکهٔ Cloudflare می‌فرستد.

## ساخت (از داشبورد Cloudflare، بدون نصب چیزی)
1. Workers & Pages ← Create ← «Hello World» ← نام `search-relay` ← Deploy.
2. Edit code ← محتوای `worker.js` را جایگزین و Deploy کنید.
3. Settings ← Variables and Secrets ← یک مقدار `PREFIX` بسازید (رشتهٔ تصادفی بلند، حروف و عدد). ترجیحاً از نوع Secret.
4. آدرس: `https://search-relay.<حساب>.workers.dev/<PREFIX>` را در تریبون، تنظیمات ← کشف ← «آدرس رلهٔ جست‌وجو» ذخیره کنید.

## با wrangler
```bash
cd infra/search-relay
npx wrangler login
npx wrangler deploy worker.js --name search-relay --compatibility-date 2026-01-01
npx wrangler secret put PREFIX --name search-relay
```
