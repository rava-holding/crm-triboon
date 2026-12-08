import { describe, expect, it, vi, beforeEach } from "vitest";
import { parsePaidBudgetPolicy } from "@triboon/shared";
import type { AppDeps } from "../context";

vi.mock("./paid-budget-hub", async (orig) => {
  const actual = await orig<typeof import("./paid-budget-hub")>();
  return {
    ...actual,
    loadPaidBudgetPolicy: vi.fn(async () => parsePaidBudgetPolicy({ paidOperationsEnabled: false, usdPerSearchCredit: null })),
    assertPaidReachSearchAllowed: vi.fn(async () => undefined),
    reserveBudgetReservation: vi.fn(),
    finalizeBudgetReservation: vi.fn(),
  };
});

vi.mock("../integrations/reach", () => ({
  reachSearch: vi.fn(async () => [{ title: "t", url: "https://shop.example.ir/", text: "x" }]),
}));

vi.mock("./search-usage", () => ({
  recordSearch: vi.fn(async () => undefined),
}));

vi.mock("../routes/settings", () => ({
  readSetting: vi.fn(async (_db: unknown, key: string) => (key === "reach.enabled" ? true : null)),
}));

describe("reachSearchGated", () => {
  beforeEach(async () => {
    const hub = await import("./paid-budget-hub");
    vi.mocked(hub.reserveBudgetReservation).mockClear();
    const { clearReachGatedCache } = await import("./reach-gated");
    clearReachGatedCache();
  });

  it("skips dollar ledger when tariff and paid ops are off (agent MCP)", async () => {
    const { reachSearchGated } = await import("./reach-gated");
    const hub = await import("./paid-budget-hub");
    const items = await reachSearchGated({ db: {} } as AppDeps, "میکروفون", 3);
    expect(items).toHaveLength(1);
    expect(hub.reserveBudgetReservation).not.toHaveBeenCalled();
  });
});