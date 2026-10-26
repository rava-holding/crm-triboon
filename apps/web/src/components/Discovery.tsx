import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams, Link } from "react-router";
import { Check, ExternalLink, ListPlus, Radar, Search, X } from "lucide-react";
import { faNum, fmtShort, type CandidateDto, type RequestDetailDto, type RequestItemDto } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useApp } from "../lib/store";
import { Chip, DetailModeToggle, Drawer, EmptyHint, ScoreRing, Select } from "./ui";

export default function Discovery() {
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useApp();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<CandidateDto | null>(null);

  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 300); return () => clearTimeout(t); }, [q]);

  const requests = useQuery({ queryKey: ["requests"], queryFn: () => api<RequestItemDto[]>("/requests") });
  const requestId = Number(params.get("request")) || requests.data?.[0]?.id;
  const req = useQuery({ queryKey: ["requests", requestId], queryFn: () => api<RequestDetailDto>(`/requests/${requestId}`), enabled: !!requestId });
  const cands = useQuery({
    queryKey: ["requests", requestId, "candidates", debounced],
    queryFn: () => api<CandidateDto[]>(`/requests/${requestId}/candidates${debounced ? `?q=${encodeURIComponent(debounced)}` : ""}`),
    enabled: !!requestId, placeholderData: keepPreviousData,
  });

  useEffect(() => setPicked(new Set()), [requestId]);

  const add = useMutation({
    mutationFn: (ids: string[]) => api<{ added: number; skipped: number }>(`/requests/${requestId}/leads`, { method: "POST", body: { supplierIds: ids } }),
    onSuccess: (r) => {
      for (const k of ["requests", "leads", "dashboard"]) qc.invalidateQueries({ queryKey: [k] });
      setPicked(new Set()); setDetail(null);
      toast(`${faNum(r.added)} تأمین‌کننده به پایپ‌لاین اضافه شد`, "success");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "افزودن انجام نشد", "danger"),
  });

  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const r = req.data;

  if (requests.data?.length === 0) {
    return <EmptyHint icon={<Radar size={22} />} text="هنوز نیازی ثبت نشده؛ ابتدا از «درخواست نیاز» یک نیاز ثبت کنید." />;
  }

  return (
    <div className="space-y-5">
      <section className="glass flex flex-wrap items-center gap-3 rounded-3xl p-4 sm:p-5">
        <div className="min-w-[240px] max-w-sm flex-1">
          <Select value={String(requestId ?? "")} ariaLabel="نیاز" placeholder="انتخاب نیاز"
            onChange={(v) => setParams({ request: v }, { replace: true })}
            options={(requests.data ?? []).map((x) => ({ value: String(x.id), label: `${x.code} — ${x.title}` }))} />
        </div>
        {r && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-mist">
            {r.organization && <Chip tone="navy">{r.organization}</Chip>}
            {r.product && <Chip tone="mist">{r.product}</Chip>}
            {r.quantity && <span>{r.quantity}</span>}
            {r.estimatedValue ? <span>{fmtShort(r.estimatedValue)}</span> : null}
            <span>· {faNum(r.leads.total)} سرنخ ({faNum(r.leads.active)} فعال، {faNum(r.leads.won)} توافق)</span>
          </div>
        )}
        <div className="relative ms-auto w-full sm:w-64">
          <Search size={14} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist/60" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجوی نام یا دامنه…" className="field rounded-full! py-2! pr-10! text-[12px]" />
        </div>
      </section>

      <p className="text-[11px] font-bold leading-6 text-mist">
        امتیاز از داده‌های واقعی محاسبه می‌شود: تطابق محصول (۴۰)، نرخ پاسخ در تماس‌های قبلی (۳۰)، سابقهٔ توافق (۲۰) و حضور در لیست تهاتر فعال (۱۰).
        {!q && " بدون جست‌وجو فقط تأمین‌کننده‌های هم‌محصول یا هم‌دسته نشان داده می‌شوند."}
      </p>

      {cands.data?.length === 0 && <EmptyHint icon={<Radar size={22} />} text="کاندیدای تازه‌ای پیدا نشد؛ نام یا دامنه را جست‌وجو کنید." />}

      <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
        {cands.data?.map((c) => {
          const on = picked.has(c.supplierId);
          return (
            <article key={c.supplierId} className={`glass flex items-center gap-3 rounded-2xl p-3.5 transition ${on ? "ring-2 ring-mint/50" : ""}`}>
              <button onClick={() => toggle(c.supplierId)} aria-label="انتخاب" aria-pressed={on}
                className={`grid size-6 shrink-0 place-items-center rounded-lg border-2 transition ${on ? "border-mint bg-mint text-white" : "border-navy/25 bg-panel text-transparent hover:border-mint"}`}>
                <Check size={14} />
              </button>
              <button onClick={() => setDetail(c)} className="min-w-0 flex-1 text-start">
                <div className="truncate text-[13px] font-black text-navy-deep" dir="ltr">{c.name}</div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  {c.inList && <Chip tone="growth">در لیست</Chip>}
                  {c.deals > 0 && <Chip tone="gold">{faNum(c.deals)} توافق قبلی</Chip>}
                  <span className="text-[10px] font-bold text-mist">{c.calls ? `${faNum(c.answered)} از ${faNum(c.calls)} تماس پاسخ داده` : "بدون سابقهٔ تماس"}</span>
                </div>
              </button>
              <ScoreRing score={c.score} size={44} stroke={4} />
            </article>
          );
        })}
      </div>

      {picked.size > 0 && (
        <div className="sticky bottom-24 z-30 flex justify-center lg:bottom-6">
          <button onClick={() => add.mutate([...picked])} disabled={add.isPending} className="btn-triboon px-6 py-3 text-[13px] shadow-xl">
            <ListPlus size={16} /> افزودن {faNum(picked.size)} مورد به پایپ‌لاین
          </button>
        </div>
      )}

      <Drawer open={!!detail} onClose={() => setDetail(null)}>
        {detail && (
          <>
            <header className="flex items-start justify-between gap-3 border-b border-navy/8 p-5">
              <div className="min-w-0">
                <h3 className="truncate text-[15px] font-black text-navy-deep" dir="ltr">{detail.name}</h3>
                <Link to={`/suppliers/${detail.supplierId}`} className="mt-1 flex items-center gap-1 text-[11px] font-bold text-vio hover:underline"><ExternalLink size={11} /> صفحهٔ تأمین‌کننده</Link>
              </div>
              <div className="flex items-center gap-2">
                <ScoreRing score={detail.score} size={54} />
                <DetailModeToggle />
                <button onClick={() => setDetail(null)} aria-label="بستن" className="grid size-8 place-items-center rounded-full bg-surface text-mist hover:text-navy"><X size={15} /></button>
              </div>
            </header>
            <div className="scroll-thin flex-1 space-y-4 overflow-y-auto p-5">
              <div>
                <h4 className="mb-2 text-[10.5px] font-black tracking-wide text-mist">تفکیک امتیاز</h4>
                <div className="space-y-2.5">
                  {detail.breakdown.map((b) => (
                    <div key={b.label}>
                      <div className="flex justify-between text-[10.5px] font-extrabold text-navy"><span>{b.label}</span><span className="tabular-nums">{faNum(b.value)} از {faNum(b.max)}</span></div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface"><div className="h-full rounded-full bg-mint" style={{ width: `${(b.value / b.max) * 100}%` }} /></div>
                    </div>
                  ))}
                </div>
              </div>
              {detail.products.length > 0 && (
                <div>
                  <h4 className="mb-2 text-[10.5px] font-black tracking-wide text-mist">محصولات</h4>
                  <div className="flex flex-wrap gap-1.5">{detail.products.map((p) => <Chip key={p} tone="mist">{p}</Chip>)}</div>
                </div>
              )}
            </div>
            <footer className="border-t border-navy/8 p-4">
              <button onClick={() => add.mutate([detail.supplierId])} disabled={add.isPending} className="btn-triboon w-full justify-center py-3 text-[12.5px]"><ListPlus size={15} /> افزودن به پایپ‌لاین</button>
              <button onClick={() => navigate("/pipeline")} className="mt-2 w-full text-center text-[11px] font-extrabold text-mist hover:text-navy">رفتن به پایپ‌لاین</button>
            </footer>
          </>
        )}
      </Drawer>
    </div>
  );
}
