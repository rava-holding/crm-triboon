import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../lib/api";
import { useApp } from "../lib/store";
import { faNum } from "@triboon/shared";

type EnrichmentStatus = {
  plan: { totals: { sectionsComplete: number; sectionsActionable: number; paidOperations: number } };
  activeRunId: number | null;
};

/** اتصال حداقلی API فاز ۴ — UI نهایی در فاز ۶ */
export function CandidateEnrichmentDevPanel({ requestId, candidateId }: { requestId: number; candidateId: number }) {
  const { toast } = useApp();
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ["candidate-enrichment", requestId, candidateId],
    queryFn: () => api<EnrichmentStatus>(`/discovery/${requestId}/candidates/${candidateId}/enrichment`),
    enabled: requestId > 0 && candidateId > 0,
  });
  const run = useMutation({
    mutationFn: () =>
      api<{ jobId: number }>(`/discovery/${requestId}/candidates/${candidateId}/enrichment/run`, {
        method: "POST",
        body: { sections: ["open_page_score", "broken_links"], rescore: false },
      }),
    onSuccess: () => {
      toast("تکمیل اطلاعات در صف اجراست", "success");
      void qc.invalidateQueries({ queryKey: ["candidate-enrichment", requestId, candidateId] });
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "اجرای تکمیل ناموفق بود", "danger"),
  });
  const t = status.data?.plan.totals;
  return (
    <div className="rounded-xl border border-dashed border-mist/40 bg-surface/50 p-3">
      <h4 className="text-[10.5px] font-black tracking-wide text-mist">تکمیل مستقل (فاز ۴ — تست)</h4>
      {status.isLoading ? <p className="mt-1 text-[11px] text-mist">در حال بارگذاری برنامه…</p> : null}
      {t ? (
        <p className="mt-1 text-[11px] font-bold text-navy">
          کامل: {faNum(t.sectionsComplete)} · قابل اقدام: {faNum(t.sectionsActionable)} · پولی: {faNum(t.paidOperations)}
          {status.data?.activeRunId ? ` · اجرا #${faNum(status.data.activeRunId)}` : ""}
        </p>
      ) : null}
      <button
        type="button"
        disabled={run.isPending || !!status.data?.activeRunId}
        onClick={() => run.mutate()}
        className="mt-2 rounded-lg bg-navy px-3 py-1.5 text-[11px] font-extrabold text-white disabled:opacity-50"
      >
        {run.isPending ? "در حال ارسال…" : "تکمیل OPS + لینک خراب (رایگان)"}
      </button>
    </div>
  );
}