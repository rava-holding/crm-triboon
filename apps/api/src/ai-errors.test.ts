import { describe, expect, it } from "vitest";
import { friendlyAiError } from "./ai/llm";

describe("friendlyAiError", () => {
  it("explains a region/security block with the model name and what to do", () => {
    const m = friendlyAiError(403, "google/gemini-2.5-flash", 'Access denied by security policy');
    expect(m).toContain("«google/gemini-2.5-flash»");
    expect(m).toContain("از این سرور در دسترس نیست");
    expect(m).toContain("مدل دیگری انتخاب کنید");
    expect(m).toContain("Access denied by security policy"); // متن فنی ته پیام می‌ماند
  });

  it("maps the common statuses to actionable Persian messages", () => {
    expect(friendlyAiError(401, "m/x", "")).toContain("کلید OpenRouter معتبر نیست");
    expect(friendlyAiError(402, "m/x", "")).toContain("اعتبار حساب");
    expect(friendlyAiError(404, "m/x", "")).toContain("پیدا نشد");
    expect(friendlyAiError(429, "m/x", "")).toContain("سقف");
    expect(friendlyAiError(500, "m/x", "boom")).toBe("خطای سرویس هوش مصنوعی 500 برای مدل «m/x» (boom)");
  });
});
