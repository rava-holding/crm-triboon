import { useEffect, useMemo, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import {
  ENRICHMENT_COMPLETENESS_LABEL,
  ENRICHMENT_DISCOVERY_ALIGNED_BILLING,
  enrichmentRunPreview,
  faNum,
  type CandidateEnrichmentState,
  type EnrichmentCompletionPlan,
  type EnrichmentSectionId,
} from "@triboon/shared";
import { api, ApiError } from "../../lib/api";
import { useApp } from "../../lib/store";
import { Chip } from "../ui";

type EnrichmentApi = {
  enrichment: CandidateEnrichmentState;
  plan: EnrichmentCompletionPlan;
  activeRunId: number | null;
};

type RunStatus = {
  id: number;
  status: string;
  checkpoint?: { sectionResults?: Partial<Record<EnrichmentSectionId, { status: string; error?: string | null }>> };
};

/** وضعیت تکمیل خودکار — بدون دکمهٔ اجرا؛ ناقص‌ها در پس‌زمینه پر می‌شوند. */
export function CandidateEnrichmentPanel({ requestId, candidateId }: { requestId: number; candidateId: number }) {
  const { toast } = useApp();
  const qc = useQueryClient();
  const runGeneration = useRef(0);

  const status = useQuery({
    queryKey: ["candidate-enrichment", requestId, candidateId],
    queryFn: () => api<EnrichmentApi>(`/discovery/${requestId}/candidates/${candidateId}/enrichment`),
    enabled: requestId > 0 && candidateId > 0,
    refetchInterval: (q) => (q.state.data?.activeRunId ? 2500 : 8000),
  });

  const activeRunId = status.data?.activeRunId ?? null;
  const runQ = useQuery({
    queryKey: ["candidate-enrichment-run", requestId, candidateId, activeRunId],
    queryFn: () => api<RunStatus>(`/discovery/${requestId}/candidates/${candidateId}/enrichment/runs/${activeRunId}`),
    enabled: !!activeRunId,
    refetchInterval: 2000,
  });

  useEffect(() => {
    const st = runQ.data?.status;
    if (st === "done" || st === "failed" || st === "cancelled") {
      runGeneration.current += 1;
      void qc.invalidateQueries({ queryKey: ["candidate-enrichment", requestId, candidateId] });
      void qc.invalidateQueries({ queryKey: ["discovery", requestId] });
    }
  }, [runQ.data?.status, candidateId, qc, requestId]);

  const plan = status.data?.plan;
  const sectionRun = status.data?.enrichment.sections ?? {};

  const autoSectionIds = useMemo((): EnrichmentSectionId[] => {
    if (!plan) return [];
    return plan.sections
      .filter((s) => {
        if (s.completeness === "complete" || s.completeness === "unavailable") return false;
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

  const runAuto = useMutation({
    mutationFn: () =>
      api<{ jobId: number | null; sections: EnrichmentSectionId[] }>(
        `/discovery/${requestId}/candidates/${candidateId}/enrichment/run-auto`,
        { method: "POST", body: { rescore: true } },
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["candidate-enrichment", requestId, candidateId] });
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "تکمیل خودکار ناموفق بود", "danger"),
  });

  const pendingGen = useRef(-1);
  useEffect(() => {
    if (!plan || activeRunId || runAuto.isPending) return;
    const needsWork = plan.sections.some((s) => {
      if (s.completeness === "complete" || s.completeness === "unavailable") return false;
      if (["failed", "not_checked", "incomplete", "stale"].includes(s.completeness)) return true;
      return sectionRun[s.id]?.status === "failed";
    });
    if (!needsWork || !autoSectionIds.length) return;
    if (autoPreview && !autoPreview.canSubmit && autoPreview.blockReason) return;
    if (pendingGen.current === runGeneration.current) return;
    pendingGen.current = runGeneration.current;
    runAuto.mutate();
  }, [
    plan,
    activeRunId,
    autoPreview,
    autoSectionIds.length,
    candidateId,
    requestId,
    runAuto,
    sectionRun,
  ]);

  useEffect(() => {
    pendingGen.current = -1;
    runGeneration.current = 0;
  }, [candidateId, requestId]);

  if (status.isLoading) {
    return (
      <p className="flex items-center gap-1.5 text-[10px] font-bold text-mist">
        <Loader2 size={11} className="animate-spin" /> در حال آماده‌سازی تکمیل خودکار…
      </p>
    );
  }
  if (status.isError || !plan) return null;

  const busy = !!activeRunId || runAuto.isPending;
  const completeN = plan.sections.filter((s) => s.completeness === "complete").length;
  const totalN = plan.sections.length;

  return (
    <section className="rounded-xl border border-navy/8 bg-panel/50 px-3 py-2.5" aria-label="تکمیل خودکار اطلاعات">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[10.5px] font-black text-navy-deep">
          تکمیل خودکار
          <span className="ms-1.5 font-bold text-mist">
            {faNum(completeN)}/{faNum(totalN)} بخش
          </span>
        </p>
        {busy ? (
          <span className="inline-flex items-center gap-1 text-[9.5px] font-extrabold text-vio">
            <Loader2 size={11} className="animate-spin" />
            {activeRunId ? `در حال اجرا (#${faNum(activeRunId)})` : "در صف…"}
          </span>
        ) : completeN >= totalN ? (
          <Chip tone="growth">کامل</Chip>
        ) : (
          <span className="text-[9.5px] font-bold text-mist">بخش‌های ناقص در پس‌زمینه پر می‌شوند</span>
        )}
      </div>
      <ul className="mt-2 grid gap-1 sm:grid-cols-2">
        {plan.sections.map((s) => {
          const meta = ENRICHMENT_COMPLETENESS_LABEL[s.completeness];
          const live = sectionRun[s.id];
          const checkpoint = activeRunId ? runQ.data?.checkpoint?.sectionResults?.[s.id] : undefined;
          const runState = checkpoint?.status ?? live?.status;
          const running = runState === "queued" || runState === "running";
          return (
            <li key={s.id} className="flex items-center justify-between gap-2 rounded-lg bg-surface/60 px-2 py-1 text-[9.5px] font-bold">
              <span className="min-w-0 truncate text-navy-deep">{s.label}</span>
              <span className="flex shrink-0 items-center gap-1">
                {running ? <Loader2 size={10} className="animate-spin text-vio" /> : null}
                <Chip tone={s.completeness === "complete" ? "growth" : s.completeness === "failed" ? "rose" : "mist"}>
                  {running ? "تکمیل در پس‌زمینه" : meta.label}
                </Chip>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}