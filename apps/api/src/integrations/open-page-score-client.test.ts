import { describe, expect, it } from "vitest";
import { fetchOpsRank, opsHttpGet } from "./open-page-score-client";

describe("opsHttpGet", () => {
  it("handles 429 with retry-after", async () => {
    const r = await opsHttpGet("https://x.test", async () => new Response(JSON.stringify({ error: "rate" }), { status: 429, headers: { "retry-after": "12" } }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.transient).toBe(true);
      expect(r.retryAfterSec).toBe(12);
    }
  });

  it("rejects oversized body", async () => {
    const big = "x".repeat(900_000);
    const r = await opsHttpGet("https://x.test", async () => new Response(big, { status: 200 }));
    expect(r.ok).toBe(false);
  });

  it("timeouts as transient", async () => {
    const r = await opsHttpGet("https://x.test", async () => { throw new Error("Timeout"); });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.transient).toBe(true);
  });
});

describe("fetchOpsRank", () => {
  it("maps 404 json to not_found", async () => {
    const r = await fetchOpsRank("ghost.invalid", async () => new Response(JSON.stringify({ error: "not_found" }), { status: 404 }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.kind).toBe("not_found");
  });

  it("rejects malformed 200", async () => {
    const r = await fetchOpsRank("x.ir", async () => new Response("{}", { status: 200 }));
    expect(r.ok).toBe(false);
  });
});