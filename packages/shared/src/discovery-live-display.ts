import { discoveryQuotaFromJob, type ShortageProgressView } from "./discovery-shortage";
import { type DiscoveryStage, type JobProgress, type StageProgress, normalizeProgress } from "./progress";

/** تعداد واقعاً پردازش‌شده که در نتیجهٔ کشف به کاربر نشان داده می‌شود (معمولاً ذخیره در صف). */
export function discoveryDeliverableCount(p: JobProgress): number {
  const norm = normalizeProgress(p);
  const c = norm.counts;
  const saved = c.saved ?? norm.outcome?.saved;
  return saved != null ? Math.max(0, saved) : 0;
}

/** تعداد سایت/دامنهٔ یکتای یافت‌شده در جست‌وجو (نه ذخیره‌شده یا رتبه‌بندی‌شده). */
export function discoverySupplyMetrics(p: JobProgress): {
  uniqueFound: number;
  saved: number | undefined;
  requested: number | undefined;
  deliverable: number;
} {
  const norm = normalizeProgress(p);
  const c = norm.counts;
  const saved = c.saved ?? p.outcome?.saved;
  const requested = c.requested ?? p.outcome?.requested;
  const telemetryUnique = norm.outcome?.telemetry?.uniqueDomains;
  const uniqueFound =
    telemetryUnique != null && telemetryUnique > 0
      ? telemetryUnique
      : Math.max(c.found ?? 0, c.fresh ?? 0);
  return {
    uniqueFound,
    saved: saved ?? undefined,
    requested: requested ?? undefined,
    deliverable: discoveryDeliverableCount(p),
  };
}

export function discoveryRadarLabel(_p: JobProgress): string {
  return "سایت";
}

/** مراحل را برای UI خطی می‌کند تا مرحلهٔ بعدی قبل از تمام شدن قبلی «انجام شد» دیده نشود. */
export function discoveryStagesSequentialGate(
  stages: Record<DiscoveryStage, StageProgress>,
  order: DiscoveryStage[],
): Record<DiscoveryStage, StageProgress> {
  const out = { ...stages };
  let maxDoneIdx = -1;
  let activeIdx = -1;
  for (let i = 0; i < order.length; i++) {
    const st = stages[order[i]];
    if (st.state === "active") activeIdx = i;
    if (st.state === "done" || st.state === "skipped" || st.state === "failed") maxDoneIdx = i;
  }
  if (activeIdx >= 0 && activeIdx < maxDoneIdx) {
    const regressed = order[activeIdx];
    const was = stages[regressed];
    out[regressed] = {
      ...was,
      state: "done",
      detail: was.detail ?? "تکمیل شد",
      done: was.total ?? was.done,
    };
    activeIdx = -1;
  }
  let lastDoneIdx = -1;
  for (let i = 0; i < order.length; i++) {
    const st = out[order[i]];
    if (st.state === "done" || st.state === "skipped" || st.state === "failed") lastDoneIdx = i;
    else break;
  }
  for (let i = 0; i < order.length; i++) {
    const st = out[order[i]];
    if (st.state === "done" && st.outcome === "partial") continue;
    if (st.state === "done" && st.total != null && st.total > 0 && (st.done ?? 0) < st.total) {
      out[order[i]] = { ...st, state: "active", detail: st.detail ?? "در حال انجام…" };
    }
  }
  const clampFrom = lastDoneIdx + 2;
  for (let i = clampFrom; i < order.length; i++) {
    const s = order[i];
    const st = out[s];
    if (st.state === "active" || st.state === "failed") {
      out[s] = {
        ...st,
        state: "pending",
        detail: undefined,
        done: undefined,
        total: undefined,
        startedAt: undefined,
        endedAt: undefined,
      };
    }
  }
  return out;
}

/** پیشرفت نسبت به سقف درخواستی؛ بیش از ۱۰۰٪ برای حلقه clamp می‌شود. */
export function discoveryTargetFraction(p: JobProgress): number | null {
  const { deliverable, requested } = discoverySupplyMetrics(p);
  if (requested == null || requested <= 0) return null;
  return Math.min(1, deliverable / requested);
}

/** عدد مرکز رادار و حلقهٔ پیشرفت: ترجیح صف زندهٔ DB (هم‌راستا با KPI) وگرنه counts.saved. */
export function discoveryRadarMetrics(
  p: JobProgress,
  job?: ShortageProgressView | null,
  liveQueuedTotal?: number | null,
): { deliverable: number; requested: number | undefined; targetFrac: number | null } {
  const supply = discoverySupplyMetrics(p);
  const quota = job ? discoveryQuotaFromJob(job, liveQueuedTotal) : null;
  const requested = quota?.requested ?? supply.requested;
  const live = job?.status === "running" || job?.status === "queued";
  let deliverable = supply.deliverable;
  if (!live) {
    if (quota) deliverable = quota.queuedTotal;
    else if (liveQueuedTotal != null && liveQueuedTotal >= 0) deliverable = liveQueuedTotal;
  }
  if (supply.deliverable > deliverable) deliverable = supply.deliverable;
  const targetFrac = requested != null && requested > 0 ? Math.min(1, deliverable / requested) : null;
  return { deliverable, requested, targetFrac };
}