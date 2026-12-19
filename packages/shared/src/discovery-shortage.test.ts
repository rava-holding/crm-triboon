import { describe, expect, it } from "vitest";
import {
  discoveryHasShortageReport,
  discoveryOpsSummaryFromTelemetry,
  discoveryOutcomeFull,
  discoveryQuotaFromOutcome,
  discoveryInlineStopSummary,
  discoveryStopNarrative,
  shouldAutoOpenShortageModal,
  type ShortageJobView,
} from "./discovery-shortage";
import { emptyDiscoveryRejectStats } from "./progress";

const job = (partial: Partial<ShortageJobView> & Pick<ShortageJobView, "id" | "status">): ShortageJobView => ({
  kind: "builtin",
  partialRun: false,
  ...partial,
});

describe("discovery shortage quota", () => {
  it("30/30 complete — no shortage modal", () => {
    const j = job({
      id: 1,
      status: "done",
      progress: {
        outcome: {
          requested: 30,
          saved: 5,
          shortageReason: null,
          stopCode: "target_met",
          telemetry: { gap: 0, priorQueued: 25, savedThisRun: 5, uniqueDomains: 40, rawHits: 50, qualified: 30, reject: emptyDiscoveryRejectStats(), searchPhrasesMain: 3, searchPhrasesSupplement: 1, searchPagesExtra: 0 },
        },
      } as never,
    });
    expect(discoveryOutcomeFull(j)).toBe(true);
    expect(discoveryHasShortageReport(j)).toBe(false);
    expect(shouldAutoOpenShortageModal(j, new Set())).toBe(false);
  });

  it("22/30 with gap 8", () => {
    const outcome = {
      requested: 30,
      saved: 22,
      shortageReason: "به سقف تلاش تکمیلی رسیدیم",
      stopCode: "round_cap",
      telemetry: { gap: 8, priorQueued: 0, savedThisRun: 22, uniqueDomains: 22, rawHits: 60, qualified: 25, reject: emptyDiscoveryRejectStats(), searchPhrasesMain: 4, searchPhrasesSupplement: 2, searchPagesExtra: 1 },
    };
    const q = discoveryQuotaFromOutcome(outcome)!;
    expect(q.queuedTotal).toBe(22);
    expect(q.gap).toBe(8);
    const j = job({ id: 2, status: "done", progress: { outcome } as never });
    expect(discoveryHasShortageReport(j)).toBe(true);
    expect(shouldAutoOpenShortageModal(j, new Set())).toBe(true);
    expect(shouldAutoOpenShortageModal(j, new Set([2]))).toBe(false);
  });

  it("legacy run without telemetry uses live quota when provided", () => {
    const outcome = { requested: 30, saved: 22, shortageReason: "قدیمی", stopCode: null };
    const q = discoveryQuotaFromOutcome(outcome, 22)!;
    expect(q.quotaTrusted).toBe(true);
    expect(q.gap).toBe(8);
  });

  it("zero results empty state narrative", () => {
    const j = job({
      id: 3,
      status: "done",
      progress: {
        outcome: {
          requested: 30,
          saved: 0,
          shortageReason: "جست‌وجو نتیجهٔ وب واجد شرایط نیاورد",
          stopCode: null,
          telemetry: { gap: 30, priorQueued: 0, savedThisRun: 0, uniqueDomains: 0, rawHits: 10, qualified: 0, reject: emptyDiscoveryRejectStats(), searchPhrasesMain: 2, searchPhrasesSupplement: 0, searchPagesExtra: 0 },
        },
      } as never,
    });
    const n = discoveryStopNarrative(j);
    expect(n.kind).toBe("empty");
    expect(n.canFillGap).toBe(true);
  });

  it("telemetry ops summary omits zero fields", () => {
    const s = discoveryOpsSummaryFromTelemetry({
      uniqueDomains: 12,
      rawHits: 40,
      qualified: 8,
      reject: { ...emptyDiscoveryRejectStats(), lowScore: 5, priorCandidate: 2 },
      searchPhrasesMain: 3,
      searchPhrasesSupplement: 0,
      searchPagesExtra: 0,
      gap: 4,
    });
    expect(s.uniqueDomains).toBe(12);
    expect(s.searchPhrasesSupplement).toBeUndefined();
    expect(s.duplicates).toBe(2);
    expect(s.rejects).toHaveLength(2);
  });

  it("inline stop summary names search credit cap (not only source timeout)", () => {
    const j = job({
      id: 5,
      status: "done",
      progress: {
        outcome: {
          requested: 15,
          saved: 5,
          shortageReason: "سقف اعتبار جست‌وجوی وب پر شد؛ احتمالاً هنوز تأمین‌کنندهٔ دیگری در وب باشد",
          stopCode: "search_credit",
          telemetry: { gap: 10, priorQueued: 0, savedThisRun: 5, uniqueDomains: 5, rawHits: 93, qualified: 5, reject: emptyDiscoveryRejectStats(), searchPhrasesMain: 19, searchPhrasesSupplement: 0, searchPagesExtra: 1 },
        },
      } as never,
    });
    expect(discoveryInlineStopSummary(j)).toBe(
      "۵ سایت از ۱۵ ذخیره شد. جست‌وجو برای ۱۰ سایت دیگر متوقف شد چون سقف اعتبار جست‌وجوی وب پر شد.",
    );
  });

  it("budget stop allows fill gap with caution (not permanent block)", () => {
    const j = job({
      id: 4,
      status: "done",
      progress: {
        outcome: {
          requested: 30,
          saved: 2,
          shortageReason: "بودجه",
          stopCode: "budget",
          telemetry: { gap: 20, priorQueued: 8, savedThisRun: 2, uniqueDomains: 5, rawHits: 5, qualified: 2, reject: emptyDiscoveryRejectStats(), searchPhrasesMain: 1, searchPhrasesSupplement: 0, searchPagesExtra: 0 },
        },
      } as never,
    });
    const n = discoveryStopNarrative(j);
    expect(n.canFillGap).toBe(true);
    expect(n.fillGapBlockReason).toBeNull();
    expect(n.fillGapCaution).toMatch(/بودجه|اعتبار/);
  });
});