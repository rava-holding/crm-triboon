import { describe, expect, it } from "vitest";
import { reservationQueryFromIdempotencyKey } from "../src/discovery/search-billing";

describe("reconcile reservation query linkage", () => {
  it("matches search_usage query to idempotency key", () => {
    const query = "technolife.com رپورتاژ -site:technolife.com";
    const key = `provider|serper|hl=fa|gl=ir|num=10|discovery_backlink|p1|${query}`;
    expect(reservationQueryFromIdempotencyKey(key)).toBe(query);
  });
});