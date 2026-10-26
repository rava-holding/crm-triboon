import { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { ChevronLeft, ChevronRight, Handshake, Pencil, Plus } from "lucide-react";
import {
  DEAL_LINE_LABELS, faNum, fmtMoney, fmtToman, isoToJalali, periodLabel, periodOfInstant, formatJalali, type DealDto, type Period,
} from "@triboon/shared";
import { api } from "../lib/api";
import { useCan } from "../lib/auth";
import { DealFormModal, type DealFormTarget } from "../components/DealForm";
import { Chip, EmptyHint, Select } from "../components/ui";

interface DealsResponse { total: number; totalAmount: number; page: number; items: DealDto[] }

/** دوره‌های اخیر از ماه جاری به عقب. */
function recentPeriods(n = 18): Period[] {
  const out: Period[] = [];
  let [y, m] = periodOfInstant(new Date()).split("-").map(Number);
  for (let i = 0; i < n; i++) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    if (--m === 0) { m = 12; y--; }
  }
  return out;
}

export function DealLinesSummary({ deal }: { deal: DealDto }) {
  return (
    <div className="flex flex-wrap gap-1">
      {deal.lines.map((l) => (
        <Chip key={l.id} tone={l.kind === "cash_received" ? "gold" : l.kind === "yektanet_panel" ? "vio" : "growth"}>
          {l.kind === "list_media" && l.listKind ? (l.listKind === "reportage" ? "رپورتاژ" : "بک‌لینک") : DEAL_LINE_LABELS[l.kind]}: {faNum(fmtMoney(l.amount))}
        </Chip>
      ))}
    </div>
  );
}

export default function DealsPage() {
  const can = useCan();
  const [period, setPeriod] = useState("");
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<DealFormTarget | null>(null);
  const periods = useMemo(recentPeriods, []);
  const q = useQuery({
    queryKey: ["deals", period, page],
    queryFn: () => api<DealsResponse>(`/deals?page=${page}${period ? `&period=${period}` : ""}`),
    placeholderData: keepPreviousData,
  });
  const pages = Math.max(1, Math.ceil((q.data?.total ?? 0) / 50));

  return (
    <div className="space-y-5">
      <section className="glass flex flex-wrap items-center gap-3 rounded-3xl p-4">
        <Select pill value={period} onChange={(v) => { setPeriod(v); setPage(1); }} ariaLabel="دورهٔ تسویه" placeholder="همهٔ دوره‌ها"
          options={[{ value: "", label: "همهٔ دوره‌ها" }, ...periods.map((p) => ({ value: p, label: periodLabel(p) }))]} />
        <div className="text-[12px] font-bold text-mist">
          {q.data ? <><b className="text-navy-deep">{faNum(q.data.total)}</b> توافق · جمع <b className="text-growth-deep">{fmtToman(q.data.totalAmount)}</b></> : "در حال بارگذاری…"}
        </div>
        {can("deals.manage") && (
          <button onClick={() => setForm({})} className="btn-triboon ms-auto px-4 py-2 text-[12px]"><Plus size={14} /> ثبت توافق</button>
        )}
      </section>

      {q.data && q.data.items.length === 0 && <EmptyHint icon={<Handshake size={22} />} text="توافقی در این دوره ثبت نشده" />}

      <div className="space-y-2.5">
        {q.data?.items.map((d) => (
          <article key={d.id} className="glass rounded-2xl p-4">
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <Link to={`/suppliers/${d.supplierId}`} className="text-[13.5px] font-black text-navy-deep hover:underline" dir="ltr">{d.supplierName}</Link>
                <p className="mt-0.5 text-[11px] font-bold text-mist">
                  {faNum(formatJalali(isoToJalali(d.dealDate)))} · {periodLabel(d.period)}
                  {d.specialist && ` · ${d.specialist}`}{d.recipientOrg && ` · برای ${d.recipientOrg}`}
                  {d.source !== "manual" && " · واردشده"}
                </p>
              </div>
              <div className="text-end">
                <div className="text-[14px] font-black text-growth-deep tabular-nums">{fmtToman(d.total)}</div>
                {d.cashPaidAmount > 0 && <div className="text-[10.5px] font-bold text-gold-deep">نقد پرداختی: {fmtToman(d.cashPaidAmount)}</div>}
              </div>
              {can("deals.manage") && (
                <button onClick={() => setForm({ deal: d })} aria-label="ویرایش" className="grid size-8 place-items-center rounded-full bg-surface text-mist hover:text-navy"><Pencil size={14} /></button>
              )}
            </div>
            <div className="mt-2.5"><DealLinesSummary deal={d} /></div>
            {(d.goods || d.note) && <p className="mt-2 text-[11.5px] font-bold leading-6 text-navy/80">{[d.goods, d.note].filter(Boolean).join(" — ")}</p>}
          </article>
        ))}
      </div>

      {pages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="btn-ghost p-2 disabled:opacity-40" aria-label="قبلی"><ChevronRight size={16} /></button>
          <span className="text-[12px] font-extrabold text-navy tabular-nums">{faNum(page)} از {faNum(pages)}</span>
          <button disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="btn-ghost p-2 disabled:opacity-40" aria-label="بعدی"><ChevronLeft size={16} /></button>
        </div>
      )}

      <DealFormModal target={form} onClose={() => setForm(null)} />
    </div>
  );
}
