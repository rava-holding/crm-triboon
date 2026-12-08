import { describe, expect, it } from "vitest";
import { shouldShowCrmTriboonPending } from "./crm-pending-ui";

describe("crm-pending-ui", () => {
  it("shows pending when purchase unknown or integration off", () => {
    expect(shouldShowCrmTriboonPending(undefined)).toBe(true);
    expect(
      shouldShowCrmTriboonPending({
        status: "unknown",
        purchaseCount: null,
        totalAmountRials: null,
        lastPurchaseAt: null,
        serviceTypes: [],
        purchaseContinuity: null,
        customerStatus: null,
        cooperationHistory: null,
        integrationStatus: "integration_disabled",
      }),
    ).toBe(true);
    expect(
      shouldShowCrmTriboonPending({
        status: "none",
        purchaseCount: 0,
        totalAmountRials: null,
        lastPurchaseAt: null,
        serviceTypes: [],
        purchaseContinuity: null,
        customerStatus: null,
        cooperationHistory: null,
        integrationStatus: "no_purchases_confirmed",
      }),
    ).toBe(false);
  });
});