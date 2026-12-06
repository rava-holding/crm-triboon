import { useMemo } from "react";
import { Clock, History, Loader2, UserRound } from "lucide-react";
import { faNum, type DiscoveryActiveOwner, type DiscoveryJobHistoryItem } from "@triboon/shared";
import { Chip } from "./ui";
import { fmtPanelJalaliDateTime, parseJobInstant } from "./WebDiscoveryPanel";

const STATUS: Record<string, { label: string; tone: "growth" | "vio" | "gold" | "rose" | "mist" }> = {
  done: { label: "تمام‌شده", tone: "growth" },
  running: { label: "در حال اجرا", tone: "vio" },
  queued: { label: "در صف", tone: "vio" },
  failed: { label: "ناموفق", tone: "rose" },
  cancelled: { label: "لغوشده", tone: "mist" },
  waiting_agent: { label: "منتظر ایجنت", tone: "gold" },
};

function fmtRunWhen(iso: string | null, fallback: string) {
  const d = parseJobInstant(iso);
  return d ? fmtPanelJalaliDateTime(d) : fallback;
}

export function DiscoveryHistoryPanel({
  history,
  activeOwners,
  selectedJobId,
  onSelectJob,
  onOpenReport,
}: {
  history: DiscoveryJobHistoryItem[];
  activeOwners: DiscoveryActiveOwner[];
  selectedJobId: number | null;
  onSelectJob: (jobId: number | null) => void;
  /** مشاهدهٔ مجدد گزارش کمبود / تکمیل */
  onOpenReport?: (jobId: number) => void;
}) {
  const hasHistory = history.length > 0;
  const hasOwners = activeOwners.length > 0;
  const sorted = useMemo(() => [...history].sort((a, b) => b.id - a.id), [history]);

  if (!hasHistory && !hasOwners) return null;

  return (
    <section className="glass space-y-4 rounded-3xl border border-navy/6 p-4 sm:p-5" aria-label="تاریخچه و پیگیری کشف">
      {hasOwners && (
        <div>
          <div className="mb-2 flex items-center gap-2 text-[12px] font-black text-navy-deep">
            <UserRound size={14} className="text-vio" aria-hidden />
            روی این نیاز الان کار می‌کنند
          </div>
          <ul className="flex flex-wrap gap-2">
            {activeOwners.map((o) => (
              <li key={o.id}>
                <span className="inline-flex items-center gap-2 rounded-2xl bg-growth/10 px-3 py-2 text-[11px] font-extrabold text-growth-deep ring-1 ring-growth/25">
                  <span className="grid size-7 place-items-center rounded-full bg-growth/20 text-[10px] font-black text-growth-deep">
                    {o.name.trim().slice(0, 1)}
                  </span>
                  <span>{o.name}</span>
                  <Chip tone="growth">{faNum(o.leadCount)} سرنخ فعال</Chip>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {hasHistory && (
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[12px] font-black text-navy-deep">
              <History size={14} className="text-vio" aria-hidden />
              اجراهای کشف
              <span className="text-[10.5px] font-bold text-mist">({faNum(sorted.length)} بار)</span>
            </div>
            {selectedJobId != null && (
              <button type="button" onClick={() => onSelectJob(null)} className="text-[10.5px] font-black text-vio underline">
                نمایش همهٔ نتایج
              </button>
            )}
          </div>
          <div className="relative -mx-1 overflow-x-auto pb-1 [scrollbar-width:thin]">
            <ol className="flex min-w-min gap-3 px-1">
              {sorted.map((run, i) => {
                const st = STATUS[run.status] ?? { label: run.status, tone: "mist" as const };
                const live = run.status === "running" || run.status === "queued" || run.status === "waiting_agent";
                        const when = fmtRunWhen(run.startedAt, "—");
                        const ended = run.finishedAt && run.finishedAt !== run.startedAt ? fmtRunWhen(run.finishedAt, "") : null;
                const picked = selectedJobId === run.id;
                const isLatest = i === 0;
                return (
                  <li key={run.id} className="w-[min(100%,17.5rem)] shrink-0 sm:w-72">
                    <div
                      className={`flex h-full w-full flex-col gap-2 rounded-2xl border-2 p-3.5 text-start transition ${
                        picked ? "border-vio bg-vio/8 shadow-[0_0_0_1px_rgba(var(--vio-rgb,99,102,241),0.15)]" : "border-navy/10 bg-panel/50 hover:border-vio/35 hover:bg-vio/5"
                      }`}
                    >
                    <button
                      type="button"
                      onClick={() => onSelectJob(picked ? null : run.id)}
                      aria-pressed={picked}
                      className="flex w-full flex-col gap-2 text-start"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 text-[10px] font-bold text-mist">
                            <Clock size={11} aria-hidden />
                            {isLatest ? "آخرین اجرا" : `اجرای #${faNum(run.id)}`}
                          </p>
                          <p className="mt-0.5 text-[11.5px] font-extrabold leading-6 text-navy-deep">{when}</p>
                          {ended ? <p className="text-[10px] font-bold text-mist">پایان: {ended}</p> : null}
                        </div>
                        <Chip tone={st.tone}>
                          {live ? <Loader2 size={10} className="animate-spin motion-reduce:animate-none" /> : null}
                          {st.label}
                        </Chip>
                      </div>
                        <p className="text-[10.5px] font-bold text-mist">
                        کشف‌کننده:{" "}
                        <span className="font-extrabold text-navy/90">{run.startedByName ?? "سیستم"}</span>
                        {run.kind === "agent" ? <span className="text-vio"> · ایجنت</span> : null}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-extrabold">
                        {run.resultCount > 0 && (
                          <span className="rounded-full bg-vio/10 px-2 py-0.5 text-vio">{faNum(run.resultCount)} نتیجه</span>
                        )}
                        {run.pendingCount > 0 && <span className="rounded-full bg-surface px-2 py-0.5 text-navy">{faNum(run.pendingCount)} در صف تأیید</span>}
                        {run.pipelineCount > 0 && <span className="rounded-full bg-growth/12 px-2 py-0.5 text-growth-deep">{faNum(run.pipelineCount)} رفته پایپ‌لاین</span>}
                        {run.resultCount === 0 && run.status === "done" && (
                          <span className="text-mist">بدون نتیجه در این اجرا</span>
                        )}
                      </div>
                    </button>
                    {onOpenReport && (run.status === "done" || run.status === "failed" || run.status === "cancelled") ? (
                      <button
                        type="button"
                        onClick={() => onOpenReport(run.id)}
                        className="self-end rounded-full border border-navy/12 bg-surface/80 px-2.5 py-0.5 text-[9.5px] font-black text-vio hover:bg-vio/10"
                      >
                        گزارش تکمیل
                      </button>
                    ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
          <p className="mt-2 text-[10px] font-bold leading-5 text-mist">
            روی هر اجرا بزنید تا فقط نتایج همان کشف در فهرست پایین فیلتر شود؛ دوباره بزنید یا «نمایش همه» را انتخاب کنید.
          </p>
        </div>
      )}
    </section>
  );
}