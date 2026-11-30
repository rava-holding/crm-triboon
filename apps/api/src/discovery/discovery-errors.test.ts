import { describe, expect, it } from "vitest";
import { AiError } from "../ai/llm";
import { discoveryUserMessage } from "./discovery-errors";

describe("discoveryUserMessage", () => {
  it("persian messages for ai errors", () => {
    expect(discoveryUserMessage(new AiError("x", false, 403))).toMatch(/دسترسی/);
    expect(discoveryUserMessage(new AiError("x", true, 429))).toMatch(/شلوغ/);
    expect(discoveryUserMessage(new AiError("بدون وب‌سرچ برای مدل", false))).toMatch(/جست‌وجوی گوگل/);
  });

  it("deadline, partial save, and cancel", () => {
    expect(discoveryUserMessage(new Error("زمان کشف تمام شد (بیش از ۸ دقیقه)"))).toMatch(/۸ دقیقه/);
    expect(discoveryUserMessage(new Error("x"), { partialSaved: true })).toMatch(/اجرای جزئی|کامل نشد/);
    expect(discoveryUserMessage(new Error("کشف لغو شد"), { cancelled: true })).toBe("کشف لغو شد.");
  });

  it("keeps generic message for unknown internal errors", () => {
    const m = discoveryUserMessage(new Error("TypeError: Cannot read properties of undefined"));
    expect(m).toMatch(/خطا متوقف شد|گزارش/);
    expect(m).not.toContain("undefined");
  });
});