import { describe, expect, it } from "vitest";
import { classifySearchFailure } from "./search-error";

describe("classifySearchFailure", () => {
  it("classifies rate limit and timeout", () => {
    expect(classifySearchFailure(new Error("Serper 429: Too Many Requests")).kind).toBe("rate_limit");
    expect(classifySearchFailure(new Error("timeout")).kind).toBe("timeout");
    expect(classifySearchFailure(new Error("سقف اعتبار جست‌وجوی وب")).kind).toBe("quota");
  });

  it("classifies http and parsing", () => {
    expect(classifySearchFailure(new Error("Serper 500"), 500).kind).toBe("http_error");
    expect(classifySearchFailure(new Error("پاسخ JSON نامعتبر")).kind).toBe("parsing_error");
  });
});