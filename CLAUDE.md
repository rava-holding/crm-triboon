# Triboon CRM — راهنمای عامل

- Stack: pnpm monorepo (`apps/api`، `apps/web`، `packages/shared`)، دیپلوی با `scripts/deploy.sh` روی سرور (`docs/server.md`، `DEPLOY.md`).
- **Git/deploy فقط با درخواست صریح کاربر** (`/ship` یا «پوش و دیپلوی کن») — workflow در [`.claude/commands/ship.md`](.claude/commands/ship.md).
- `main` را مستقیم push نکن؛ برنچ + PR + squash.
- `.env.production` فقط روی سرور است؛ commit نکن و بدون تأیید کاربر تغییرش نده.
- متن فارسی: «فرآیند» درست است، «فرایند» غلط.
- رابط کاربری: قبل از ساخت یا تغییر فرم و کنترل، [`docs/design-system.md`](docs/design-system.md) (رنگ‌ها، الگوی فرم، پیش‌نویس خودکار، حرکت) را رعایت کن.
