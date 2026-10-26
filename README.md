# پنل تهاتر هوشمند تریبون

monorepo با pnpm:

| مسیر | محتوا |
|---|---|
| `apps/web` | فرانت (React 19 + Vite + Tailwind v4 + React Router + TanStack Query) |
| `apps/api` | API (Hono + Drizzle + PostgreSQL)، زیر `/api` |
| `packages/shared` | کد مشترک: نقش‌ها و مجوزها، فهرست تنظیمات، تاریخ شمسی/تهران، قالب‌بندی تومان |
| `scripts/gen_sample_data.py` | ساخت داده‌های نمونهٔ فرانت از اکسل‌های واقعی (تا فاز ۱) |

## راه‌اندازی محلی

```bash
cp .env.example .env          # APP_SECRET_KEY را با `openssl rand -base64 32` و ADMIN_PASSWORD را پر کنید
pnpm install
pnpm db:up                    # Postgres روی 127.0.0.1:5434 (پروژهٔ compose: triboon-barter)
docker exec triboon-barter-db-1 psql -U triboon -c 'create database triboon_test'   # یک‌بار، برای تست‌ها
pnpm db:migrate && pnpm db:seed
pnpm dev                      # وب روی http://localhost:5173 (یا پورت آزاد بعدی)، API روی 8787
```

ورود با `ADMIN_USERNAME` / `ADMIN_PASSWORD` از `.env`. کاربران دیگر از **تنظیمات ← کاربران و نقش‌ها** ساخته می‌شوند.

## بررسی

```bash
pnpm typecheck
pnpm test        # تست‌های یکپارچهٔ API فقط وقتی TEST_DATABASE_URL تنظیم باشد اجرا می‌شوند
```

استقرار، پشتیبان‌گیری، انتقال از اکسل و راه‌اندازی MCP: [DEPLOY.md](DEPLOY.md). تست مرورگری مسیر کامل: `pnpm e2e`.

## نکته‌های امنیتی

- نشست با کوکی `httpOnly` و `SameSite=Lax`؛ فقط هش توکن در DB ذخیره می‌شود.
- درخواست‌های تغییردهنده فقط JSON می‌پذیرند و فرم‌های cross-origin رد می‌شوند.
- کلیدهای API تنظیمات (OpenRouter، CRM) با AES-256-GCM و کلید `APP_SECRET_KEY` رمزنگاری می‌شوند و هرگز به فرانت یا audit log نمی‌روند.
- شمارهٔ تلفن‌ها در داده‌های نمونهٔ فرانت ماسک شده‌اند.

## تغییر schema

```bash
# بعد از ویرایش apps/api/src/db/schema.ts
pnpm --filter @triboon/api db:generate --name <نام>
pnpm db:migrate
```
