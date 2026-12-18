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

const hub = vi.hoisted(() => ({
  finalize: vi.fn(async () => true),
  release: vi.fn(async () => true),
  annotate: vi.fn(async () => true),
  markDispatched: vi.fn(async () => true),
  assertPaid: vi.fn(async () => ({
    key: "provider|serper|hl=fa|gl=ir|num=10|discovery|p1|q",
    reserveUsd: 0.001,
    ledger: true,
    acquire: { kind: "owner", leaseToken: "lease-1" },
  })),
}));

vi.mock("./paid-budget-hub", () => ({
  assertPaidWebSearchAllowed: hub.assertPaid,
  loadPaidBudgetPolicy: vi.fn(async () => ({})),
  isBudgetReserveOwner: (r: { kind: string }) => r.kind === "owner",
  reserveAcquireReplay: () => false,
  waitForBudgetReservationComplete: vi.fn(),
  markBudgetReservationProviderDispatched: hub.markDispatched,
  finalizeBudgetReservation: hub.finalize,
  releaseBudgetReservation: hub.release,
  annotateBudgetReservationReconciliation: hub.annotate,
}));

import { rawWebSearch } from "./websearch";

describe("rawWebSearch billing settlement", () => {
  beforeEach(() => {
    hub.assertPaid.mockClear();
    hub.finalize.mockClear();
    hub.release.mockClear();
    hub.annotate.mockClear();
    hub.markDispatched.mockClear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each(["discovery", "discovery_backlink"] as const)("deduplicates %s within a job and isolates new runs", async purpose => {
    const fetch = vi.fn(async () => Response.json({ organic: [] }));
    vi.stubGlobal("fetch", fetch);
    const deps = { db: {} } as AppDeps;
    const searchDedupe = new Map();
    for (const jobId of [9, 9, 10]) {
      await rawWebSearch(deps, "q", undefined, { jobId, purpose, searchDedupe });
    }
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(hub.assertPaid).toHaveBeenNthCalledWith(1, deps, expect.objectContaining({ idempotencyKey: expect.stringContaining("|job=9|p1|q") }));
    expect(hub.assertPaid).toHaveBeenNthCalledWith(2, deps, expect.objectContaining({ idempotencyKey: expect.stringContaining("|job=10|p1|q") }));
  });

  it("HTTP 400 after dispatch finalizes zero without retry reservation", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ message: "bad" }), { status: 400 })));
    const deps = { db: {} } as AppDeps;
    await expect(rawWebSearch(deps, "q", undefined, { jobId: 9, purpose: "discovery" })).rejects.toThrow();
    expect(hub.finalize).toHaveBeenCalledWith(deps, expect.any(String), 0, "lease-1", expect.objectContaining({ billable: false }));
    expect(hub.release).not.toHaveBeenCalled();
    expect(hub.assertPaid).toHaveBeenCalledTimes(1);
  });

  it("HTTP 502 after dispatch bills and allows single retry key", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("err", { status: 502 })));
    const deps = { db: {} } as AppDeps;
    await expect(rawWebSearch(deps, "q", undefined, { jobId: 9, purpose: "discovery_backlink" })).rejects.toThrow();
    expect(hub.finalize).toHaveBeenCalledWith(deps, expect.any(String), 0.001, "lease-1", expect.objectContaining({ billable: true }));
    expect(hub.assertPaid.mock.calls.length).toBe(2);
    const second = hub.assertPaid.mock.calls[1] as unknown as [{}, { idempotencyKey?: string }] | undefined;
    const retryKey = second?.[1]?.idempotencyKey ?? "";
    expect(retryKey).toContain("|retry");
  });

  it("HTTP 429 after dispatch holds reconciliation", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("rl", { status: 429 })));
    const deps = { db: {} } as AppDeps;
    await expect(rawWebSearch(deps, "q", undefined, { jobId: 9, purpose: "discovery" })).rejects.toThrow();
    expect(hub.annotate).toHaveBeenCalled();
    expect(hub.finalize).not.toHaveBeenCalled();
  });

  it("failure before dispatch releases reservation", async () => {
    vi.mocked((await import("../routes/settings")).readSecret).mockResolvedValueOnce("");
    const deps = { db: {} } as AppDeps;
    await expect(rawWebSearch(deps, "q", undefined, { jobId: 9 })).rejects.toThrow();
    expect(hub.release).toHaveBeenCalled();
    expect(hub.markDispatched).not.toHaveBeenCalled();
  });
});