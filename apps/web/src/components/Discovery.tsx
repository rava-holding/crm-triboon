import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams, Link } from "react-router";
import { Check, ExternalLink, Globe, ListPlus, Loader2, Radar, Search, Sparkles, X } from "lucide-react";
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
            options={[...(requests.data ?? []), ...(r && !requests.data?.some((x) => x.id === r.id) ? [r] : [])].map((x) => ({ value: String(x.id), label: `${x.code} — ${x.title}` }))} />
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

      {requestId && <WebDiscovery requestId={requestId} />}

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

/* ---------- کشف از وب (ترب و ...) با صف تأیید ---------- */
interface WebState {
  job: { id: number; status: "running" | "done" | "failed"; query: string; log: string[]; aiScored: boolean } | null;
  candidates: { id: number; name: string; domain: string; city: string | null; source: string; evidence: string | null; score: number; aiReason: string | null; existing: boolean }[];
}

function WebDiscovery({ requestId }: { requestId: number }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const q = useQuery({
    queryKey: ["discovery", requestId],
    queryFn: () => api<WebState>(`/discovery/${requestId}`),
    refetchInterval: (query) => (query.state.data?.job?.status === "running" ? 2000 : false),
  });
  useEffect(() => setPicked(new Set()), [requestId]);
  const start = useMutation({
    mutationFn: () => api("/discovery/start", { method: "POST", body: { requestId } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["discovery", requestId] }),
    onError: (e) => toast(e instanceof ApiError ? e.message : "شروع نشد", "danger"),
  });
  const decide = useMutation({
    mutationFn: (action: "approve" | "reject") => api<{ decided: number; leadsCreated: number }>("/discovery/decide", { method: "POST", body: { ids: [...picked], action } }),
    onSuccess: (r, action) => {
      for (const k of ["discovery", "requests", "leads", "dashboard"]) qc.invalidateQueries({ queryKey: [k] });
      setPicked(new Set());
      toast(action === "approve" ? `${faNum(r.leadsCreated)} سرنخ به پایپ‌لاین اضافه شد` : "از صف حذف شد", "success");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger"),
  });
  const job = q.data?.job;
  const running = job?.status === "running";
  const cands = q.data?.candidates ?? [];
  const toggle = (id: number) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <section className="glass space-y-3 rounded-3xl p-4 sm:p-5">
      <header className="flex flex-wrap items-center gap-3">
        <span className="grid size-8 place-items-center rounded-xl bg-vio/10 text-vio"><Globe size={16} /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[14px] font-black text-navy-deep">کشف از وب</h3>
          <p className="text-[10.5px] font-bold text-mist">فروشگاه‌های آنلاین فروشندهٔ این نیاز از ترب (و منابع تنظیم‌شده) پیدا و برای تأیید شما در صف گذاشته می‌شوند.</p>
        </div>
        <button onClick={() => start.mutate()} disabled={running || start.isPending} className="btn-triboon px-4 py-2 text-[12px] disabled:opacity-60">
          {running ? <><Loader2 size={14} className="animate-spin" /> در حال کشف…</> : <><Radar size={14} /> {job ? "کشف دوباره" : "شروع کشف"}</>}
        </button>
      </header>

      {job && job.log.length > 0 && (
        <ul className="space-y-0.5 text-[10.5px] font-bold text-mist">{job.log.map((l, i) => <li key={i}>• {l}</li>)}</ul>
      )}
      {job?.status === "failed" && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-soft">کشف با خطا تمام شد؛ جزئیات بالا.</p>}

      {cands.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-extrabold text-navy">
            <button onClick={() => setPicked(picked.size === cands.length ? new Set() : new Set(cands.map((c) => c.id)))} className="text-mint-deep hover:underline">{picked.size === cands.length ? "لغو انتخاب همه" : "انتخاب همه"}</button>
            <span className="text-mist">{faNum(cands.length)} فروشگاه در انتظار تأیید{job?.aiScored && " · امتیاز با هوش مصنوعی"}</span>
            {picked.size > 0 && (
              <span className="ms-auto flex gap-2">
                <button onClick={() => decide.mutate("approve")} disabled={decide.isPending} className="btn-triboon px-4 py-1.5 text-[11.5px]"><Check size={13} /> تأیید {faNum(picked.size)} مورد</button>
                <button onClick={() => decide.mutate("reject")} disabled={decide.isPending} className="btn-ghost px-3 py-1.5 text-[11.5px]"><X size={13} /> رد</button>
              </span>
            )}
          </div>
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {cands.map((c) => {
              const on = picked.has(c.id);
              return (
                <article key={c.id} className={`light-inset flex items-start gap-3 rounded-2xl p-3 transition ${on ? "ring-2 ring-mint/50" : ""}`}>
                  <button onClick={() => toggle(c.id)} aria-pressed={on} aria-label="انتخاب"
                    className={`mt-0.5 grid size-5.5 shrink-0 place-items-center rounded-lg border-2 transition ${on ? "border-mint bg-mint text-white" : "border-navy/25 bg-panel text-transparent hover:border-mint"}`}><Check size={13} /></button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <a href={`https://${c.domain}`} target="_blank" rel="noopener noreferrer" className="truncate text-[12.5px] font-black text-navy-deep hover:underline" dir="ltr">{c.domain}</a>
                      <ExternalLink size={10} className="shrink-0 text-mist" />
                    </div>
                    <p className="truncate text-[10.5px] font-bold text-mist">{c.name}{c.city ? ` · ${c.city}` : ""}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      <Chip tone="vio">{({ torob: "ترب", emalls: "ایمالز", google: "گوگل", serpapi: "گوگل", custom: "سفارشی" } as Record<string, string>)[c.source] ?? c.source}</Chip>
                      {c.existing && <Chip tone="gold">قبلاً در سیستم</Chip>}
                    </div>
                    {c.aiReason && <p className="mt-1 flex items-start gap-1 text-[10.5px] font-bold text-navy/80"><Sparkles size={11} className="mt-0.5 shrink-0 text-mint" /> {c.aiReason}</p>}
                  </div>
                  <ScoreRing score={c.score} size={38} stroke={3.5} />
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
