import { describe, expect, it } from "vitest";
import { classifySearchBilling, isSearchRetryableAfterDispatch, reservationQueryFromIdempotencyKey } from "./search-billing";

describe("classifySearchBilling", () => {
  it("releases when not dispatched", () => {
    expect(classifySearchBilling({ dispatched: false, succeeded: false, httpStatus: 400, errorKind: "http_error" }).kind)
      .toBe("release_before_dispatch");
  });

  it("HTTP 400 after dispatch is not billable", () => {
    expect(classifySearchBilling({ dispatched: true, succeeded: false, httpStatus: 400, errorKind: "http_error" }))
      .toEqual({ kind: "finalize_not_billable", reason: "http_400_client_error" });
  });

  it("HTTP 401/403 after dispatch is not billable", () => {
    expect(classifySearchBilling({ dispatched: true, succeeded: false, httpStatus: 401, errorKind: "authentication" }).kind)
      .toBe("finalize_not_billable");
  });

  it("HTTP 500 after dispatch is billable", () => {
    expect(classifySearchBilling({ dispatched: true, succeeded: false, httpStatus: 502, errorKind: "http_error" }).kind)
      .toBe("finalize_billable");
  });

  it("HTTP 429 holds for reconciliation", () => {
    expect(classifySearchBilling({ dispatched: true, succeeded: false, httpStatus: 429, errorKind: "rate_limit" }).kind)
      .toBe("hold_reconciliation");
  });

  it("timeout after dispatch holds", () => {
    expect(classifySearchBilling({ dispatched: true, succeeded: false, httpStatus: null, errorKind: "timeout" }).kind)
      .toBe("hold_reconciliation");
  });

  it("success is billable", () => {
    expect(classifySearchBilling({ dispatched: true, succeeded: true, httpStatus: 200, errorKind: "unknown" }).kind)
      .toBe("finalize_billable");
  });
});

describe("isSearchRetryableAfterDispatch", () => {
  it("5xx on backlink purpose is retryable", () => {
    expect(isSearchRetryableAfterDispatch({ dispatched: true, purpose: "discovery_backlink", httpStatus: 502, error: new Error() }))
      .toBe(true);
  });

  it("400 is not retryable", () => {
    expect(isSearchRetryableAfterDispatch({ dispatched: true, purpose: "discovery_backlink", httpStatus: 400, error: new Error() }))
      .toBe(false);
  });
});

describe("reservationQueryFromIdempotencyKey", () => {
  it("parses query suffix", () => {
    const k = "provider|serper|hl=fa|gl=ir|num=10|discovery_backlink|p1|foo -site:bar.com";
    expect(reservationQueryFromIdempotencyKey(k)).toBe("foo -site:bar.com");
  });
});