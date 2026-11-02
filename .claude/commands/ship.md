# پایان تسک: verify، کامیت، پوش، دیپلوی

## پیش‌شرط (اجباری)

فقط وقتی اجرا کن که کاربر **خودش** در متن پیامش `/ship` یا معادل صریح («ship کن»، «پوش و دیپلوی کن») نوشته باشد.
این فراخوانی اجازهٔ هر سه فاز زیر است و برای هیچ چیز دیگر (force push، تغییر remote، تغییر `.env.production` سرور) نیست.

## فاز ۰ — verify (بلاک‌کننده)

1. `git status` / `git diff` / `git log --oneline -10` را موازی بگیر.
2. حوزهٔ تغییر را بسنج:
   - `apps/**` / `packages/**`: `pnpm typecheck` و `pnpm test`
   - فقط docs / `.claude/` : تست لازم نیست و **deploy هم نکن** (فایل اپ عوض نشده).
3. اگر migration جدید هست (`apps/api/drizzle/*.sql`): دیپلوی هنگام بالا آمدن اپ `AUTO_MIGRATE` را روی دیتابیس پروداکشن اجرا می‌کند. پیش‌تر روی دیتابیس تست apply کن و اگر مشکوک (حذف ستون، قفل طولانی) بود قبل از deploy بپرس.
4. تست/typecheck قرمز → متوقف شو و گزارش بده؛ commit/push/deploy نکن.

## فاز ۱ — کامیت و پوش

- فقط فایل‌های مرتبط با کار را stage کن. **هرگز** `.env`، `.env.production`، رمز، zip، فایل‌های موقت `e2e/_*.mjs` را commit نکن.
- پیام کامیت: انگلیسی، کوتاه، تمرکز روی «چرا»، در انتها خط Co-Authored-By.
- روی `main` مستقیم commit نکن: برنچ `claude/<name>` بساز، `git push -u origin HEAD`، `gh pr create` و بعد `gh pr merge --squash`، سپس `git checkout main && git pull --ff-only`.
- هرگز force push نکن.

## فاز ۲ — دیپلوی

`scripts/deploy.sh` (rsync + بکاپ دیتابیس + build + health). شرط‌هایش:

- ورک‌تری باید تمیز باشد (فایل‌های موقت untracked را موقتاً بیرون ببر، نه commit).
- باید روی `main` به‌روز باشی (`git pull --ff-only`)، وگرنه سد ایمنی کد سرور را رد می‌کند؛ `--force` نزن مگر کاربر صریحاً برای rollback بخواهد.
- متغیرهای `.env.production` فقط روی سرور هستند؛ اگر کد env جدید می‌خواهد، قبل از deploy به کاربر بگو.
- دستور طولانی است؛ در پس‌زمینه اجرا کن و خروجی را بخوان.
- خروجی باید `سلامت: 200` بدهد؛ بدون آن deploy تمام‌شده حساب نمی‌شود. اگر شکست خورد، علت را گزارش بده (`docs/server.md` برای لاگ). rollback = checkout/revert کامیت سالم و دوباره `deploy.sh`، و بکاپ `~/backups/pre-deploy-*.dump` روی سرور هست.

## گزارش نهایی (فارسی)

verify، SHA و پیام کامیت، PR/push، نتیجهٔ deploy و health، و آنچه deploy نشد و چرا.
