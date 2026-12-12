import { describe, expect, it } from "vitest";
import { resolveDiscoveryAnalysisExecution, stampAnalysisExecutionOnRun } from "./discovery-analysis-mode";
import { discoveryRunPledgeBullets } from "./discovery-run-expectations";

describe("discoveryRunPledgeBullets", () => {
  it("professional includes multi-page and sales brief", () => {
    const exec = resolveDiscoveryAnalysisExecution("professional", 10);
    const bullets = discoveryRunPledgeBullets(exec, 10);
    expect(bullets.some((b) => b.includes("حداکثر") && b.includes("صفحه"))).toBe(true);
    expect(bullets.some((b) => b.includes("گزارش فروش حرفه‌ای"))).toBe(true);
  });

  it("fast skips heavy seo stages in pledge", () => {
    const run = stampAnalysisExecutionOnRun({ analysisMode: "fast" }, 10);
    const bullets = discoveryRunPledgeBullets(run.analysisExecution, 10);
    expect(bullets.some((b) => b.includes("۳ فینالیست برتر"))).toBe(true);
    expect(bullets.some((b) => b.match(/تا\s*۳/) === null)).toBe(true);
    expect(bullets.some((b) => b.includes("بک‌لینک") && b.includes("اجرایی نمی‌شود"))).toBe(false);
    expect(bullets.some((b) => b.includes("بک‌لینک") && b.includes("اجرا نمی‌شود"))).toBe(true);
    expect(bullets.some((b) => b.includes("گزارش فروش حرفه‌ای"))).toBe(false);
  });
});