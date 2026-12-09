import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import type { AppDeps } from "../context";

vi.mock("../routes/settings", () => ({
  readSecret: vi.fn(async () => "key"),
  readSetting: vi.fn(async (_db, key: string) => {
    if (key === "discovery.webSearchProvider") return "serper";
    return "";
  }),
}));

vi.mock("./search-usage", () => ({ recordSearch: vi.fn(async () => undefined) }));

const hubMock = vi.hoisted(() => ({
  markDispatched: vi.fn(async () => true),
  assertPaid: vi.fn(async () => ({
    key: "provider|k",
    reserveUsd: 0.001,
    ledger: true,
    acquire: { leaseToken: "t", owner: true },
  })),
}));

vi.mock("./paid-budget-hub", () => ({
  assertPaidWebSearchAllowed: hubMock.assertPaid,
  loadPaidBudgetPolicy: vi.fn(async () => ({})),
  isBudgetReserveOwner: () => true,
  reserveAcquireReplay: () => false,
  waitForBudgetReservationComplete: vi.fn(),
  markBudgetReservationProviderDispatched: hubMock.markDispatched,
  finalizeBudgetReservation: vi.fn(),
  releaseBudgetReservation: vi.fn(),
}));

import { rawWebSearch } from "./websearch";
describe("rawWebSearch 5xx after dispatch", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("err", { status: 502 })));
    hubMock.markDispatched.mockClear();
    hubMock.assertPaid.mockClear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("does not acquire a second reservation key after provider dispatch", async () => {
    const deps = { db: {} } as AppDeps;
    await expect(rawWebSearch(deps, "q", undefined, { jobId: 1 })).rejects.toThrow();
    expect(hubMock.markDispatched).toHaveBeenCalledTimes(1);
    expect(hubMock.assertPaid.mock.calls.length).toBe(1);
    const args = hubMock.assertPaid.mock.calls[0] as unknown as [{}, { idempotencyKey: string }] | undefined;
    const key = args?.[1]?.idempotencyKey ?? "";
    expect(key).not.toContain("|retry");
  });
});