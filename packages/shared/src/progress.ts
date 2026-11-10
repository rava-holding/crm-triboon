/**
 * پیشرفت ساختارمند یک کشف خودکار؛ runner آن را می‌نویسد و «صحنهٔ کشف زنده» در صفحه می‌خواند.
 * همهٔ عددها از کار واقعی می‌آیند (نه نمایشی).
 */
export const DISCOVERY_STAGES = ["search", "merge", "sites", "score", "save", "enrich"] as const;
export type DiscoveryStage = (typeof DISCOVERY_STAGES)[number];

export const DISCOVERY_STAGE_LABELS: Record<DiscoveryStage, string> = {
  search: "جست‌وجو", merge: "ادغام و پاکسازی", sites: "خواندن سایت‌ها", score: "امتیازدهی", save: "ذخیره در صف", enrich: "تحقیق شرکت‌ها",
};

export type StageStateName = "pending" | "active" | "done" | "skipped" | "failed";

export interface StageProgress {
  state: StageStateName;
  /** میلی‌ثانیه (Date.now) */
  startedAt?: number; endedAt?: number;
  /** جملهٔ کوتاه نتیجه یا وضعیت جاری */
  detail?: string;
  /** پیشرفت شمارشی مرحله، مثلاً ۱۲ از ۴۰ سایت */
  done?: number; total?: number;
  /** پیام‌های همین مرحله برای مرور بعد از پایان */
  notes: string[];
}

export interface ProgressShop { name: string; domain: string; source: string }
export interface ProgressTop { name: string; domain: string; score: number }

export interface JobProgress {
  stages: Record<DiscoveryStage, StageProgress>;
  counts: { found: number; fresh: number; ranked: number };
  /** آخرین فروشگاه‌های یافت‌شده، برای تیکر زنده */
  recent: ProgressShop[];
  /** سه کاندید برتر بعد از امتیازدهی */
  top: ProgressTop[];
  costUsd: number;
  startedAt: number; updatedAt: number;
}

export const emptyJobProgress = (now = Date.now()): JobProgress => ({
  stages: Object.fromEntries(DISCOVERY_STAGES.map((k) => [k, { state: "pending", notes: [] } satisfies StageProgress])) as unknown as Record<DiscoveryStage, StageProgress>,
  counts: { found: 0, fresh: 0, ranked: 0 }, recent: [], top: [], costUsd: 0, startedAt: now, updatedAt: now,
});
