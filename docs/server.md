# سرور production

وضعیت ثبت‌شده در ۹ آبان ۱۴۰۵ (۳۱ اکتبر ۲۰۲۶). **هیچ رمز یا کلیدی در این فایل نیست**؛ رازها فقط در `.env.production` روی خود سرور هستند.

## ۱. مشخصات

| مورد | مقدار |
|---|---|
| ارائه‌دهنده | تلاشنت (پنل: `crm.talashnet.com`، سرویس شمارهٔ ۲۹۴۷۱، محصول «سرور VBN» / سرور مجازی NVMe) |
| IP عمومی | `78.157.51.142` |
| دامنهٔ برنامه | https://triboon.dailyrecipeboxx.com (رکورد A در Cloudflare، حالت DNS only) |
| تمدید | سه‌ماهه؛ سررسید ۱۴۰۵/۱۱/۰۷ |
| سیستم‌عامل | Ubuntu 24.04 LTS (هستهٔ ۶.۸) |
| مجازی‌سازی | VMware (VM کامل) |
| CPU | ۲ هستهٔ Intel Xeon E5-2670 v2 @ 2.5GHz |
| رم | ۳٫۸ گیگ + ۲٫۳ گیگ swap |
| دیسک | ۴۵ گیگ فیزیکی؛ `/` حدود ۴۳ گیگ (LVM)، `/boot` ۲ گیگ |
| شبکه | یک کارت `ens160`، گیت‌وی `78.157.51.254`، DNS داخلی ایران (`217.218.127.127`) |
| منطقهٔ زمانی | UTC (NTP فعال) |

دسترسی به اینترنت آزاد است (google، github، pypi، Docker Hub، `download.docker.com`)، و پورت‌های SMTP گوگل (۵۸۷ و ۴۶۵) باز هستند.

## ۲. ظرفیت و محدودیت‌ها

- **مصرف در زمان ثبت:** کل سیستم ۱٫۲ گیگ از ۳٫۸ گیگ رم (کانتینرها: اپ ≈ ۱۷۰ مگ، دیتابیس ≈ ۴۶ مگ)؛ دیسک ۳۰٪ پر (۱۲ گیگ از ۴۳، حدود ۲۹ گیگ آزاد).
- **مناسب برای:** این CRM (API + فرانت + Postgres)، چند کاربر هم‌زمان، بکاپ روزانه، ایمیل.
- **محدودیت اصلی رم:** `docker compose build` رم زیادی می‌خورد (swap کمک می‌کند). اگر ساخت‌ها کند یا ناموفق شد، رم را اول چک کنید.
- **اگر بزرگ‌تر شد:** دیتابیس بزرگ، چند سرویس سنگین یا کار AI روی همین سرور، ارتقای پلن لازم است.
- **از ایران:** برخی سرویس‌های خارجی (OpenRouter، Exa، Jina، گوگل) ممکن است بلاک یا کند باشند؛ `DEPLOY.md` رله را توضیح داده است.

## ۳. نرم‌افزارهای نصب‌شده

Docker و Compose، Caddy (HTTPS خودکار Let's Encrypt)، `ufw`، `fail2ban`، `git`، `build-essential`، `rsync`، `tmux`، `htop`، Python 3.12. Node و Postgres روی خود سرور نیستند و داخل کانتینرها اجرا می‌شوند.

## ۴. معماری

```
اینترنت ← Caddy (۸۰/۴۴۳، TLS) ← 127.0.0.1:8787 ← کانتینر app (API + فرانت) ← کانتینر db (Postgres 16)
                                                                         ↑ کانتینر backup (هر ۲۴ ساعت dump)
```

- کد روی سرور: `/home/ubuntu/triboon-crm`
- تنظیم Caddy: `/etc/caddy/Caddyfile` (یک بلوک برای دامنه، `reverse_proxy 127.0.0.1:8787`)
- حجم‌های Docker: `pgdata` (دیتابیس) و `backups` (۱۴ روز اخیر dump روزانه)
- پورت اپ فقط روی `127.0.0.1` است و از بیرون مستقیم در دسترس نیست.

## ۵. دسترسی و امنیت

- ورود فقط با **کلید SSH** (یوزر `ubuntu`)؛ ورود با رمز و ورود root غیرفعال است (`/etc/ssh/sshd_config.d/00-hardening.conf`).
- فایروال `ufw`: ورودی فقط ۲۲ و ۸۰ و ۴۴۳. `fail2ban` برای SSH (۵ تلاش ناموفق = ۱ ساعت بن).
- پیکربندی رازها: `/home/ubuntu/triboon-crm/.env.production` (دسترسی ۶۰۰). متغیرها: `POSTGRES_PASSWORD`، `APP_SECRET_KEY`، `ADMIN_USERNAME`، `ADMIN_PASSWORD`، `APP_BASE_URL`، `SMTP_*`.
- `ADMIN_USERNAME` باید نام یک کاربر موجود باشد؛ در غیر این صورت اپ در هر راه‌اندازی کاربر جدیدی با همین نام می‌سازد.
- **باز مانده:** sudo بدون رمز برای یوزر `ubuntu` (`/etc/sudoers.d/90-ubuntu-nopasswd`)؛ بعد از پایان کارهای مدیریتی با `sudo rm` حذف شود.

## ۶. دیپلوی

از پوشهٔ `CRM` روی مک‌بوک:

```bash
scripts/deploy.sh             # بکاپ، انتقال کد، build، انتظار برای سلامت
scripts/deploy.sh --dry-run   # فقط تغییرات را نشان می‌دهد
```

مایگریشن‌های دیتابیس هنگام بالا آمدن اپ خودکار اجرا می‌شوند. سلامت: `GET /api/health`.

## ۷. بکاپ و بازیابی

- **خودکار (داخل برنامه):** سرویس `backup` هر ۲۴ ساعت یک dump فشرده در حجم `backups` می‌گذارد و ۱۴ روز اخیر را نگه می‌دارد.
- **پیش از دیپلوی:** `scripts/deploy.sh` یک dump در `~/backups/pre-deploy-*.dump` می‌گیرد (۱۰ تای آخر).
- **هشدار:** همهٔ بکاپ‌ها روی همین سرورند. اگر سرور از دست برود، بکاپ‌ها هم می‌روند؛ یک کپی بیرونی هنوز تنظیم نشده است.
- **بازیابی:** `scripts/restore.sh` و بخش ۲ در `DEPLOY.md`. برای فایل‌های `~/backups/*.dump` از `pg_restore` داخل کانتینر `db` استفاده کنید.

## ۸. عملیات روزمره

```bash
ssh ubuntu@78.157.51.142
cd triboon-crm
C="sudo docker compose -f docker-compose.prod.yml --env-file .env.production"
$C ps                    # وضعیت سرویس‌ها
$C logs app --tail 100   # لاگ برنامه
$C restart app           # راه‌اندازی دوباره
df -h /; free -h         # دیسک و رم
sudo systemctl status caddy
```

- **آپدیت سیستم:** `sudo apt update && sudo apt upgrade`؛ بعد از آپدیت کرنل، ریبوت لازم است (`unattended-upgrades` فعال است ولی ریبوت خودکار ندارد).
- **گواهی HTTPS** را Caddy خودش تمدید می‌کند. دامنه باید به IP سرور اشاره کند (اگر پروکسی Cloudflare روشن شود، SSL/TLS باید روی `Full (strict)` باشد).

## ۹. کارهای باز

- حذف sudo بدون رمز (بخش ۵).
- بکاپ بیرونی از سرور و تست دوره‌ای بازیابی.
- ثبت کلید OpenRouter و تنظیم MCP در پنل.
- ارتقای پلن اگر رم یا دیسک کم آمد.

## دیپلوی بدون رمز
`/etc/sudoers.d/91-triboon-deploy` فقط دو دستور دقیق را بدون رمز اجازه می‌دهد: `docker compose ... up -d --build` و `docker compose ... exec -T db pg_dump -U triboon -d triboon -Fc`. بقیهٔ sudo رمز می‌خواهد. اگر این دو دستور در `scripts/deploy.sh` عوض شوند، این فایل هم باید عوض شود.
