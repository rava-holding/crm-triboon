import {
  scoreExternalCompositeFromSeoFacts, offpageNoData, OFFPAGE_PROVIDER_IDS,
  faNum,
  type OffpageProviderId,
  type OffpageProviderRun,
  type OffpageProviderRuns,
  type SeoFacts,
} from "@triboon/shared";

const LABELS: Record<OffpageProviderId, string> = {
  serper_search: "Serper",
  open_pagerank: "Open PageRank",
  ahrefs_dr: "Ahrefs DR",
  openpagescore: "OpenPageScore",
};

const STATE_FA: Record<NonNullable<OffpageProviderRun["state"]>, string> = {
  pending: "در انتظار",
  running: "در حال اجرا",
  completed: "تکمیل",
  partial: "ناقص",
  failed: "ناموفق",
  skipped: "رد شده",
  retry_pending: "در انتظار تلاش مجدد",
};

function metricForProvider(id: OffpageProviderId, facts: SeoFacts | null | undefined): string {
  if (!facts) return "—";
  switch (id) {
    case "serper_search":
      return facts.referringHosts != null ? `${faNum(facts.referringHosts)} میزبان` : "—";
    case "open_pagerank":
      return facts.opr != null ? faNum(facts.opr) : "—";
    case "ahrefs_dr":
      return facts.ahrefsDr != null ? faNum(facts.ahrefsDr) : "—";
    case "openpagescore":
      return facts.opsProfileScore != null ? faNum(facts.opsProfileScore) : "—";
    default:
      return "—";
  }
}

export function OffpageProvidersPanel({ facts }: { facts?: SeoFacts | null }) {
  const runs: OffpageProviderRuns = facts?.offpageProviders ?? {};
  const analyzedAt = facts?.offpageAnalyzedAt;
  const composite = scoreExternalCompositeFromSeoFacts(facts);
  const note = facts?.offpageCoverageNote;

  return (
    <div className="space-y-3 rounded-xl border border-navy/10 bg-surface/40 p-3 text-xs">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-extrabold text-navy-deep">تحلیل یکپارچهٔ خارجی</p>
        {composite != null && (
          <p className="font-black text-vio">امتیاز {faNum(composite)} از ۱۰۰</p>
        )}
      </div>
      {analyzedAt && (
        <p className="text-mist">تکمیل: {new Date(analyzedAt).toLocaleString("fa-IR")}</p>
      )}
      {note && <p className="font-bold text-gold-deep">{note}</p>}
      <table className="w-full text-right text-[11px]">
        <thead>
          <tr className="text-mist">
            <th className="pb-1 font-bold">ابزار</th>
            <th className="pb-1 font-bold">وضعیت</th>
            <th className="pb-1 font-bold">داده</th>
          </tr>
        </thead>
        <tbody>
          {OFFPAGE_PROVIDER_IDS.map((id) => {
            const run = runs[id];
            const live = run?.state === "running" || run?.state === "pending" || (run?.state === "retry_pending" && !!facts?.authorityPending);
            return (
              <tr key={id} className="border-t border-navy/5">
                <td className="py-1.5 font-bold text-navy">{LABELS[id]}</td>
                <td className={`py-1.5 font-bold ${live ? "text-vio" : run?.state === "failed" ? "text-gold-deep" : "text-navy-deep"}`}>
                  {offpageNoData(run) ? "امتیاز موجود نیست" : run?.state === "retry_pending" && !live ? "نیازمند تلاش مجدد" : run?.state ? STATE_FA[run.state] : "—"}
                  {!offpageNoData(run) && run?.message && <span className="mt-0.5 block font-medium text-mist">{run.message}</span>}
                </td>
                <td className="py-1.5 font-black text-navy-deep">{metricForProvider(id, facts)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}