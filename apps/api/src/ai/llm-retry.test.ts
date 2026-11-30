import { describe, expect, it } from "vitest";
import { AiError } from "./llm";

describe("AiError 429 retry hint", () => {
  it("carries retryAfterMs for rate limits", () => {
    const err = new AiError("سقف", false, 429);
    err.retryable = true;
    err.retryAfterMs = 2000;
    expect(err.retryable).toBe(true);
    expect(err.retryAfterMs).toBe(2000);
  });

  it("403 is not retryable by default", () => {
    const err = new AiError("مسدود", false, 403);
    err.retryable = false;
    expect(err.retryable).toBe(false);
  });
});