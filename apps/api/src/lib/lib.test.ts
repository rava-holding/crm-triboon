import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./password";
import { decryptSecret, encryptSecret, parseMasterKey } from "./secrets";
import { createLoginLimiter } from "../auth/rateLimit";

describe("password", () => {
  it("verifies the right password only", async () => {
    const h = await hashPassword("s3cret-pass");
    expect(h.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("s3cret-pass", h)).toBe(true);
    expect(await verifyPassword("wrong-pass", h)).toBe(false);
    expect(await verifyPassword("x", "garbage")).toBe(false);
  });
});

describe("secrets", () => {
  const key = randomBytes(32);

  it("round-trips and never contains the plaintext", () => {
    const ct = encryptSecret("sk-or-v1-abc", key);
    expect(ct).not.toContain("sk-or-v1-abc");
    expect(decryptSecret(ct, key)).toBe("sk-or-v1-abc");
    expect(encryptSecret("sk-or-v1-abc", key)).not.toBe(ct); // IV تصادفی
  });

  it("rejects tampering and wrong keys", () => {
    const ct = encryptSecret("value", key);
    const parts = ct.split(":");
    parts[3] = Buffer.from("other").toString("base64");
    expect(() => decryptSecret(parts.join(":"), key)).toThrow();
    expect(() => decryptSecret(ct, randomBytes(32))).toThrow();
  });

  it("validates master key length", () => {
    expect(() => parseMasterKey(Buffer.alloc(16).toString("base64"))).toThrow();
    expect(parseMasterKey(key.toString("base64")).length).toBe(32);
  });
});

describe("login limiter", () => {
  it("blocks after max failures and resets on success", () => {
    const l = createLoginLimiter({ maxFailures: 3, windowMs: 60_000 });
    for (let i = 0; i < 3; i++) l.recordFailure("hadi");
    expect(l.isBlocked("hadi")).toBe(true);
    expect(l.isBlocked("kousha")).toBe(false);
    l.reset("hadi");
    expect(l.isBlocked("hadi")).toBe(false);
  });
});
