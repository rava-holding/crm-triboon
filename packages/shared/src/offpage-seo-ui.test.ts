import { describe, expect, it } from "vitest";
import { offpageSeoUiState } from "./offpage-seo-ui";

describe("offpageSeoUiState", () => {
  it("grey when no data", () => {
    expect(offpageSeoUiState(null).tone).toBe("grey");
  });
  it("green-light for done with samples", () => {
    expect(offpageSeoUiState({
      referringHosts: 2,
      samples: [{ url: "https://x/y", host: "x", type: "link" }],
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
  it("yellow zero verified when 6/7 searches and partial scan (acceptable)", () => {
    const ui = offpageSeoUiState({
      referringHosts: 0,
      reportageHosts: 0,
      scan: { status: "partial", deep: true },
      coverage: { at: "", queries: 7, successful: 6, pages: 5, failed: 3, partial: true, deep: true, truncated: false },
    });
    expect(ui.tone).not.toBe("red");
    expect(ui.headline).toContain("لینکی تأیید نشد");
  });
  it("yellow when deep done but zero hosts verified", () => {
    const ui = offpageSeoUiState({
      referringHosts: 0,
      reportageHosts: 0,
      scan: { status: "done", deep: true },
      coverage: { at: "", queries: 8, successful: 8, pages: 10, failed: 0, partial: false, deep: true, truncated: false },
    });
    expect(ui.tone).toBe("yellow");
    expect(ui.headline).toContain("لینکی تأیید نشد");
    expect(ui.quality).toBe("zero_verified");
  });
});