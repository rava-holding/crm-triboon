import { describe, expect, it } from "vitest";
import { computeOnPageScoreDetail } from "./onpage-score";
import { parseInternalSeo } from "./seo-analysis";
import type { OnPageProviderRuns } from "./onpage-providers";

describe("computeOnPageScoreDetail", () => {
  it("reports zero coverage when no tools ran", () => {
    const report = {
      internal: parseInternalSeo("", ""),
      multiPage: undefined,
    };
    const d = computeOnPageScoreDetail(report, {});
    expect(d.coverage).toBe(0);
  });

  it("reflects tool coverage without zeroing missing data", () => {
    const report = {
      internal: parseInternalSeo("<html><head><title>فروشگاه تست با عنوان بلند</title><meta name='description' content='توضیح کافی برای صفحهٔ تست و محصولات صنعتی'></head><body><h1>محصول</h1><p>متن</p></body></html>", "https://a.ir/"),
      multiPage: undefined,
    };
    const providers: OnPageProviderRuns = {
      triboon_onpage: { state: "completed", at: "2026-01-01T00:00:00Z" },
      cheerio_parse: { state: "failed", at: "2026-01-01T00:00:00Z", message: "x" },
    };
    const d = computeOnPageScoreDetail(report, providers);
    expect(d.score).not.toBeNull();
    expect(d.coverage).toBeGreaterThan(0);
    expect(d.coverage).toBeLessThan(1);
  });
});