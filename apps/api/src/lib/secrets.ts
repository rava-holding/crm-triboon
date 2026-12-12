import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * رمزنگاری اسرار تنظیمات (کلید OpenRouter، توکن CRM) با AES-256-GCM.
 * کلید اصلی از APP_SECRET_KEY (۳۲ بایت base64) می‌آید و هرگز در DB نیست.
 * قالب خروجی: v1:iv:tag:ciphertext (هر سه base64)
 */
export function parseMasterKey(b64: string): Buffer {
  const key = Buffer.from(b64, "base64");
  if (key.length !== 32) throw new Error("APP_SECRET_KEY باید ۳۲ بایت base64 باشد (openssl rand -base64 32).");
  return key;
}

export function encryptSecret(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), ct.toString("base64")].join(":");
}

export function decryptSecret(payload: string, key: Buffer): string {
  const r = tryDecryptPayload(payload, key);
  if (!r.ok) throw new Error(r.reason === "stale" ? "Unable to authenticate data" : "قالب secret نامعتبر است");
  return r.plain;
}

/** رمزگشایی بدون پرتاب؛ stale یعنی ciphertext با APP_SECRET_KEY فعلی باز نمی‌شود. */
export function tryDecryptPayload(payload: string | null | undefined, key: Buffer): { ok: true; plain: string } | { ok: false; reason: "missing" | "format" | "stale" } {
  if (!payload) return { ok: false, reason: "missing" };
  const [v, ivB64, tagB64, ctB64] = payload.split(":");
  if (v !== "v1" || !ivB64 || !tagB64 || ctB64 === undefined) return { ok: false, reason: "format" };
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    const plain = Buffer.concat([decipher.update(Buffer.from(ctB64, "base64")), decipher.final()]).toString("utf8");
    return { ok: true, plain };
  } catch {
    return { ok: false, reason: "stale" };
  }
}
