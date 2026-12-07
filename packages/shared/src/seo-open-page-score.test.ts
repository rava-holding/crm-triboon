import { describe, expect, it } from "vitest";
import {
  buildOpsPayloadFromApi,
  opsCacheFresh,
  parseOpsBulkBody,
  parseOpsRankBody,
  shouldRunStandaloneOpsRefresh,
} from "./seo-open-page-score";

describe("parseOpsRankBody", () => {
  it("accepts valid rank", () => {
    const r = parseOpsRankBody({ domain: "x.ir", openpage_score: 40, release: "cc-main-2026" });
    expect(r.ok && r.status).toBe("ok");
  });
  it("detects not_found", () => {
    expect(parseOpsRankBody({ error: "not_found" })).toEqual({ ok: true, status: "not_found" });
  });
  it("rejects malformed", () => {
    expect(parseOpsRankBody(null).ok).toBe(false);
  });
});

describe("buildOpsPayloadFromApi", () => {
  it("separates latest and aggregated and caps samples", () => {
    const domains = Array.from({ length: 60 }, (_, i) => ({ domain: `d${i}.com`, openpage_score: 10, last_seen: "2026-10" }));
    const p = buildOpsPayloadFromApi({
      queryDomain: "shop.ir",
      fetchedAt: new Date().toISOString(),
      rank: {
        domain: "shop.ir",
        match: "exact",
        release: "cc-main-2026-aug-sep-oct",
        openpage_score: 55.5,
        pagerank_score: 50,
        crawl_priority: 58,
        domains_in: 100,
        domains_out: 20,
        in_latest: true,
        latest: { openpage_score: 56, pagerank_score: 51, crawl_priority: 59 },
        average: { releases: 4, of: 4, periods: ["2026-01", "2026-10"] },
      },
      links: { total: 200, domains },
      history: { points: [{ period: "2026-07", present: true, domains_in: 90 }, { period: "2026-10", present: true, domains_in: 100 }] },
    });
    expect(p.latest.openpageScore).toBe(56);
    expect(p.aggregated.openpageScore).toBe(55.5);
    expect(p.referringDomains.samples).toHaveLength(50);
    expect(p.history).toHaveLength(2);
    expect(p.referringDomains.total).toBe(200);
  });
});

describe("ops cache", () => {
  it("uses shorter ttl for not_found", () => {
    const at = new Date(Date.now() - 8 * 86_400_000).toISOString();
    expect(opsCacheFresh(at, "ok")).toBe(true);
    expect(opsCacheFresh(at, "not_found")).toBe(false);
    expect(shouldRunStandaloneOpsRefresh(at, "not_found")).toBe(true);
  });
});

describe("parseOpsBulkBody", () => {
  it("parses bulk rows", () => {
    const r = parseOpsBulkBody({ release: "r1", results: [{ query: "a.com", status: "ok", domain: "a.com", domains_in: 1 }] });
    expect(r.ok && r.results[0].status).toBe("ok");
  });
});