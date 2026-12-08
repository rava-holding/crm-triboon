import { describe, expect, it } from "vitest";
import {
  enrichmentPaidPathAllowed,
  estimateSearchUsd,
  paidSearchBlockedWithoutTariff,
  parsePaidBudgetPolicy,
  parseUsdPerSearchCredit,
  searchTariffReady,
} from "./paid-budget-policy";

describe("paid-budget-policy", () => {
  it("parseUsdPerSearchCredit rejects zero and invalid", () => {
    expect(parseUsdPerSearchCredit(0)).toBeNull();
    expect(parseUsdPerSearchCredit("bad")).toBeNull();
    expect(parseUsdPerSearchCredit(0.002)).toBe(0.002);
  });

  it("estimateSearchUsd returns null without tariff", () => {
    const p = parsePaidBudgetPolicy({});
    expect(estimateSearchUsd(3, p)).toBeNull();
  });

  it("unknown tariff blocks paid search when ops enabled", () => {
    const p = parsePaidBudgetPolicy({ paidOperationsEnabled: true });
    expect(paidSearchBlockedWithoutTariff(p, 1)).toBe(true);
    expect(paidSearchBlockedWithoutTariff(parsePaidBudgetPolicy({ paidOperationsEnabled: false }), 1)).toBe(false);
  });

  it("enrichment paid path requires flag, admin and tariff", () => {
    const bare = parsePaidBudgetPolicy({});
    expect(enrichmentPaidPathAllowed(bare, false)).toBe(false);
    const withTariff = parsePaidBudgetPolicy({ paidOperationsEnabled: true, usdPerSearchCredit: 0.001 });
    expect(searchTariffReady(withTariff)).toBe(true);
    expect(enrichmentPaidPathAllowed(withTariff, false)).toBe(false);
    expect(enrichmentPaidPathAllowed(withTariff, true)).toBe(true);
  });
});