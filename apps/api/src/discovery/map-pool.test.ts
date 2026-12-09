import { describe, expect, it } from "vitest";
import { mapPool } from "./map-pool";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

describe("mapPool", () => {
  it("never runs more than the concurrency cap", async () => {
    let active = 0;
    let max = 0;
    await mapPool(3, Array.from({ length: 12 }, (_, i) => i), async () => {
      active += 1;
      max = Math.max(max, active);
      await sleep(20);
      active -= 1;
    });
    expect(max).toBeLessThanOrEqual(3);
    expect(max).toBe(3);
  });

  it("overlaps work so wall time stays under the sequential sum", async () => {
    const items = Array.from({ length: 14 }, () => 30);
    const t0 = performance.now();
    await mapPool(3, items, (ms) => sleep(ms));
    const elapsed = performance.now() - t0;
    expect(elapsed).toBeLessThan(14 * 30 * 0.55);
    expect(elapsed).toBeGreaterThan(4 * 30);
  });
});

/**
 * مدل زمانی Job ۷۶ با تأخیر ساختگی، نه کشف واقعی.
 * مقیاس ۱ میلی‌ثانیهٔ تست = ۱ ثانیهٔ Job. اعداد از همان مرحله‌ها هستند.
 */
describe("job 76 stage model", () => {
  it("parallel seo+enrich and pooled search/insights beat the serial sum", async () => {
    const scale = 1;
    const queries = 14;
    const perQuery = 3;
    const seo = 56;
    const enrich = 99;
    const insightEach = 17;
    const insightN = 5;
    const serial = queries * perQuery + seo + enrich + insightEach * insightN;
    const t0 = performance.now();
    await mapPool(3, Array.from({ length: queries }, () => perQuery), (s) => sleep(s * scale));
    await Promise.all([sleep(seo * scale), sleep(enrich * scale)]);
    await mapPool(3, Array.from({ length: insightN }, () => insightEach), (s) => sleep(s * scale));
    const wall = performance.now() - t0;
    expect(wall).toBeLessThan(serial * scale * 0.7);
  });
});
