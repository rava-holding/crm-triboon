import { eq, sql, type SQL } from "drizzle-orm";
import {
  emptyJobProgress,
  type DiscoveryStage,
  type JobAdaptiveMeta,
  type JobCostDetail,
  type JobOutcome,
  type   JobProgress,
  type JobProgressRunContext,
  type ProgressShop,
  SEO_INSIGHT_TRACKS,
  type SeoInsightTrackId,
  type SeoInsightTrackProgress,
  type StageStateName,
} from "@triboon/shared";
import type { Db } from "../db/client";
import { discoveryJobs } from "../db/schema";

const FLUSH_MS = 400;
const MAX_NOTES = 8;
const MAX_RECENT = 40;

/**
 * پیشرفت زندهٔ یک کشف: مرحله‌ها، شمارنده‌ها و تیکر فروشگاه‌ها. نوشتن در دیتابیس throttle می‌شود
 * (چند تغییر پشت‌سرهم یک نوشتن می‌شوند) و با همان حصار runner انجام می‌شود تا کارگر رهاشده چیزی خراب نکند.
 */
export class ProgressTracker {
  readonly p: JobProgress = emptyJobProgress();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private writing: Promise<unknown> = Promise.resolve();
  /** مرحلهٔ فعال فعلی؛ لاگ‌های بی‌مرحله به یادداشت‌های همین مرحله اضافه می‌شوند */
  current: DiscoveryStage | null = null;

  constructor(private db: Db, private jobId: number, private fence: SQL | undefined) {}

  private touch() {
    this.p.updatedAt = Date.now();
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; void this.write(); }, FLUSH_MS);
    this.timer.unref?.();
  }

  private write() {
    const snapshot = JSON.stringify(this.p);
    this.writing = this.writing.then(() => this.db.update(discoveryJobs).set({ progress: sql`${snapshot}::jsonb` }).where(this.fence ?? eq(discoveryJobs.id, this.jobId))).catch(() => undefined);
    return this.writing;
  }

  /** نوشتن فوری و صبر برای پایان (در مرزهای مهم و پایان کار). */
  async flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.p.updatedAt = Date.now();
    await this.write();
  }

  start(stage: DiscoveryStage, detail?: string) {
    const s = this.p.stages[stage];
    if (s.state === "done") {
      if (detail) this.note(detail, stage);
      return;
    }
    s.state = "active"; s.startedAt = Date.now(); s.endedAt = undefined; s.detail = detail; s.done = undefined; s.total = undefined;
    this.current = stage;
    this.touch();
  }

  private end(stage: DiscoveryStage, state: StageStateName, detail?: string) {
    const s = this.p.stages[stage];
    const keepEnd = state === "done" && s.state === "done" && s.endedAt != null;
    s.state = state;
    if (!keepEnd) s.endedAt = Date.now();
    s.startedAt ??= s.endedAt;
    if (detail !== undefined) s.detail = detail;
    if (this.current === stage) this.current = null;
    this.touch();
  }
  finish(stage: DiscoveryStage, detail?: string, opts?: { outcome?: "complete" | "partial" }) {
    if (opts?.outcome) this.p.stages[stage].outcome = opts.outcome;
    this.end(stage, "done", detail);
  }
  skip(stage: DiscoveryStage, detail?: string) { this.end(stage, "skipped", detail); }
  fail(stage: DiscoveryStage, detail?: string) { this.end(stage, "failed", detail); }

  /** پیشرفت شمارشی مرحله (مثلاً ۱۲ از ۴۰). */
  step(stage: DiscoveryStage, done: number, total: number, detail?: string) {
    const s = this.p.stages[stage];
    s.done = done; s.total = total; if (detail !== undefined) s.detail = detail;
    this.touch();
  }

  /** مرحلهٔ باز (یا دوباره فعال) با پیشرفت شمارشی — برای کار چندبخشی مثل save در Pipeline V2. */
  pulse(stage: DiscoveryStage, done: number, total: number, detail?: string) {
    const s = this.p.stages[stage];
    if (s.state === "skipped" || s.state === "failed" || s.state === "done") return;
    if (s.state !== "active") this.start(stage, detail ?? s.detail ?? undefined);
    this.step(stage, done, Math.max(total, done, 1), detail);
  }

  /** به‌روزرسانی جملهٔ مرحله بدون تغییر state (مثلاً کار تکمیلی پس از save). */
  detail(stage: DiscoveryStage, text: string) {
    this.p.stages[stage].detail = text;
    this.touch();
  }

  /** پیام برای مرور بعد از پایان؛ بدون مرحله، به مرحلهٔ فعال اضافه می‌شود. */
  note(text: string, stage: DiscoveryStage | null = this.current) {
    if (!stage) return;
    const notes = this.p.stages[stage].notes;
    if (notes.length < MAX_NOTES) notes.push(text);
    this.touch();
  }

  recordFinalized(rows: NonNullable<JobProgress["finalized"]>, requested: number) {
    const saved = this.p.finalized ??= [];
    const domains = new Set(saved.map((row) => row.domain));
    for (const { domain, name } of rows) {
      if (domains.has(domain)) continue;
      domains.add(domain);
      saved.push({ domain, name });
    }
    this.counts({ saved: saved.length, requested });
    return saved.length;
  }

  counts(patch: Partial<JobProgress["counts"]>) { Object.assign(this.p.counts, patch); this.touch(); }
  cost(usd: number, detail?: JobCostDetail) {
    this.p.costUsd = Math.round(usd * 1e6) / 1e6;
    if (detail) this.p.costDetail = detail;
    this.touch();
  }
  outcome(o: JobOutcome) { this.p.outcome = o; this.touch(); }
  adaptive(meta: JobAdaptiveMeta) { this.p.adaptive = meta; this.touch(); }

  /** فروشگاه‌های تازه‌یافت‌شده را به تیکر اضافه می‌کند (بدون تکرار دامنه). */
  recent(shops: ProgressShop[]) {
    const have = new Set(this.p.recent.map((x) => x.domain));
    for (const s of shops) if (!have.has(s.domain)) { this.p.recent.push(s); have.add(s.domain); }
    this.p.recent = this.p.recent.slice(-MAX_RECENT);
    this.touch();
  }
  top(list: JobProgress["top"]) { this.p.top = list.slice(0, 3); this.touch(); }

  seoInsightTrack(id: SeoInsightTrackId, patch: Partial<SeoInsightTrackProgress>) {
    if (!this.p.seoInsightTracks) this.p.seoInsightTracks = {};
    const prev = this.p.seoInsightTracks[id] ?? { state: "pending" as const };
    const merged: SeoInsightTrackProgress = { ...prev, ...patch };
    if (merged.total != null && merged.total > 0 && merged.done != null && merged.done >= merged.total && merged.state !== "failed") {
      merged.state = "done";
    }
    this.p.seoInsightTracks[id] = merged;
    this.touch();
  }

  /** trackهای باز را قبل از پایان مرحلهٔ insights می‌بندد */
  finalizeSeoInsightTracks() {
    if (!this.p.seoInsightTracks) return;
    for (const id of SEO_INSIGHT_TRACKS) {
      const t = this.p.seoInsightTracks[id];
      if (!t || t.state === "disabled" || t.state === "skipped" || t.state === "done" || t.state === "failed") continue;
      if (t.total != null && t.total > 0 && t.done != null && t.done >= t.total) {
        this.seoInsightTrack(id, { state: "done", detail: t.detail });
        continue;
      }
      this.seoInsightTrack(id, { state: "skipped", detail: t.detail ?? "پایان مرحلهٔ تحلیل" });
    }
  }

  setRunContext(ctx: JobProgressRunContext) {
    this.p.runContext = ctx;
    this.touch();
  }

  /** پایان غیرعادی: مرحلهٔ فعال خطا می‌خورد (لغو شدن خطا حساب نمی‌شود). */
  async abort(failed: boolean, detail?: string) {
    if (failed && this.current) this.fail(this.current, detail);
    await this.flush();
  }
}
