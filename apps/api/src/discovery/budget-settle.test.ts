import { describe, expect, it } from "vitest";
import { assertBudgetRoom } from "./candidate-enrichment/paid-approval";

describe("assertBudgetRoom wave 3", () => {
  it("usd null برای dispatch ممنوع است", () => {
    expect(() => assertBudgetRoom(
      { v: 1, userId: "u", candidateId: 1, requestId: 1, sections: ["google_visibility"], planDigest: "d", maxUsd: 1, maxRequests: 5, issuedAt: 0, exp: 9e15 },
      { usd: 0, requests: 0 },
      { usd: null, requests: 1 },
    )).toThrow();
  });
});