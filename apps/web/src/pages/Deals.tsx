import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { Check, ChevronLeft, ChevronRight, Clock, Handshake, Pencil, Plus, Replace, Search, Trash2 } from "lucide-react";
import {
  DEAL_LINE_LABELS, faNum, fmtAgo, fmtMoney, fmtShort, fmtToman, isoToJalali, periodLabel, periodOfInstant, formatJalali, type DealDto, type PendingDealDto, type Period,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useApp } from "../lib/store";
import { useCan } from "../lib/auth";
import { DealFormModal, SupplierPicker, type DealFormTarget } from "../components/DealForm";
import { Chip, EmptyHint, Select } from "../components/ui";
import { useConfirm } from "../components/ConfirmDialog";

interface DealsResponse { total: number; totalAmount: number; page: number; specialists?: { id: string; name: string }[]; items: DealDto[] }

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
  const [specialist, setSpecialist] = useState("");
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<DealFormTarget | null>(null);
  const [review, setReview] = useState(false);
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => { const t = setTimeout(() => { setTerm(search.trim()); setPage(1); }, 300); return () => clearTimeout(t); }, [search]);
  const periods = useMemo(recentPeriods, []);
  const pendingReview = useQuery({ queryKey: ["deals", "review"], queryFn: () => api<DealDto[]>("/deals/review"), enabled: can("deals.view") });
  const pendingDetails = useQuery({ queryKey: ["deals", "pending"], queryFn: () => api<PendingDealDto[]>("/deals/pending"), enabled: can("deals.view") });
  const q = useQuery({
    queryKey: ["deals", period, specialist, page, term],
    queryFn: () => api<DealsResponse>(`/deals?page=${page}${period ? `&period=${period}` : ""}${specialist ? `&specialistId=${specialist}` : ""}${term ? `&q=${encodeURIComponent(term)}` : ""}`),
    placeholderData: keepPreviousData,
  });
  const qc = useQueryClient();
  const { toast } = useApp();
  const confirm = useConfirm();
  const remove = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => api(`/deals/${id}`, { method: "DELETE", body: { reason } }),
    onSuccess: () => { for (const k of ["deals", "credits", "suppliers", "dashboard", "leads", "commissions"]) qc.invalidateQueries({ queryKey: [k] }); toast("توافق حذف شد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "حذف نشد", "danger"),
  });
  const askDelete = async (d: DealDto) => {
    const reason = await confirm.reason({
      title: "توافق حذف شود؟", danger: true, confirmLabel: "حذف توافق",
      message: <>توافق <b>{d.supplierName}</b> به مبلغ <b>{fmtToman(d.total)}</b> ({periodLabel(d.period)}) و اعتبارهای ثبت‌شده‌اش حذف می‌شود و کمیسیون این ماه دوباره محاسبه می‌شود. اگر فقط عددی اشتباه است، به‌جای حذف ویرایشش کنید.</>,
      reason: { label: "دلیل حذف", placeholder: "مثلاً ثبت تکراری" },
    });
    if (reason) remove.mutate({ id: d.id, reason });
  };
  const pages = Math.max(1, Math.ceil((q.data?.total ?? 0) / 50));

  return (
    <div className="space-y-5">
      <section className="glass flex flex-wrap items-center gap-3 rounded-3xl p-4">
        <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
          <Search size={14} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="جست‌وجوی تأمین‌کننده یا دامنه" aria-label="جست‌وجوی تأمین‌کننده" className="field rounded-full! py-2! pr-10! text-[12px]" />
        </div>
        <Select pill value={period} onChange={(v) => { setPeriod(v); setPage(1); }} ariaLabel="دورهٔ تسویه" placeholder="همهٔ دوره‌ها"
          options={[{ value: "", label: "همهٔ دوره‌ها" }, ...periods.map((p) => ({ value: p, label: periodLabel(p) }))]} />
        {(q.data?.specialists?.length ?? 0) > 1 && (
          <Select pill value={specialist} onChange={(v) => { setSpecialist(v); setPage(1); }} ariaLabel="کارشناس" placeholder="همهٔ کارشناس‌ها"
            options={[{ value: "", label: "همهٔ کارشناس‌ها" }, ...q.data!.specialists!.map((u) => ({ value: u.id, label: u.name }))]} />
        )}
        <div className="text-[12px] font-bold text-mist">
          {q.data ? <><b className="text-navy-deep">{faNum(q.data.total)}</b> توافق · جمع <b className="text-growth-deep">{fmtToman(q.data.totalAmount)}</b></> : "در حال بارگذاری…"}
        </div>
        {can("deals.manage") && (
          <button onClick={() => setForm({})} className="btn-triboon ms-auto px-4 py-2 text-[12px]"><Plus size={14} /> ثبت توافق</button>
        )}
      </section>

      {(pendingDetails.data?.length ?? 0) > 0 && (() => {
        const list = pendingDetails.data!;
        const estSum = list.reduce((s, p) => s + (p.wonEstimatedAmount ?? 0), 0);
        return (
          <section className="rounded-3xl border border-amber-500/35 bg-amber-500/[0.06] p-4">
            <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="grid size-7 place-items-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300"><Clock size={15} /></span>
                <h2 className="text-[13px] font-black text-navy-deep">در انتظار ثبت جزئیات ({faNum(list.length)})</h2>
                {estSum > 0 && (
                  <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-800 tabular-nums dark:text-amber-300">
                    حدود {fmtShort(estSum)}
                  </span>
                )}
              </div>
              <p className="text-[10.5px] font-bold text-mist">توافق‌های موفق پایپ‌لاین که هنوز مبالغ و جزئیاتشان ثبت نشده</p>
            </header>
            <div className="space-y-2">
              {list.map((p) => (
                <article key={p.leadId} className="flex flex-wrap items-center gap-3 rounded-2xl border border-navy/8 bg-panel px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link to={`/suppliers/${p.supplierId}`} className="text-[13px] font-black text-navy-deep hover:underline" dir="auto">{p.supplierName}</Link>
                      <span className="text-[11px] font-bold text-mist">· {p.requestTitle}</span>
                      {p.organization && <span className="rounded-md bg-surface px-1.5 py-0.5 text-[9.5px] font-extrabold text-mist">{p.organization}</span>}
                    </div>
                    <p className="mt-0.5 text-[10.5px] font-bold text-mist">
                      {p.owner ?? "بدون کارشناس"}
                      {p.wonAt && ` · ${fmtAgo(p.wonAt)} موفق شد`}
                    </p>
                    {p.wonNote && <p className="mt-1 text-[11px] font-bold text-navy/85">{p.wonNote}</p>}
                  </div>
                  {p.wonEstimatedAmount ? (
                    <div className="text-end">
                      <span className="block text-[9.5px] font-bold text-mist">برآورد تقریبی</span>
                      <span className="text-[13px] font-black text-growth-deep tabular-nums">~{fmtToman(p.wonEstimatedAmount)}</span>
                    </div>
                  ) : null}
                  {can("deals.manage") && (
                    <button
                      type="button"
                      onClick={() => setForm({
                        supplier: { id: p.supplierId, name: p.supplierName },
                        leadId: p.leadId,
                        initialAmount: p.wonEstimatedAmount ?? p.estimatedValue,
                        initialNote: p.wonNote,
                      })}
                      className="btn-triboon shrink-0 px-3.5 py-2 text-[11.5px]"
                    >
                      <Handshake size={14} /> ثبت جزئیات
                    </button>
                  )}
                </article>
              ))}
            </div>
          </section>
        );
      })()}

      {(pendingReview.data?.length ?? 0) > 0 && (
        <button onClick={() => setReview((r) => !r)}
          className="flex w-full items-center justify-between rounded-2xl border border-gold/40 bg-gold/10 px-4 py-3 text-start text-[12px] font-extrabold text-gold-deep">
          <span>{faNum(pendingReview.data!.length)} توافق واردشده نیاز به بازبینی نام تأمین‌کننده دارد (تطبیق دقیق نبوده)</span>
          <span className="text-[11px]">{review ? "بستن" : "بازبینی"}</span>
        </button>
      )}
      {review && pendingReview.data && <ReviewList items={pendingReview.data} />}

      {q.data && q.data.items.length === 0 && (term || (pendingDetails.data?.length ?? 0) === 0) && <EmptyHint icon={<Handshake size={22} />} text={term ? `توافقی با «${term}» پیدا نشد` : "توافقی در این دوره ثبت نشده"} />}

      <div className="space-y-2.5">
        {q.data?.items.map((d) => (
          <article key={d.id} className="glass rounded-2xl p-4">
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <Link to={`/suppliers/${d.supplierId}`} className="text-[13.5px] font-black text-navy-deep hover:underline" dir="auto">{d.supplierName}</Link>
                <p className="mt-0.5 text-[11px] font-bold text-mist">
                  {faNum(formatJalali(isoToJalali(d.dealDate)))} · {periodLabel(d.period)}
                  {d.specialist && ` · ${d.specialist}`}{d.recipientOrgNames.length > 0 && ` · برای ${d.recipientOrgNames.join("، ")}`}
                  {d.source !== "manual" && " · واردشده"}
                </p>
              </div>
              <div className="text-end">
                <div className="text-[14px] font-black text-growth-deep tabular-nums">{fmtToman(d.total)}</div>
                {d.cashPaidAmount > 0 && <div className="text-[10.5px] font-bold text-gold-deep">نقد پرداختی: {fmtToman(d.cashPaidAmount)}</div>}
              </div>
              <span className="flex items-center gap-1.5">
                {can("deals.manage") && (
                  <button onClick={() => setForm({ deal: d })} aria-label={`ویرایش توافق ${d.supplierName}`} title="ویرایش" className="grid size-8 place-items-center rounded-full bg-surface text-mist transition hover:text-navy"><Pencil size={14} /></button>
                )}
                {can("deals.delete") && (
                  <button onClick={() => void askDelete(d)} aria-label={`حذف توافق ${d.supplierName}`} title="حذف (با دلیل)" className="grid size-8 place-items-center rounded-full bg-surface text-mist transition hover:bg-rose-soft/10 hover:text-rose-soft"><Trash2 size={14} /></button>
                )}
              </span>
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

/* ---------- بازبینی تطبیق نام ---------- */
function ReviewList({ items }: { items: DealDto[] }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const can = useCan();
  const [moving, setMoving] = useState<string | null>(null);
  const done = () => { for (const k of ["deals", "credits", "suppliers"]) qc.invalidateQueries({ queryKey: [k] }); };
  const review = useMutation({
    mutationFn: ({ id, supplierId }: { id: string; supplierId?: string }) => api(`/deals/${id}/review`, { method: "POST", body: { supplierId } }),
    onSuccess: () => { done(); setMoving(null); toast("بازبینی ثبت شد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ثبت نشد", "danger"),
  });
  return (
    <div className="space-y-2.5 rounded-3xl border border-gold/30 p-3">
      {items.map((d) => (
        <article key={d.id} className="glass rounded-2xl p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-black text-navy-deep" dir="auto">{d.supplierName}</div>
              <p className="mt-0.5 text-[10.5px] font-bold text-mist">
                {d.matchConfidence === "new" ? "تأمین‌کنندهٔ تازه از روی نام ساخته شد" : "فقط با نام تطبیق خورده، نه دامنه"} · {fmtToman(d.total)} · {faNum(formatJalali(isoToJalali(d.dealDate)))}
              </p>
              {d.goods && <p className="mt-1 text-[11px] font-bold text-navy/80">{d.goods}</p>}
            </div>
            {can("deals.manage") && (
              <div className="flex gap-2">
                <button onClick={() => review.mutate({ id: d.id })} disabled={review.isPending} className="btn-ghost px-3 py-1.5 text-[11px] text-growth-deep!"><Check size={13} /> درست است</button>
                <button onClick={() => setMoving(moving === d.id ? null : d.id)} className="btn-ghost px-3 py-1.5 text-[11px]"><Replace size={13} /> تغییر تأمین‌کننده</button>
              </div>
            )}
          </div>
          {moving === d.id && (
            <div className="mt-3 border-t border-navy/8 pt-3">
              <SupplierPicker onPick={(s) => review.mutate({ id: d.id, supplierId: s.id })} />
            </div>
          )}
        </article>
      ))}
    </div>
  );
}
