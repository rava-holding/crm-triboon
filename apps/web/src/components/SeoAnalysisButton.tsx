import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Gauge, Loader2 } from "lucide-react";
import {
  ENRICHMENT_SECTION_IDS,
  faNum,
  fmtUsdExact,
  type EnrichmentSectionId,
  type SeoAnalysisPart,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useApp } from "../lib/store";

const PART_LABELS: Record<SeoAnalysisPart, string> = {
  on_page: "سئوی داخلی",
  off_page: "سئوی خارجی",
  technical: "سئوی تکنیکال",
};

type StartResult = { jobId: number; sections: string[]; skippedPaid: string[]; reused?: boolean };

type PlanDto = {
  parts: SeoAnalysisPart[];
  sections: { id: EnrichmentSectionId; label: string; completeness: string; requiresPaidApproval: boolean; estimatedUsd: number | null }[];
  runSections: EnrichmentSectionId[];
  skippedPaid: EnrichmentSectionId[];
  preview: { canSubmit: boolean; blockReason: string | null; selectedTotals: { estimatedUsd: number | null; freeOperations: number; paidOperations: number } };
  activeRunId: number | null;
  analyzedAt: string | null;
  enabledTools: Partial<Record<SeoAnalysisPart, { id: string; label: string }[]>>;
};

type RunDto = {
  status: string;
  checkpoint?: { sectionResults?: Record<string, { status: string; error?: string | null }> };
};

const sectionLabels: Record<string, string> = Object.fromEntries(
  ENRICHMENT_SECTION_IDS.map((id) => [id, id]),
);

export function SeoAnalysisButton({
  requestId,
  candidateId,
  analyzedAt,
  onViewStored,
}: {
  requestId: number;
  candidateId: number;
  analyzedAt?: string | null;
  onViewStored?: () => void;
}) {
  const { toast } = useApp();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<SeoAnalysisPart[]>(["on_page", "off_page", "technical"]);
  const [jobId, setJobId] = useState<number | null>(null);

  const partsKey = picked.slice().sort().join(",");

  const enrichBoot = useQuery({
    queryKey: ["enrichment-boot", requestId, candidateId],
    queryFn: () => api<{ activeRunId: number | null }>(`/discovery/${requestId}/candidates/${candidateId}/enrichment`),
    staleTime: 30_000,
  });

  useEffect(() => {
    if (jobId == null && enrichBoot.data?.activeRunId) setJobId(enrichBoot.data.activeRunId);
  }, [enrichBoot.data?.activeRunId, jobId]);

  const planQ = useQuery({
    queryKey: ["seo-analysis-plan", requestId, candidateId, partsKey],
    queryFn: () => api<PlanDto>(`/discovery/${requestId}/candidates/${candidateId}/seo-analysis/plan?parts=${encodeURIComponent(partsKey)}`),
    enabled: open,
  });

  const runQ = useQuery({
    queryKey: ["seo-analysis-run", requestId, candidateId, jobId],
    queryFn: () => api<RunDto>(`/discovery/${requestId}/candidates/${candidateId}/enrichment/runs/${jobId}`),
    enabled: jobId != null,
    refetchInterval: (q) => (q.state.data && ["done", "failed", "cancelled"].includes(q.state.data.status) ? false : 2000),
  });

  const start = useMutation({
    mutationFn: (opts: { parts: SeoAnalysisPart[]; force?: boolean }) =>
      api<StartResult>(`/discovery/${requestId}/candidates/${candidateId}/seo-analysis`, {
        method: "POST",
        body: { parts: opts.parts, force: opts.force === true },
      }),
    onSuccess: (res) => {
      setJobId(res.jobId);
      setOpen(false);
      if (res.skippedPaid.length) toast("بخش اعتباری بدون مجوز اجرا نشد؛ بخش‌های رایگان ادامه یافتند", "info");
      else toast(res.reused ? "همان تحلیل هنوز در صف است" : "تحلیل سئو شروع شد", "success");
      void qc.invalidateQueries({ queryKey: ["discovery", requestId] });
      void qc.invalidateQueries({ queryKey: ["enrichment-boot", requestId, candidateId] });
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "شروع تحلیل ناموفق بود", "danger"),
  });

  const cancel = useMutation({
    mutationFn: () => api(`/discovery/${requestId}/candidates/${candidateId}/enrichment/runs/${jobId}/cancel`, { method: "POST" }),
    onSuccess: () => {
      toast("تحلیل لغو شد؛ نتیجه‌های تمام‌شده حفظ می‌شوند", "info");
      void qc.invalidateQueries({ queryKey: ["discovery", requestId] });
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "لغو ناموفق بود", "danger"),
  });

  const status = runQ.data?.status;
  const running = status === "queued" || status === "running" || start.isPending;
  const sectionProgress = runQ.data?.checkpoint?.sectionResults ?? null;

  const costHint = useMemo(() => {
    const usd = planQ.data?.preview.selectedTotals.estimatedUsd;
    if (usd == null) return "هزینهٔ دلاری قطعی نیست؛ ابزارهای رایگان بدون مجوز پولی اجرا می‌شوند";
    if (usd <= 0) return "فقط عملیات رایگان / کش";
    return `برآورد حداکثر ${fmtUsdExact(usd)} برای بخش‌های انتخاب‌شده`;
  }, [planQ.data]);

  const lastAt = planQ.data?.analyzedAt ?? analyzedAt;

  return (
    <div className="border-t border-navy/[0.06] pt-2" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-ghost px-2.5 py-1 text-[10.5px]" onClick={() => setOpen((v) => !v)}>
          <Gauge size={13} /> تحلیل سئو
        </button>
        {lastAt && !running && <span className="text-[10px] font-bold text-mist">آخرین تحلیل: {new Date(lastAt).toLocaleDateString("fa-IR")}</span>}
        {lastAt && onViewStored && !running && (
          <button type="button" className="text-[10px] font-extrabold text-vio" onClick={onViewStored}>مشاهده در پروفایل</button>
        )}
      </div>

      {running && (
        <div className="mt-2 space-y-1 rounded-xl bg-navy/[0.04] p-2">
          <p className="text-[10px] font-black text-navy">در حال اجرا · {status ?? "…"}</p>
          {sectionProgress &&
            Object.entries(sectionProgress).map(([id, row]) => (
              <p key={id} className="text-[10px] font-bold text-mist">
                {planQ.data?.sections.find((s) => s.id === id)?.label ?? sectionLabels[id] ?? id}:{" "}
                <span className={row.status === "done" ? "text-growth-deep" : row.status === "failed" ? "text-rose-soft" : "text-navy"}>{row.status}</span>
              </p>
            ))}
          <button type="button" className="btn-ghost px-2 py-0.5 text-[10px] text-rose-soft" disabled={cancel.isPending} onClick={() => cancel.mutate()}>لغو</button>
        </div>
      )}

      {status === "done" && !open && <p className="mt-1 text-[10px] font-bold text-growth-deep">تحلیل تمام شد</p>}
      {status === "failed" && !open && (
        <button type="button" className="mt-1 text-[10px] font-extrabold text-rose-soft" onClick={() => start.mutate({ parts: picked, force: true })}>تلاش مجدد</button>
      )}

      {open && (
        <div className="mt-2 space-y-2 rounded-2xl border border-navy/10 bg-panel p-3 text-start shadow-lg" role="dialog" aria-label="انتخاب تحلیل سئو">
          <p className="text-[11px] font-black text-navy-deep">بخش‌های تحلیل</p>
          {(["on_page", "off_page", "technical"] as const).map((p) => (
            <label key={p} className="flex items-start gap-2 text-[10.5px] font-bold text-navy">
              <input
                type="checkbox"
                checked={picked.includes(p)}
                onChange={(e) => setPicked((cur) => (e.target.checked ? [...cur, p] : cur.filter((x) => x !== p)))}
              />
              <span>
                <span className="font-black">{PART_LABELS[p]}</span>
                {planQ.data?.enabledTools?.[p]?.length ? (
                  <span className="mt-0.5 block font-bold text-mist">
                    ابزار: {planQ.data.enabledTools[p].map((t) => t.label).join("، ")}
                  </span>
                ) : null}
              </span>
            </label>
          ))}

          {planQ.isLoading && <p className="text-[10px] text-mist">بارگذاری برنامه…</p>}
          {planQ.data && (
            <ul className="space-y-0.5 text-[10px] font-bold text-mist">
              {planQ.data.sections.map((s) => (
                <li key={s.id}>
                  {s.label}: {s.completeness === "complete" ? "ذخیره‌شده" : "نیاز به اجرا"}
                  {s.requiresPaidApproval ? " · اعتباری" : ""}
                </li>
              ))}
            </ul>
          )}
          <p className="text-[10px] font-bold text-mist">{costHint}</p>
          {planQ.data?.skippedPaid.length ? (
            <p className="text-[10px] font-bold text-gold">بدون مجوز پولی اجرا نمی‌شود: {planQ.data.skippedPaid.join("، ")}</p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!picked.length || start.isPending || planQ.data?.runSections.length === 0}
              className="btn-triboon px-3 py-1.5 text-[11px] disabled:opacity-50"
              onClick={() => start.mutate({ parts: picked })}
              title={planQ.data?.runSections.length === 0 ? "بخش قابل اجرا بدون مجوز پولی نیست" : planQ.data?.preview.blockReason ?? undefined}
            >
              {start.isPending ? <Loader2 size={12} className="animate-spin" /> : null}
              شروع {faNum(picked.length)} بخش
            </button>
            <button type="button" className="btn-ghost px-3 py-1.5 text-[11px]" onClick={() => start.mutate({ parts: ["on_page", "off_page", "technical"] })}>هر سه بخش</button>
            {planQ.data?.sections.some((s) => s.completeness === "complete") && (
              <button type="button" className="btn-ghost px-3 py-1.5 text-[11px]" onClick={() => start.mutate({ parts: picked })}>به‌روزرسانی انتخاب‌شده</button>
            )}
            <button type="button" className="btn-ghost px-3 py-1.5 text-[11px]" onClick={() => setOpen(false)}>بستن</button>
          </div>
        </div>
      )}
    </div>
  );
}