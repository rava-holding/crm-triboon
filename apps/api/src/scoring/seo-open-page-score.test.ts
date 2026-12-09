import { describe, expect, it, vi, beforeEach } from "vitest";
import { recordOpenPageScoreRequest, resetOpenPageScoreRateLimit } from "../integrations/open-page-score-rate-limit";
import { resetOpenPageScoreServiceState, refreshOpenPageScoreForDomain } from "./seo-open-page-score-service";
import * as client from "../integrations/open-page-score-client";

vi.mock("../routes/settings", () => ({
  readSetting: vi.fn(async (_db, key: string) => (key === "seo.openPageScoreEnabled" ? true : null)),
}));

const store = new Map<string, unknown>();

function mockDb() {
  return {
    select: () => ({
      from: () => ({
        where: (cond: unknown) => ({
          limit: async (n: number) => {
            void cond;
            void n;
            return [];
          },
        }),
      }),
    }),
    insert: () => ({
      values: (v: { domain: string; payload: unknown }) => ({
        onConflictDoUpdate: async () => { store.set(v.domain, v.payload); },
      }),
    }),
  } as never;
}

describe("refreshOpenPageScoreForDomain", () => {
  beforeEach(() => {
    store.clear();
    resetOpenPageScoreRateLimit();
    resetOpenPageScoreServiceState();
    vi.restoreAllMocks();
  });

  it("returns not_found without links on 404 rank", async () => {
    vi.spyOn(client, "fetchOpsRank").mockResolvedValue({ ok: true, kind: "not_found" });
    const links = vi.spyOn(client, "fetchOpsLinks");
    const hist = vi.spyOn(client, "fetchOpsHistory");
    const field = await refreshOpenPageScoreForDomain({ db: mockDb() } as unknown as import("../context").AppDeps, "ghost.invalid", {
      fetchImpl: async () => new Response("{}"),
    });
    expect(field.value?.status).toBe("not_found");
    expect(links).not.toHaveBeenCalled();
    expect(hist).not.toHaveBeenCalled();
  });

  it("calls rank links history on success", async () => {
    vi.spyOn(client, "fetchOpsRank").mockResolvedValue({
      ok: true,
      kind: "ok",
      data: {
        domain: "shop.ir",
        match: "exact",
        release: "cc-main-2026",
        openpage_score: 40,
        pagerank_score: 38,
        crawl_priority: 41,
        domains_in: 10,
        domains_out: 2,
        in_latest: true,
        latest: { openpage_score: 41, pagerank_score: 39, crawl_priority: 42 },
        average: { releases: 4, of: 4, periods: ["2026-10"] },
      },
    });
    vi.spyOn(client, "fetchOpsLinks").mockResolvedValue({ ok: true, data: { total: 2, domains: [{ domain: "news.ir", openpage_score: 20, last_seen: "2026-10" }] } });
    vi.spyOn(client, "fetchOpsHistory").mockResolvedValue({ ok: true, data: { points: [{ period: "2026-10", present: true, domains_in: 10 }] } });
    const field = await refreshOpenPageScoreForDomain({ db: mockDb() } as unknown as import("../context").AppDeps, "shop.ir", { fetchImpl: async () => new Response("{}") });
    expect(field.value?.status).toBe("ok");
    expect(field.value?.aggregated.openpageScore).toBe(40);
    expect(field.value?.latest.openpageScore).toBe(41);
    expect(field.value?.referringDomains.samples[0]?.domain).toBe("news.ir");
  });

  it("preserves prior on transient 5xx", async () => {
    const prior = {
      status: "ok" as const,
      source: "openpagescore" as const,
      confidence: "inferred" as const,
      queryDomain: "shop.ir",
      matchedDomain: "shop.ir",
      domainMatch: "exact",
      datasetVersion: "old",
      fetchedAt: new Date(Date.now() - 86_400_000).toISOString(),
      latest: { release: "r", openpageScore: 1, pagerankScore: 1, crawlPriority: 1, domainsIn: 1, domainsOut: 0, inLatest: true },
      aggregated: { releases: 4, of: 4, periods: [], openpageScore: 1, pagerankScore: 1, crawlPriority: 1 },
      referringDomains: { total: 1, samples: [], irInSamples: 0 },
      history: [],
    };
    store.set("shop.ir", prior);
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [{ domain: "shop.ir", payload: prior }],
          }),
        }),
      }),
      insert: () => ({ values: () => ({ onConflictDoUpdate: async () => {} }) }),
    } as never;
    vi.spyOn(client, "fetchOpsRank").mockResolvedValue({ ok: false, status: 503, transient: true, reason: "خطای سرور (503)" });
    const field = await refreshOpenPageScoreForDomain({ db } as unknown as import("../context").AppDeps, "shop.ir", { refresh: true, fetchImpl: async () => new Response("{}") });
    expect(field.value?.datasetVersion).toBe("old");
    expect(field.note).toMatch(/حفظ شد/);
  });

  it("does not start the next OpenPageScore call after the minute cap", async () => {
    for (let i = 0; i < 9; i++) recordOpenPageScoreRequest();
    const rank = vi.spyOn(client, "fetchOpsRank").mockResolvedValue({
      ok: true,
      kind: "ok",
      data: {
        domain: "shop.ir", match: "exact", release: "cc", openpage_score: 10, pagerank_score: 10, crawl_priority: 10,
        domains_in: 1, domains_out: 0, in_latest: true, latest: { openpage_score: 10, pagerank_score: 10, crawl_priority: 10 },
        average: { releases: 1, of: 1, periods: ["2026-10"] },
      },
    });
    const links = vi.spyOn(client, "fetchOpsLinks");
    const field = await refreshOpenPageScoreForDomain({ db: mockDb() } as unknown as import("../context").AppDeps, "cap.ir", { fetchImpl: async () => new Response("{}") });
    expect(rank).toHaveBeenCalledTimes(1);
    expect(links).not.toHaveBeenCalled();
    expect(field.value).toBeNull();
    expect(field.note).toMatch(/محدودیت نرخ/);
  });

  it("dedupes concurrent inflight", async () => {
    let calls = 0;
    vi.spyOn(client, "fetchOpsRank").mockImplementation(async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 30));
      return { ok: true, kind: "not_found" };
    });
    const deps = { db: mockDb() } as unknown as import("../context").AppDeps;
    const [a, b] = await Promise.all([
      refreshOpenPageScoreForDomain(deps, "a.ir", { fetchImpl: async () => new Response("{}") }),
      refreshOpenPageScoreForDomain(deps, "a.ir", { fetchImpl: async () => new Response("{}") }),
    ]);
    expect(calls).toBe(1);
    expect(a.value?.status).toBe(b.value?.status);
  });
});

describe("discovery isolation", () => {
  it("runner does not import open page score service", async () => {
    const src = await import("node:fs/promises").then((fs) => fs.readFile(new URL("../discovery/runner.ts", import.meta.url), "utf8"));
    expect(src).not.toMatch(/from\s+["'][^"']*open-page-score[^"']*["']/);
    expect(src).not.toMatch(/refreshOpenPageScoreForDomain/);
  });
  it("seo.ts does not merge OPS into SeoFacts", async () => {
    const src = await import("node:fs/promises").then((fs) => fs.readFile(new URL("./seo.ts", import.meta.url), "utf8"));
    expect(src).not.toContain("openPageScore");
    expect(src).not.toContain("open-page-score");
  });
});