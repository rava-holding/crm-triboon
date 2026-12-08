import { describe, expect, it } from "vitest";
import {
  assertPaidAiCallAllowed,
  assertPaidReachSearchAllowed,
  assertPaidWebSearchAllowed,
  beginPaidAiCall,
  buildAiCallIdempotencyKey,
  isDiscoveryJobBudgetError,
  paidAiMarginalUsdFloor,
  paidBudgetDiagnostics,
} from "./paid-budget-hub";
import { OPENROUTER_WEB_PLUGIN_USD_FLOOR } from "@triboon/shared";

describe("paid-budget-hub exports", () => {
  it("exposes gate functions", () => {
    expect(typeof assertPaidWebSearchAllowed).toBe("function");
    expect(typeof assertPaidAiCallAllowed).toBe("function");
    expect(typeof beginPaidAiCall).toBe("function");
    expect(typeof buildAiCallIdempotencyKey).toBe("function");
    expect(typeof paidBudgetDiagnostics).toBe("function");
    expect(typeof assertPaidReachSearchAllowed).toBe("function");
  });
});

describe("job budget cap helpers", () => {
  it("paidAiMarginalUsdFloor scales web plugin results", () => {
    expect(paidAiMarginalUsdFloor(0)).toBe(0.000002);
    expect(paidAiMarginalUsdFloor(8)).toBe(OPENROUTER_WEB_PLUGIN_USD_FLOOR * 8);
  });

  it("isDiscoveryJobBudgetError recognizes job cap messages", () => {
    expect(isDiscoveryJobBudgetError("سقف بودجهٔ تأییدشدهٔ این کشف تمام شده است")).toBe(true);
    expect(isDiscoveryJobBudgetError("خطای دیگر")).toBe(false);
  });
});