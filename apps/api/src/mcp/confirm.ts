import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * توکن تأیید برای ابزارهای پرریسک: امضاشده (HMAC) و متصل به کاربر، ابزار و hash آرگومان‌ها؛ ۱۰ دقیقه اعتبار و یک‌بار مصرف.
 * بدون ذخیره در DB؛ استفادهٔ دوباره در همان فرایند با فهرست مصرف‌شده‌ها رد می‌شود.
 */
const TTL_MS = 10 * 60_000;
const used = new Map<string, number>();

export const stableStringify = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));

export const argsDigest = (args: Record<string, unknown>) => {
  const { confirm_token: _omit, ...rest } = args;
  return createHmac("sha256", "args").update(stableStringify(rest)).digest("hex");
};

export function signConfirm(key: Buffer, p: { uid: string; tool: string; digest: string }): string {
  const payload = Buffer.from(JSON.stringify({ ...p, exp: Date.now() + TTL_MS, n: randomBytes(8).toString("hex") })).toString("base64url");
  return `${payload}.${createHmac("sha256", key).update(payload).digest("base64url")}`;
}

export function verifyConfirm(key: Buffer, token: string, expect: { uid: string; tool: string; digest: string }): "ok" | "invalid" | "expired" | "used" {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return "invalid";
  const good = createHmac("sha256", key).update(payload).digest("base64url");
  if (sig.length !== good.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return "invalid";
  let p: { uid: string; tool: string; digest: string; exp: number; n: string };
  try { p = JSON.parse(Buffer.from(payload, "base64url").toString()); } catch { return "invalid"; }
  if (p.uid !== expect.uid || p.tool !== expect.tool || p.digest !== expect.digest) return "invalid";
  if (p.exp < Date.now()) return "expired";
  for (const [k, exp] of used) if (exp < Date.now()) used.delete(k);
  if (used.has(p.n)) return "used";
  used.set(p.n, p.exp);
  return "ok";
}
