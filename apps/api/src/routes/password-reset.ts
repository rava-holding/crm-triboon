import { createHash, randomBytes } from "node:crypto";
import { Hono } from "hono";
import { and, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import { passwordResets, users } from "../db/schema";
import { parseBody, type AppDeps, type AppEnv } from "../context";
import { audit } from "../lib/audit";
import { hashPassword, MIN_PASSWORD_LENGTH } from "../lib/password";
import { deleteUserSessions } from "../auth/session";
import { createLoginLimiter } from "../auth/rateLimit";
import { MailError, mailConfig, sendMail } from "../integrations/mail";

export const RESET_TTL_MS = 60 * 60_000;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

const ForgotBody = z.object({ email: z.string().trim().toLowerCase().min(1, "ایمیل را وارد کنید").max(200) });
const ResetBody = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(MIN_PASSWORD_LENGTH, `رمز عبور حداقل ${MIN_PASSWORD_LENGTH} کاراکتر`).max(200),
});

/** آدرس عمومی از env می‌آید، نه از هدر Host (جلوگیری از جعل لینک بازیابی). */
const baseUrl = () => (process.env.APP_BASE_URL ?? "").replace(/\/+$/, "");

/** توکن یک‌بارمصرف تعیین رمز می‌سازد (قبلی‌های استفاده‌نشده باطل می‌شوند) و آدرس کامل لینک را برمی‌گرداند. */
export async function issueResetLink(db: AppDeps["db"], userId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.delete(passwordResets).where(and(eq(passwordResets.userId, userId), isNull(passwordResets.usedAt)));
  await db.insert(passwordResets).values({ id: hashToken(token), userId, expiresAt: new Date(Date.now() + RESET_TTL_MS) });
  return `${baseUrl()}/reset-password?token=${token}`;
}

/** لینک تعیین رمز را برای کاربر تازه یا فراموش‌کرده ایمیل می‌کند؛ بدون SMTP یا آدرس عمومی false برمی‌گرداند. */
export async function sendPasswordLink(db: AppDeps["db"], user: { id: string; name: string; email: string }, kind: "invite" | "reset", send: typeof sendMail = sendMail): Promise<boolean> {
  if (!mailConfig() || !baseUrl()) return false;
  const link = await issueResetLink(db, user.id);
  await send({
    to: user.email,
    subject: kind === "invite" ? "دعوت به CRM تریبون: تعیین رمز عبور" : "بازیابی رمز عبور CRM تریبون",
    text: `سلام ${user.name}،\n\n` + (kind === "invite" ? "برای شما حساب CRM تریبون ساخته شد. " : "") +
      `برای تعیین رمز عبور روی لینک زیر بزنید (تا ۶۰ دقیقه معتبر است و فقط یک‌بار کار می‌کند):\n\n${link}\n\n` +
      `اگر انتظار این ایمیل را نداشتید، نادیده‌اش بگیرید.\n`,
  });
  return true;
}

/**
 * بازیابی رمز با لینک ایمیلی. «فراموشی» همیشه یک پاسخ یکسان می‌دهد تا وجود یا نبود ایمیل لو نرود،
 * و به ازای هر ایمیل و کل سامانه محدود است.
 */
export function passwordResetRoutes(deps: AppDeps, opts: { send?: typeof sendMail } = {}) {
  const { db } = deps;
  const send = opts.send ?? sendMail;
  const perEmail = createLoginLimiter({ maxFailures: 3, windowMs: 60 * 60_000 });
  const global = createLoginLimiter({ maxFailures: 60, windowMs: 60 * 60_000 });
  const GENERIC = { ok: true, message: "اگر این ایمیل در سامانه ثبت باشد، لینک بازیابی رمز برایش ارسال می‌شود." };

  return new Hono<AppEnv>()
    .post("/forgot", async (c) => {
      const { email } = await parseBody(c, ForgotBody);
      if (perEmail.isBlocked(email) || global.isBlocked("*")) return c.json(GENERIC);
      perEmail.recordFailure(email);
      global.recordFailure("*");

      const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (!user || !user.isActive) return c.json(GENERIC);
      if (!mailConfig() || !baseUrl()) {
        console.error("بازیابی رمز: SMTP یا APP_BASE_URL تنظیم نشده است");
        return c.json(GENERIC);
      }

      const token = randomBytes(32).toString("base64url");
      await db.delete(passwordResets).where(and(eq(passwordResets.userId, user.id), isNull(passwordResets.usedAt)));
      await db.insert(passwordResets).values({ id: hashToken(token), userId: user.id, expiresAt: new Date(Date.now() + RESET_TTL_MS) });
      await audit(db, { actorId: user.id, action: "reset-requested", entity: "user", entityId: user.id });

      // ارسال بدون انتظار تا زمان پاسخ برای ایمیل موجود و ناموجود یکسان بماند
      void send({
        to: email,
        subject: "بازیابی رمز عبور CRM تریبون",
        text:
          `سلام ${user.name}،\n\n` +
          `برای تعیین رمز عبور جدید روی لینک زیر بزنید (تا ۶۰ دقیقه معتبر است و فقط یک‌بار کار می‌کند):\n\n` +
          `${baseUrl()}/reset-password?token=${token}\n\n` +
          `اگر شما این درخواست را نداده‌اید، این ایمیل را نادیده بگیرید؛ رمز شما تغییری نمی‌کند.\n`,
      }).catch((e) => console.error("ارسال ایمیل بازیابی ناموفق:", e instanceof MailError ? e.message : e));
      return c.json(GENERIC);
    })
    .post("/reset", async (c) => {
      const { token, password } = await parseBody(c, ResetBody);
      const id = hashToken(token);
      const [row] = await db.select().from(passwordResets)
        .where(and(eq(passwordResets.id, id), isNull(passwordResets.usedAt), gt(passwordResets.expiresAt, new Date())));
      const [user] = row ? await db.select().from(users).where(eq(users.id, row.userId)) : [];
      if (!row || !user?.isActive) {
        return c.json({ error: "لینک بازیابی نامعتبر است یا منقضی شده؛ دوباره درخواست دهید." }, 400);
      }

      // یک‌بار مصرف: شرط usedAt IS NULL در همین UPDATE جلوی دو درخواست هم‌زمان را می‌گیرد
      const [claimed] = await db.update(passwordResets).set({ usedAt: new Date() })
        .where(and(eq(passwordResets.id, id), isNull(passwordResets.usedAt))).returning({ id: passwordResets.id });
      if (!claimed) return c.json({ error: "لینک بازیابی نامعتبر است یا منقضی شده؛ دوباره درخواست دهید." }, 400);

      await db.update(users).set({ passwordHash: await hashPassword(password), updatedAt: new Date() }).where(eq(users.id, user.id));
      await deleteUserSessions(db, user.id);
      await audit(db, { actorId: user.id, action: "reset-completed", entity: "user", entityId: user.id });
      return c.json({ ok: true, message: "رمز عبور تغییر کرد؛ با رمز جدید وارد شوید." });
    });
}
