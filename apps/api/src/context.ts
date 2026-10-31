import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import type { Role } from "@triboon/shared";
import type { Db } from "./db/client";

export interface AppDeps {
  db: Db;
  /** کلید اصلی رمزنگاری اسرار (APP_SECRET_KEY) */
  secretKey: Buffer;
  secureCookies: boolean;
}

export interface SessionUser {
  id: string;
  username: string;
  name: string;
  role: Role;
  organizationId: number | null;
  /** فقط وقتی نشست از پنل توسعه‌دهنده است: مدیر واقعی پشت این نشست. */
  impersonator?: { id: string; name: string };
}

export type AppEnv = { Variables: { user: SessionUser; /** اگر با توکن شخصی آمده باشد */ token?: { id: number; scope: "read" | "write" } } };

/** پاسخ خطا با بدنهٔ `{ error, fields? }` که فرانت مستقیم نشان می‌دهد. */
export function fail(status: 400 | 401 | 403 | 404 | 409 | 415 | 429, error: string, fields?: Record<string, string>): never {
  throw new HTTPException(status, { res: Response.json({ error, fields }, { status }) });
}

/** پیام‌های پیش‌فرض انگلیسی zod را فارسی می‌کند (پیام‌های فارسی خودمان دست‌نخورده می‌مانند). */
function faIssue(issue: { code: string; message: string }): string {
  if (!/^[A-Za-z]/.test(issue.message)) return issue.message;
  switch (issue.code) {
    case "invalid_type": return /received undefined/.test(issue.message) ? "این فیلد الزامی است" : "نوع مقدار نامعتبر است";
    case "invalid_value": return "گزینهٔ انتخاب‌شده معتبر نیست";
    case "too_small": return "مقدار کوچک‌تر از حد مجاز است";
    case "too_big": return "مقدار بزرگ‌تر از حد مجاز است";
    case "invalid_format": return "قالب مقدار نامعتبر است";
    default: return "مقدار نامعتبر است";
  }
}

/** بدنهٔ JSON را با zod می‌خواند؛ فقط application/json پذیرفته می‌شود (بخشی از دفاع CSRF). */
export async function parseBody<S extends z.ZodType>(c: Context, schema: S): Promise<z.infer<S>> {
  if (!c.req.header("content-type")?.toLowerCase().startsWith("application/json")) {
    fail(415, "قالب درخواست باید JSON باشد");
  }
  const raw = await c.req.json().catch(() => fail(400, "بدنهٔ درخواست نامعتبر است"));
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const k = issue.path.join(".") || "_";
      fields[k] ??= faIssue(issue);
    }
    fail(400, "ورودی نامعتبر است", fields);
  }
  return parsed.data;
}
