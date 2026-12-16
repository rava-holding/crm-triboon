import { describe, expect, it } from "vitest";
import { offpageSeoUiState } from "./offpage-seo-ui";

describe("offpageSeoUiState", () => {
  it("grey when no data", () => {
    expect(offpageSeoUiState(null).tone).toBe("grey");
  });
  it("green-light for done with samples", () => {
    expect(offpageSeoUiState({
      referringHosts: 2,
      samples: [{ url: "https://x/y", host: "x", type: "backlink" }],
      scan: { status: "done", deep: false },
      coverage: { at: "", queries: 3, successful: 3, pages: 5, failed: 0, partial: false, deep: false, truncated: false },
    }).tone).toBe("green-light");
  });
  it("red when search failed without evidence", () => {
    expect(offpageSeoUiState({
      scan: { status: "failed", deep: false, reason: "خطا" },
      coverage: { at: "", queries: 4, successful: 0, pages: 0, failed: 0, partial: true, deep: false, truncated: false },
    }).tone).toBe("red");
  });
});