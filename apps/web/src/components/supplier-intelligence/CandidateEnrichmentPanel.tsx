import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, RefreshCw, Square, CheckSquare } from "lucide-react";
import {
  ENRICHMENT_COMPLETENESS_LABEL,
  ENRICHMENT_DISCOVERY_ALIGNED_BILLING,
  enrichmentSectionDisplayHint,
  enrichmentRunPreview,
  enrichmentSectionCostBadge,
  enrichmentSectionSelectableForRun,
  faNum,
  type CandidateEnrichmentState,
  type EnrichmentCompletionPlan,
  type EnrichmentSectionId,
} from "@triboon/shared";
import { api, ApiError } from "../../lib/api";
import { useApp } from "../../lib/store";
import { useConfirm } from "../ConfirmDialog";
import { Chip } from "../ui";

type EnrichmentApi = {
  enrichment: CandidateEnrichmentState;
  plan: EnrichmentCompletionPlan;
  activeRunId: number | null;
};

type RunStatus = {
  id: number;
  status: string;
  progress: unknown;
  checkpoint?: { sectionResults?: Partial<Record<EnrichmentSectionId, { status: string; error?: string | null }>> };
  log: string[];
  finishedAt: string | null;
};

export function CandidateEnrichmentPanel({ requestId, candidateId }: { requestId: number; candidateId: number }) {
  const { toast } = useApp();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<Set<EnrichmentSectionId>>(new Set());
  const autoEnrichKey = useRef<string | null>(null);

  const status = useQuery({
    queryKey: ["candidate-enrichment", requestId, candidateId],
    queryFn: () => api<EnrichmentApi>(`/discovery/${requestId}/candidates/${candidateId}/enrichment`),
    enabled: requestId > 0 && candidateId > 0,
    refetchInterval: (q) => (q.state.data?.activeRunId ? 2500 : false),
  });

  const activeRunId = status.data?.activeRunId ?? null;
  const runQ = useQuery({
    queryKey: ["candidate-enrichment-run", requestId, candidateId, activeRunId],
    queryFn: () => api<RunStatus>(`/discovery/${requestId}/candidates/${candidateId}/enrichment/runs/${activeRunId}`),
    enabled: !!activeRunId,
    refetchInterval: 2000,
  });

  useEffect(() => {
    if (runQ.data?.status === "done" || runQ.data?.status === "failed" || runQ.data?.status === "cancelled") {
      void qc.invalidateQueries({ queryKey: ["candidate-enrichment", requestId, candidateId] });
      void qc.invalidateQueries({ queryKey: ["discovery", requestId] });
    }
  }, [runQ.data?.status, candidateId, qc, requestId]);

  const plan = status.data?.plan;
  const preview = useMemo(
    () => (plan ? enrichmentRunPreview(plan, [...selected]) : null),
    [plan, selected],
  );

  const autoSectionIds = useMemo((): EnrichmentSectionId[] => {
    if (!plan) return [];
    return plan.sections
      .filter((s) => {
        if (s.completeness === "complete") return false;
        if (s.completeness === "unavailable") return false;
        if (s.costClass === "from_facts" || s.costClass === "cache_free" || s.costClass === "free_allowed") return true;
        if (s.requiresPaidApproval && s.costClass === "unknown_cost" && !ENRICHMENT_DISCOVERY_ALIGNED_BILLING) return false;
        return s.requiresPaidApproval && ENRICHMENT_DISCOVERY_ALIGNED_BILLING;
      })
      .map((s) => s.id);
  }, [plan]);

  const autoPreview = useMemo(
    () => (plan && autoSectionIds.length ? enrichmentRunPreview(plan, autoSectionIds) : null),
    [autoSectionIds, plan],
  );

  const toggle = (id: EnrichmentSectionId) => {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  const selectActionable = () => {
    if (!plan) return;
    setSelected(
      new Set(
        plan.sections.filter((s) => s.completeness !== "complete" && enrichmentSectionSelectableForRun(s)).map((s) => s.id),
      ),
    );
  };

  const selectFailed = () => {
    const st = status.data?.enrichment.sections ?? {};
    const ids = plan?.sections.filter((s) => st[s.id]?.status === "failed").map((s) => s.id) ?? [];
    setSelected(new Set(ids));
  };

  const runAuto = useMutation({
    mutationFn: () =>
      api<{ jobId: number | null; sections: EnrichmentSectionId[] }>(
        `/discovery/${requestId}/candidates/${candidateId}/enrichment/run-auto`,
        { method: "POST", body: { rescore: true } },
      ),
    onSuccess: (r) => {
      if (!r.jobId) {
        toast(r.sections.length ? "بخش ناقصی برای اجرا نیست" : "همهٔ بخش‌ها کامل‌اند", "info");
        return;
      }
      toast("تحلیل جامع خودکار در صف است", "success");
      void qc.invalidateQueries({ queryKey: ["candidate-enrichment", requestId, candidateId] });
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "اجرای خودکار ناموفق بود", "danger"),
  });

  const run = useMutation({
    mutationFn: async (opts: { sections: EnrichmentSectionId[]; force?: boolean; paidToken?: string }) =>
      api<{ jobId: number }>(`/discovery/${requestId}/candidates/${candidateId}/enrichment/run`, {
        method: "POST",
        body: {
          sections: opts.sections,
          force: opts.force,
          rescore: true,
          ...(opts.paidToken ? { paidApprovalToken: opts.paidToken } : {}),
        },
      }),
    onSuccess: () => {
      toast("تکمیل اطلاعات در صف اجراست", "success");
      void qc.invalidateQueries({ queryKey: ["candidate-enrichment", requestId, candidateId] });
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "اجرای تکمیل ناموفق بود", "danger"),
  });

  const cancel = useMutation({
    mutationFn: () =>
      api(`/discovery/${requestId}/candidates/${candidateId}/enrichment/runs/${activeRunId}/cancel`, { method: "POST" }),
    onSuccess: () => {
      toast("اجرا لغو شد", "info");
      void qc.invalidateQueries({ queryKey: ["candidate-enrichment", requestId, candidateId] });
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "لغو ناموفق بود", "danger"),
  });

  /** بخش‌های خطا/ناقص/بررسی‌نشده را یک‌بار خودکار در صف می‌گذارد (بدون دیالوگ تأیید). */
  useEffect(() => {
    const key = `${requestId}:${candidateId}`;
    if (!plan || activeRunId || runAuto.isPending || run.isPending) return;
    if (autoEnrichKey.current === key) return;
    const st = status.data?.enrichment.sections ?? {};
    const needsWork = plan.sections.some((s) => {
      if (s.completeness === "complete" || s.completeness === "unavailable") return false;
      if (s.completeness === "failed" || s.completeness === "not_checked" || s.completeness === "incomplete" || s.completeness === "stale") return true;
      return st[s.id]?.status === "failed";
    });
    if (!needsWork || !autoSectionIds.length) return;
    if (autoPreview && !autoPreview.canSubmit && autoPreview.blockReason) return;
    autoEnrichKey.current = key;
    runAuto.mutate();
  }, [
    plan,
    activeRunId,
    autoPreview,
    autoSectionIds.length,
    candidateId,
    requestId,
    run.isPending,
    runAuto,
    status.data?.enrichment.sections,
  ]);

  const startRun = async () => {
    if (!preview?.canSubmit || !plan) return;
    const sections = [...selected];
    if (preview.needsPaidConfirm && !ENRICHMENT_DISCOVERY_ALIGNED_BILLING) {
      toast("مسیر پولی در این نسخه غیرفعال است", "info");
      return;
    }
    run.mutate({ sections });
  };

  const startAuto = async () => {
    if (!autoPreview || !autoSectionIds.length) {
      toast("بخش ناقص قابل اجرایی نیست", "info");
      return;
    }
    if (autoPreview.needsPaidConfirm && !ENRICHMENT_DISCOVERY_ALIGNED_BILLING) {
      toast("مسیر پولی در این نسخه غیرفعال است", "info");
      return;
    }
    if (!autoPreview.canSubmit && autoPreview.blockReason) {
      toast(autoPreview.blockReason, "danger");
      return;
    }
    const costLine =
      autoPreview.selectedTotals.estimatedUsd != null
        ? `هزینهٔ تخمینی: $${autoPreview.selectedTotals.estimatedUsd.toFixed(3)}`
        : autoPreview.selectedTotals.unknownCostOperations > 0
          ? "هزینه: نامشخص"
          : "بدون هزینهٔ شناخته‌شده";
    const ok = await confirm.yes({
      title: "تحلیل جامع خودکار",
      message: `${faNum(autoSectionIds.length)} بخش ناقص انتخاب می‌شود. ${costLine}. سقف درخواست: ${faNum(autoPreview.selectedTotals.maxRequests)}. ادامه می‌دهید؟`,
      confirmLabel: "تأیید و اجرا",
    });
    if (!ok) return;
    runAuto.mutate();
  };

  const retryFailed = async () => {
    selectFailed();
    if (!plan) return;
    const ids = plan.sections.filter((s) => (status.data?.enrichment.sections ?? {})[s.id]?.status === "failed").map((s) => s.id);
    if (!ids.length) return;
    run.mutate({ sections: ids, force: true });
  };

  if (status.isLoading) {
    return <p className="text-[11px] font-bold text-mist">در حال بارگذاری برنامهٔ تکمیل…</p>;
  }
  if (status.isError) {
    return <p className="text-[11px] font-bold text-rose-deep">بارگذاری تکمیل اطلاعات ناموفق بود.</p>;
  }
  if (!plan) return null;

  const sectionRun = status.data?.enrichment.sections ?? {};
  const runBusy = !!activeRunId || run.isPending || runAuto.isPending;

  return (
    <section className="rounded-xl border border-navy/10 bg-panel/80 p-3" aria-labelledby="enrich-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 id="enrich-heading" className="text-[11px] font-black text-navy-deep">
            تکمیل اطلاعات
            {plan.discoveryModeLabel ? (
              <span className="ms-1.5 text-[10px] font-bold text-mist">· حالت کشف: {plan.discoveryModeLabel}</span>
            ) : null}
          </h4>
          <p className="mt-0.5 text-[10px] font-bold leading-5 text-mist">
            فقط بخش‌هایی که در همین حالت کشف تعریف شده‌اند اینجا می‌آیند. هزینهٔ تخمینی بر پایهٔ مدل AI و جست‌وجوی وب است
            (همان منطق شروع کشف).
          </p>
        </div>
      </div>

      <ul className="mt-3 space-y-2">
        {plan.sections.map((s) => {
          const meta = ENRICHMENT_COMPLETENESS_LABEL[s.completeness];
          const selectable = enrichmentSectionSelectableForRun(s);
          const on = selected.has(s.id);
          const live = sectionRun[s.id];
          const checkpoint = activeRunId ? runQ.data?.checkpoint?.sectionResults?.[s.id] : undefined;
          const runState = checkpoint?.status ?? live?.status;
          const runErr = checkpoint?.error ?? live?.error;
          const hint = enrichmentSectionDisplayHint(s, live);
          return (
            <li key={s.id} className="rounded-lg bg-surface/70 px-2.5 py-2 ring-1 ring-navy/6">
              <div className="flex items-start gap-2">
                <button
                  type="button"
                  disabled={!selectable || s.completeness === "complete" || runBusy}
                  onClick={() => toggle(s.id)}
                  className="mt-0.5 shrink-0 text-mint disabled:opacity-40"
                  aria-label={on ? "برداشتن از انتخاب" : "انتخاب برای تکمیل"}
                >
                  {on ? <CheckSquare size={16} /> : <Square size={16} />}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-black text-navy-deep">{s.label}</span>
                    <Chip tone={s.completeness === "complete" ? "growth" : s.completeness === "failed" ? "rose" : s.completeness === "stale" ? "gold" : "mist"}>
                      {meta.label}
                    </Chip>
                    <Chip tone={s.estimatedUsd && s.estimatedUsd > 0 ? "vio" : "mist"}>{enrichmentSectionCostBadge(s)}</Chip>
                    {s.recoverableFromCache && <Chip tone="sky">کش</Chip>}
                  </div>
                  <p className="mt-0.5 text-[10px] font-bold leading-5 text-mist">{hint}</p>
                  {runState && runState !== "idle" && (
                    <p className={`mt-1 text-[10px] font-extrabold leading-5 ${runState === "failed" ? "text-rose-deep" : "text-vio"}`}>
                      وضعیت اجرا:{" "}
                      {({ queued: "در صف", running: "در حال اجرا", done: "انجام شد", failed: "خطا در اجرا", skipped: "رد شد (از قبل کامل بود)", cancelled: "لغو شد" } as Record<string, string>)[runState] ?? runState}
                      {runErr?.trim() ? ` — ${runErr.trim()}` : ""}
                    </p>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="mt-3 flex flex-wrap gap-2 text-[10px] font-bold">
        <button type="button" onClick={selectActionable} className="text-vio underline">
          انتخاب همهٔ قابل اقدام
        </button>
        <button type="button" onClick={selectFailed} className="text-vio underline">
          فقط ناموفق‌ها
        </button>
      </div>

      {preview && selected.size > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-surface/60 p-2 text-[10.5px] font-bold text-navy/85">
          <div>
            <dt className="text-mist">بخش انتخاب‌شده</dt>
            <dd>{faNum(selected.size)}</dd>
          </div>
          <div>
            <dt className="text-mist">سقف درخواست</dt>
            <dd>{faNum(preview.selectedTotals.maxRequests)}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-mist">هزینهٔ تخمینی (مدل / جست‌وجو)</dt>
            <dd>
              {preview.selectedTotals.estimatedUsd === null
                ? preview.selectedTotals.unknownCostOperations > 0
                  ? "نامشخص"
                  : "$۰"
                : `$${preview.selectedTotals.estimatedUsd.toFixed(3)}`}
            </dd>
          </div>
        </dl>
      )}

      {autoPreview && autoSectionIds.length > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-vio/15 bg-vio/5 p-2 text-[10.5px] font-bold text-navy/85">
          <div className="col-span-2 text-[10px] font-black text-vio">برنامهٔ تحلیل جامع خودکار ({faNum(autoSectionIds.length)} بخش)</div>
          <div>
            <dt className="text-mist">سقف درخواست</dt>
            <dd>{faNum(autoPreview.selectedTotals.maxRequests)}</dd>
          </div>
          <div>
            <dt className="text-mist">هزینهٔ تخمینی</dt>
            <dd>
              {autoPreview.selectedTotals.estimatedUsd === null
                ? autoPreview.selectedTotals.unknownCostOperations > 0
                  ? "نامشخص"
                  : "$۰"
                : `$${autoPreview.selectedTotals.estimatedUsd.toFixed(3)}`}
            </dd>
          </div>
        </dl>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={runBusy || !autoSectionIds.length || (autoPreview != null && !autoPreview.canSubmit && !autoPreview.needsPaidConfirm)}
          onClick={() => void startAuto()}
          className="btn-triboon min-h-10 px-4 py-2.5 text-[11.5px] disabled:opacity-50"
        >
          {runAuto.isPending ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          تحلیل جامع خودکار
        </button>
        <button
          type="button"
          disabled={runBusy || !preview?.canSubmit}
          onClick={() => void startRun()}
          className="rounded-lg border border-navy/15 bg-panel px-4 py-2.5 text-[11.5px] font-extrabold text-navy disabled:opacity-50"
        >
          {run.isPending ? <Loader2 size={14} className="animate-spin" /> : null}
          اجرای انتخابی
        </button>
        <button type="button" disabled={runBusy} onClick={() => void retryFailed()} className="rounded-lg border border-navy/15 px-3 py-2 text-[11px] font-extrabold text-mist hover:text-navy">
          اجرای دوبارهٔ خطاها
        </button>
        {activeRunId && (
          <button type="button" disabled={cancel.isPending} onClick={() => cancel.mutate()} className="rounded-lg border border-navy/15 px-3 py-2 text-[11px] font-extrabold text-mist hover:text-rose-deep">
            لغو اجرا
          </button>
        )}
      </div>
      {preview && !preview.canSubmit && preview.blockReason && selected.size > 0 && (
        <p className="mt-2 text-[10.5px] font-bold text-gold-deep">{preview.blockReason}</p>
      )}
      {activeRunId && (
        <p className="mt-2 flex items-center gap-1.5 text-[10.5px] font-bold text-mist">
          <Loader2 size={12} className="animate-spin" /> اجرای #{faNum(activeRunId)} — {runQ.data?.status ?? "…"}
        </p>
      )}
    </section>
  );
}