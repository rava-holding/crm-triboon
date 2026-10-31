import nodemailer from "nodemailer";

/**
 * ارسال ایمیل از طریق SMTP. تنظیمات از متغیرهای محیطی می‌آید (SMTP_HOST/PORT/USER/PASS/FROM)؛
 * رمز SMTP عمداً در دیتابیس یا پنل نیست و فقط در .env.production روی سرور می‌ماند.
 */
export interface MailConfig { host: string; port: number; user: string; pass: string; from: string }

export class MailError extends Error {}

export function mailConfig(env: NodeJS.ProcessEnv = process.env): MailConfig | null {
  const { SMTP_HOST: host, SMTP_USER: user, SMTP_PASS: pass } = env;
  if (!host || !user || !pass) return null;
  const port = Number(env.SMTP_PORT ?? 587);
  return { host, port: Number.isInteger(port) && port > 0 ? port : 587, user, pass, from: env.SMTP_FROM || user };
}

export function mailStatus(env: NodeJS.ProcessEnv = process.env) {
  const cfg = mailConfig(env);
  return { configured: !!cfg, host: cfg?.host ?? null, from: cfg?.from ?? null };
}

export interface MailMessage { to: string; subject: string; text: string }

export async function sendMail(msg: MailMessage, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const cfg = mailConfig(env);
  if (!cfg) throw new MailError("SMTP روی سرور تنظیم نشده است");
  const transport = nodemailer.createTransport({
    host: cfg.host, port: cfg.port,
    secure: cfg.port === 465, // ۵۸۷ با STARTTLS
    auth: { user: cfg.user, pass: cfg.pass },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  });
  try {
    await transport.sendMail({ from: cfg.from, to: msg.to, subject: msg.subject, text: msg.text });
  } catch (e) {
    // پیام خطا ممکن است جزئیات حساب داشته باشد؛ فقط کد و خلاصهٔ کوتاه برمی‌گردد
    const code = (e as { code?: string }).code;
    throw new MailError(code === "EAUTH" ? "ورود به SMTP رد شد (نام کاربری یا app password را بررسی کنید)" : `ارسال ناموفق بود${code ? ` (${code})` : ""}`);
  } finally {
    transport.close();
  }
}
