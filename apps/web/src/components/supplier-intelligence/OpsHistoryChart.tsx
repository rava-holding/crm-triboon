import { faNum, type OpsHistoryPoint } from "@triboon/shared";

/** نمودار ساده تاریخچه دامنه‌های لینک‌دهنده (domainsIn) از OpenPageScore */
export function OpsHistoryChart({ history }: { history: OpsHistoryPoint[] }) {
  const points = history.filter((p) => p.domainsIn != null || p.present);
  if (!points.length) {
    return <p className="text-[11px] font-bold text-mist">دادهٔ تاریخچهٔ دامنهٔ لینک‌دهنده در گزارش OPS نیست.</p>;
  }
  const max = Math.max(...points.map((p) => p.domainsIn ?? 0), 1);
  return (
    <div className="space-y-2">
      <div className="flex h-28 items-end gap-0.5 rounded-lg bg-surface/60 p-2" role="img" aria-label="نمودار تاریخچه دامنه‌های لینک‌دهنده">
        {points.map((p) => {
          const h = p.domainsIn != null ? Math.max(4, Math.round((p.domainsIn / max) * 100)) : p.present ? 8 : 2;
          return (
            <div key={p.period} className="flex min-w-0 flex-1 flex-col items-center gap-1">
              <div
                className={`w-full max-w-[1.25rem] rounded-t ${p.domainsIn != null ? "bg-sky/70" : p.present ? "bg-mist/40" : "bg-navy/10"}`}
                style={{ height: `${h}%` }}
                title={p.domainsIn != null ? `${p.period}: ${faNum(p.domainsIn)} دامنه` : p.period}
              />
              <span className="truncate text-[7px] font-bold text-mist" dir="ltr">
                {p.period.slice(-5)}
              </span>
            </div>
          );
        })}
      </div>
      <p className="text-[10px] font-bold text-mist">
        محور عمودی: تعداد دامنه‌های لینک‌دهنده در هر دورهٔ Common Crawl (نه تعداد بک‌لینک فعال سایت).
      </p>
    </div>
  );
}