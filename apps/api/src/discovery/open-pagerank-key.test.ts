import { beforeEach, describe, expect, it, vi } from "vitest";

const { begin, mark, finalize, release } = vi.hoisted(() => ({
  begin: vi.fn(),
  mark: vi.fn(),
  finalize: vi.fn(async () => undefined),
  release: vi.fn(async () => undefined),
}));

vi.mock("../routes/settings", () => ({
  readSecret: vi.fn(),
}));

vi.mock("./paid-budget-hub", async () => {
  const actual = await vi.importActual<typeof import("./paid-budget-hub")>("./paid-budget-hub");
  return {
    ...actual,
    beginPaidOpenPageRank: begin,
    markBudgetReservationProviderDispatched: mark,
  };
});

import { readSecret } from "../routes/settings";
import { openPageRankGated, testOpenPageRankConnection } from "./open-pagerank-gated";

const deps = { db: {}, secretKey: new Uint8Array(32) } as never;
const SECRET = "opr-secret-value";

function ownerLease(over: Record<string, unknown> = {}) {
  return {
    idempotencyKey: "k",
    leaseToken: "lease",
    reservedUsd: 0.0001,
    owner: true,
    replay: false,
    inProgressDuplicate: false,
    completedDuplicate: false,
    cachedResult: null,
    ledger: true,
    finalize,
    release,
    ...over,
  };
}

beforeEach(() => {
  begin.mockReset();
  mark.mockReset();
  finalize.mockClear();
  release.mockClear();
  vi.mocked(readSecret).mockReset();
  vi.unstubAllGlobals();
  begin.mockResolvedValue(ownerLease());
  mark.mockResolvedValue(true);
});

describe("OpenPageRank key", () => {
  it("does not call the provider when the key is missing", async () => {
    vi.mocked(readSecret).mockResolvedValue(null);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect((await openPageRankGated(deps, ["shop.example"])).size).toBe(0);
    const probe = await testOpenPageRankConnection(deps);
    expect(probe).toEqual({ ok: false, configured: false, message: "کلید OpenPageRank تنظیم نشده است" });
    expect(begin).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sends the stored key through the budget lease and hides it from the test result", async () => {
    vi.mocked(readSecret).mockResolvedValue(SECRET);
    vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
      const href = typeof input === "string" ? input : input.href;
      expect(href).toContain("openpagerank.keywordseverywhere.com");
      expect(href).not.toContain(SECRET);
      expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${SECRET}`);
      return Response.json({ results: [{ domain: "shop.example", found: true, open_page_rank: 2.5 }] });
    });
    const scores = await openPageRankGated(deps, ["Shop.example"]);
    expect(scores.get("shop.example")).toBe(2.5);
    expect(begin).toHaveBeenCalledOnce();
    expect(mark).toHaveBeenCalledWith(deps, "k", "lease");
    expect(finalize).toHaveBeenCalledWith(0.0001, { v: 1, scores: { "shop.example": 2.5 } });
    expect(JSON.stringify(finalize.mock.calls)).not.toContain(SECRET);

    begin.mockClear();
    const result = await testOpenPageRankConnection(deps);
    expect(result).toEqual({ ok: true, configured: true, message: "اتصال OpenPageRank برقرار است" });
    expect(JSON.stringify(result)).not.toContain(SECRET);
    expect(begin.mock.calls[0]?.[1]).toMatchObject({ domains: ["example.com"], jobId: null });
    expect(begin.mock.calls[0]?.[1].idempotencyKey).toMatch(/^opr-conn\|/);
  });

  it("reports a rejected key without leaving the budget path", async () => {
    vi.mocked(readSecret).mockResolvedValue(SECRET);
    vi.stubGlobal("fetch", async () => new Response("no", { status: 401 }));
    const result = await testOpenPageRankConnection(deps);
    expect(result.ok).toBe(false);
    expect(result.configured).toBe(true);
    expect(result.message).toBe("کلید پذیرفته نشد");
    expect(JSON.stringify(result)).not.toContain(SECRET);
    expect(begin).toHaveBeenCalledOnce();
    expect(mark).toHaveBeenCalledOnce();
    expect(finalize).toHaveBeenCalledOnce();
    expect(finalize).toHaveBeenCalledWith(0.0001, { v: 1, httpStatus: 401, scores: {} });
  });
});
