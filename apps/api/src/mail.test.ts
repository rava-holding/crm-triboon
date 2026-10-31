import { describe, expect, it } from "vitest";
import { MailError, mailConfig, mailStatus, sendMail } from "./integrations/mail";

describe("mail", () => {
  it("بدون SMTP_PASS خاموش است", () => {
    expect(mailConfig({ SMTP_HOST: "smtp.x.com", SMTP_USER: "a@x.com" })).toBeNull();
    expect(mailStatus({})).toEqual({ configured: false, host: null, from: null });
  });

  it("پورت و فرستنده پیش‌فرض دارند و رمز در وضعیت نمی‌آید", () => {
    const env = { SMTP_HOST: "smtp.x.com", SMTP_USER: "a@x.com", SMTP_PASS: "secret" };
    expect(mailConfig(env)).toMatchObject({ port: 587, from: "a@x.com" });
    expect(JSON.stringify(mailStatus(env))).not.toContain("secret");
    expect(mailConfig({ ...env, SMTP_PORT: "abc", SMTP_FROM: "b@x.com" })).toMatchObject({ port: 587, from: "b@x.com" });
  });

  it("ارسال بدون پیکربندی خطای فارسی می‌دهد", async () => {
    await expect(sendMail({ to: "t@x.com", subject: "s", text: "t" }, {})).rejects.toBeInstanceOf(MailError);
  });
});
