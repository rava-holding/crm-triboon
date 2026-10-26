import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { UserPlus, ArrowRight, Ban, ExternalLink, Handshake, Pencil, Phone, PhoneCall, Plus, Search, Wallet } from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import {
  CREDIT_LABELS, faNum, fmtDate, fmtInput, fmtShort, fmtToman, fmtTime, formatJalali, isoToJalali, parseToman, periodLabel, relDay, stageById,
  type CreditBalanceDto, type CreditKind, type DealDto, type SupplierDetailDto, type SupplierFiltersDto, type SupplierListDto,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { OUTCOME_TONE, outcomeLabel } from "../lib/outcomes";
import { useApp } from "../lib/store";
import { LogCallModal, type LogCallTarget } from "../components/LogCallModal";
import { DealFormModal, type DealFormTarget } from "../components/DealForm";
import { DealLinesSummary } from "./Deals";
import { useCan } from "../lib/auth";
import { Chip, EmptyHint, Field, Modal, Select as UiSelect } from "../components/ui";

/* ---------- فهرست ---------- */
export function SuppliersPage() {
  const [params, setParams] = useSearchParams();
  const get = (k: string) => params.get(k) ?? "";
  const set = (k: string, v: string) =>
    setParams((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); n.delete("page"); return n; }, { replace: true });

  // جست‌وجو با تأخیر تا با هر کلید درخواست نرود
  const [q, setQ] = useState(get("q"));
  useEffect(() => {
    const t = setTimeout(() => { if (q !== get("q")) set("q", q.trim()); }, 300);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const filters = useQuery({ queryKey: ["suppliers", "filters"], queryFn: () => api<SupplierFiltersDto>("/suppliers/filters"), staleTime: 10 * 60_000 });
  const page = Number(get("page")) || 1;
  const list = useQuery({
    queryKey: ["suppliers", "list", params.toString()],
    queryFn: () => api<SupplierListDto>(`/suppliers?${params.toString()}`),
    placeholderData: keepPreviousData,
  });
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();

  return (
    <div className="space-y-4">
      <section className="glass flex flex-wrap items-center gap-2.5 rounded-3xl p-3 sm:p-4">
        <div className="relative min-w-[220px] flex-1">
          <Search size={15} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist/60" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="نام، دامنه، مخاطب یا شمارهٔ تلفن…"
            className="field rounded-full! py-2! pr-10! text-[12px]" />
        </div>
        <Select value={get("categoryId")} onChange={(v) => { setParams((p) => { const n = new URLSearchParams(p); n.delete("productId"); return n; }, { replace: true }); set("categoryId", v); }}
          label="همهٔ دسته‌ها" options={filters.data?.categories.map((c) => [String(c.id), c.name]) ?? []} />
        <Select value={get("productId")} onChange={(v) => set("productId", v)} label="همهٔ محصولات"
          options={(filters.data?.products ?? []).filter((p) => !get("categoryId") || String(p.categoryId) === get("categoryId")).map((p) => [String(p.id), p.name])} />
        <Select value={get("orgId")} onChange={(v) => set("orgId", v)} label="همهٔ سازمان‌ها" options={filters.data?.organizations.map((o) => [String(o.id), o.name]) ?? []} />
        <label className="flex items-center gap-1.5 text-[11.5px] font-extrabold text-navy">
          <input type="checkbox" checked={get("partner") === "1"} onChange={(e) => set("partner", e.target.checked ? "1" : "")} className="size-4 accent-[#c8193f]" />
          پارتنر یکتانت
        </label>
        <button onClick={() => setAdding(true)} className="btn-triboon ms-auto px-4 py-2 text-[12px]"><UserPlus size={14} /> افزودن تأمین‌کننده</button>
        <label className="flex items-center gap-1.5 text-[11.5px] font-extrabold text-navy">
          <input type="checkbox" checked={get("dnc") === "1"} onChange={(e) => set("dnc", e.target.checked ? "1" : "")} className="size-4 accent-[#c8193f]" />
          تماس نگیرید
        </label>
      </section>

      <p className="px-1 text-[11px] font-bold text-mist">
        {list.data ? `${faNum(list.data.total)} تأمین‌کننده` : "در حال بارگذاری…"}
      </p>
      {list.isError && <p className="py-8 text-center text-[12px] font-bold text-rose-soft">{(list.error as Error).message}</p>}
      {list.data?.items.length === 0 && <EmptyHint icon={<Search size={22} />} text="تأمین‌کننده‌ای با این فیلترها پیدا نشد" />}

      <div className={`space-y-2 transition-opacity ${list.isPlaceholderData ? "opacity-60" : ""}`}>
        {list.data?.items.map((s) => {
          const last = s.lastCallAt ? new Date(s.lastCallAt) : null;
          return (
            <Link key={s.id} to={`/suppliers/${s.id}`}
              className="glass flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl p-3.5 transition hover:border-mint/30">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-[13px] font-black text-navy-deep" dir="ltr">{s.name}</span>
                  {s.isPartner && <Chip tone="growth"><Handshake size={11} /> پارتنر</Chip>}
                  {s.doNotContact && <Chip tone="rose"><Ban size={11} /> تماس نگیرید</Chip>}
                </div>
                <p className="mt-1 truncate text-[11px] font-bold text-mist">{s.products.join(" · ") || "بدون محصول ثبت‌شده"}</p>
              </div>
              <div className="flex items-center gap-4 text-[11px] font-bold text-mist">
                {s.phone && <span className="hidden items-center gap-1 sm:flex" dir="ltr"><Phone size={12} /> {s.phone}</span>}
                <span className="w-28 text-center">{last ? `آخرین تماس ${relDay(last) ?? ""}` : "هنوز تماسی نیست"}</span>
                <span className="w-24 text-center tabular-nums">
                  {faNum(s.calls)} تماس{s.calls > 0 ? ` · ${faNum(Math.round((s.answered / s.calls) * 100))}٪ پاسخ` : ""}
                </span>
              </div>
            </Link>
          );
        })}
      </div>

      {pages > 1 && (
        <div className="flex items-center justify-center gap-3 pt-2 text-[12px] font-extrabold">
          <button disabled={page <= 1} onClick={() => setParams((p) => { const n = new URLSearchParams(p); n.set("page", String(page - 1)); return n; })} className="btn-ghost px-4 py-2 disabled:opacity-40">قبلی</button>
          <span className="tabular-nums text-mist">{faNum(page)} از {faNum(pages)}</span>
          <button disabled={page >= pages} onClick={() => setParams((p) => { const n = new URLSearchParams(p); n.set("page", String(page + 1)); return n; })} className="btn-ghost px-4 py-2 disabled:opacity-40">بعدی</button>
        </div>
      )}
      <Modal open={adding} onClose={() => setAdding(false)}>{adding && <AddSupplierForm onDone={(id) => { setAdding(false); navigate(`/suppliers/${id}`); }} />}</Modal>
    </div>
  );
}

function Select({ value, onChange, label, options }: { value: string; onChange: (v: string) => void; label: string; options: string[][] }) {
  return (
    <UiSelect pill value={value} onChange={onChange} ariaLabel={label} placeholder={label}
      options={[{ value: "", label }, ...options.map(([v, l]) => ({ value: v, label: l }))]} />
  );
}

/* ---------- جزئیات ---------- */
export function SupplierDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useApp();
  const q = useQuery({ queryKey: ["suppliers", "detail", id], queryFn: () => api<SupplierDetailDto>(`/suppliers/${id}`), retry: false });
  const can = useCan();
  const [dealForm, setDealForm] = useState<DealFormTarget | null>(null);
  const credits = useQuery({ queryKey: ["credits", id], queryFn: () => api<CreditBalanceDto[]>(`/credits?supplierId=${id}`), enabled: can("deals.view") });
  const supplierDeals = useQuery({ queryKey: ["deals", "supplier", id], queryFn: () => api<{ items: DealDto[] }>(`/deals?supplierId=${id}`), enabled: can("deals.view") });
  const [logTarget, setLogTarget] = useState<LogCallTarget | null>(null);
  const [notes, setNotes] = useState<string | null>(null);

  const patch = useMutation({
    mutationFn: (body: { doNotContact?: boolean; notes?: string | null }) => api(`/suppliers/${id}`, { method: "PATCH", body }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["suppliers"] }); qc.invalidateQueries({ queryKey: ["calls"] }); toast("ذخیره شد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ذخیره نشد", "danger"),
  });

  if (q.isPending) return <p className="py-10 text-center text-[12px] font-bold text-mist">در حال بارگذاری…</p>;
  if (q.isError || !q.data) {
    return (
      <div className="py-10 text-center">
        <p className="text-[12px] font-bold text-rose-soft">{(q.error as Error)?.message ?? "پیدا نشد"}</p>
        <button onClick={() => navigate("/suppliers")} className="btn-ghost mt-4 px-4 py-2 text-[12px]">بازگشت به فهرست</button>
      </div>
    );
  }
  const s = q.data;
  const contactOptions = s.contacts.map((c) => ({ id: c.id, label: [c.name, c.phoneDisplay ?? c.phoneRaw].filter(Boolean).join(" — ") || "بدون نام" }));

  return (
    <div className="space-y-5">
      <button onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/suppliers"))} className="flex items-center gap-1.5 text-[11.5px] font-extrabold text-mist hover:text-navy">
        <ArrowRight size={14} /> بازگشت
      </button>

      <section className="glass rounded-3xl p-5">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-xl font-black text-navy-deep" dir="ltr">{s.name}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {s.domain && (
                <a href={`https://${s.domain}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[11.5px] font-bold text-vio hover:underline" dir="ltr">
                  {s.domain} <ExternalLink size={12} />
                </a>
              )}
              {s.partnerInfo && <Chip tone="growth"><Handshake size={11} /> پارتنر یکتانت</Chip>}
              {s.doNotContact && <Chip tone="rose"><Ban size={11} /> تماس نگیرید</Chip>}
              {s.products.map((p) => <Chip key={p} tone="mist">{p}</Chip>)}
            </div>
          </div>
          {can("deals.manage") && (
            <button onClick={() => setDealForm({ supplier: { id: s.id, name: s.name } })} className="btn-triboon px-4 py-2 text-[11.5px]"><Plus size={13} /> ثبت توافق</button>
          )}
          <button onClick={() => patch.mutate({ doNotContact: !s.doNotContact })} disabled={patch.isPending}
            className={`btn-ghost px-4 py-2 text-[11.5px] ${s.doNotContact ? "" : "text-rose-soft"}`}>
            <Ban size={13} /> {s.doNotContact ? "برداشتن «تماس نگیرید»" : "تماس نگیرید"}
          </button>
        </div>

        {s.partnerInfo && (
          <p className="mt-4 rounded-2xl bg-growth/8 px-4 py-3 text-[11.5px] font-bold leading-6 text-growth-deep">
            سابقهٔ تهاتر: {s.partnerInfo.totalToman ? `مجموع ${fmtShort(s.partnerInfo.totalToman)}` : "مبلغ ثبت نشده"}
            {s.partnerInfo.firstCooperation && ` · از ${s.partnerInfo.firstCooperation}`}
            {s.partnerInfo.lastCooperation && ` تا ${s.partnerInfo.lastCooperation}`}
            {s.partnerInfo.requesters && ` · درخواست‌دهندگان: ${s.partnerInfo.requesters}`}
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="glass min-w-0 rounded-3xl p-5">
          <h3 className="mb-3 text-[14px] font-black text-navy-deep">مخاطب‌ها</h3>
          {s.contacts.length === 0 && <EmptyHint icon={<Phone size={20} />} text="مخاطبی ثبت نشده" />}
          <div className="divide-y divide-navy/8">
            {s.contacts.map((c) => (
              <div key={c.id} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1 text-[12.5px] font-extrabold text-navy-deep">{c.name ?? "بدون نام"}</div>
                {c.phone ? (
                  <a href={`tel:+98${c.phone.slice(1)}`} className="flex items-center gap-1.5 text-[12px] font-extrabold text-vio" dir="ltr"><Phone size={13} /> {c.phoneDisplay}</a>
                ) : (
                  <span className="text-[11px] font-bold text-mist">{c.channel === "whatsapp" ? "واتس‌اپ" : c.channel === "meet" ? "گوگل میت" : c.phoneRaw ? `شمارهٔ ناقص: ${c.phoneRaw}` : "بدون شماره"}</span>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="glass min-w-0 rounded-3xl p-5">
          <h3 className="mb-3 text-[14px] font-black text-navy-deep">نیازها و سرنخ‌ها</h3>
          {s.leads.length === 0 && <EmptyHint icon={<Handshake size={20} />} text="هنوز سرنخی ندارد" />}
          <div className="space-y-2">
            {s.leads.map((l) => {
              const st = stageById(l.stage);
              return (
                <div key={l.id} className="light-inset flex flex-wrap items-center gap-2 rounded-2xl p-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] font-extrabold text-navy-deep">{l.requestTitle}</div>
                    <div className="mt-0.5 text-[10.5px] font-bold text-mist">
                      {l.requestCode}{l.organization ? ` · ${l.organization}` : ""}
                      {l.nextFollowUpAt && ` · پیگیری ${relDay(new Date(l.nextFollowUpAt))}`}
                      {l.loseReason && ` · ${l.loseReason}`}
                    </div>
                  </div>
                  <span className="rounded-full px-2 py-1 text-[10px] font-black" style={{ background: st.soft, color: st.color }}>{st.title}</span>
                  {!s.doNotContact && l.stage !== "won" && l.stage !== "lost" && (
                    <button onClick={() => setLogTarget({ leadId: l.id, title: `${s.name} — ${l.requestTitle}`, contacts: contactOptions })}
                      className="btn-ghost px-3 py-1.5 text-[11px]"><PhoneCall size={12} /> ثبت تماس</button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {can("deals.view") && (
        <section className="glass rounded-3xl p-5">
          <h3 className="mb-3 flex items-center gap-2 text-[14px] font-black text-navy-deep"><Wallet size={15} /> اعتبار و توافق‌ها</h3>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {(["list_media", "yektanet_panel"] as CreditKind[]).map((k) => {
              const b = credits.data?.find((x) => x.kind === k);
              return (
                <div key={k} className="light-inset rounded-2xl p-3.5">
                  <div className="text-[10.5px] font-black text-mist">{CREDIT_LABELS[k]}</div>
                  <div className={`mt-1 text-[15px] font-black tabular-nums ${b && b.balance > 0 ? "text-growth-deep" : "text-navy-deep"}`}>{fmtToman(b?.balance ?? 0)}</div>
                  <div className="mt-0.5 text-[10.5px] font-bold text-mist">اعتبار داده‌شده {fmtShort(b?.granted ?? 0)} · مصرف‌شده {fmtShort(b?.consumed ?? 0)}</div>
                  {can("deals.manage") && b && b.balance > 0 && (
                    <ConsumeButton supplierId={s.id} kind={k} max={b.balance} />
                  )}
                </div>
              );
            })}
          </div>
          {supplierDeals.data && supplierDeals.data.items.length > 0 && (
            <div className="mt-4 space-y-2">
              {supplierDeals.data.items.map((d) => (
                <div key={d.id} className="rounded-2xl border border-navy/8 p-3">
                  <div className="flex items-center gap-2 text-[11.5px] font-bold text-mist">
                    <span>{faNum(formatJalali(isoToJalali(d.dealDate)))} · {periodLabel(d.period)}</span>
                    {d.specialist && <span>· {d.specialist}</span>}
                    <span className="ms-auto text-[12.5px] font-black text-growth-deep tabular-nums">{fmtToman(d.total)}</span>
                    {can("deals.manage") && <button onClick={() => setDealForm({ deal: d })} aria-label="ویرایش" className="text-mist hover:text-navy"><Pencil size={13} /></button>}
                  </div>
                  <div className="mt-1.5"><DealLinesSummary deal={d} /></div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="glass rounded-3xl p-5">
        <h3 className="mb-3 text-[14px] font-black text-navy-deep">یادداشت</h3>
        <textarea value={notes ?? s.notes ?? ""} onChange={(e) => setNotes(e.target.value)} rows={3} className="field resize-none text-[12px]" placeholder="نکته‌هایی که همکاران باید بدانند…" />
        {notes !== null && notes !== (s.notes ?? "") && (
          <button onClick={() => patch.mutate({ notes: notes.trim() || null }, { onSuccess: () => setNotes(null) })} className="btn-triboon mt-2 px-4 py-2 text-[11.5px]">ذخیرهٔ یادداشت</button>
        )}
      </section>

      <section className="glass rounded-3xl p-5">
        <h3 className="mb-3 flex items-center gap-2 text-[14px] font-black text-navy-deep">
          تاریخچهٔ تماس <Chip tone="mist">{faNum(s.calls.length)}</Chip>
        </h3>
        {s.calls.length === 0 && <EmptyHint icon={<PhoneCall size={20} />} text="تماسی ثبت نشده" />}
        <ol className="space-y-3">
          {s.calls.map((c) => (
            <li key={c.id} className="flex gap-3">
              <span className="mt-1.5 size-2 shrink-0 rounded-full bg-vio/40" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-mist">
                  <span>{c.calledAt ? `${fmtDate(new Date(c.calledAt))} · ${fmtTime(new Date(c.calledAt))}` : "تاریخ نامشخص"}</span>
                  {c.by && <span>· {c.by}</span>}
                  {c.contactName && <span>· با {c.contactName}</span>}
                  <Chip tone={OUTCOME_TONE[c.outcome]}>{outcomeLabel(c.outcome)}</Chip>
                </div>
                {c.note && <p className="mt-1 text-[12px] font-bold leading-6 text-navy">{c.note}</p>}
              </div>
            </li>
          ))}
        </ol>
      </section>

      <LogCallModal target={logTarget} onClose={() => setLogTarget(null)} />
      <DealFormModal target={dealForm} onClose={() => setDealForm(null)} />
    </div>
  );
}

/** ثبت مصرف اعتبار (وقتی تأمین‌کننده از اعتبارش استفاده کرد). */
function ConsumeButton({ supplierId, kind, max }: { supplierId: string; kind: CreditKind; max: number }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const m = useMutation({
    mutationFn: () => api("/credits", { method: "POST", body: { supplierId, kind, entryType: "consume", amount: parseToman(amount) } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["credits"] }); toast("مصرف ثبت شد", "success"); setOpen(false); setAmount(""); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ثبت نشد", "danger"),
  });
  if (!open) return <button onClick={() => setOpen(true)} className="mt-2 text-[11px] font-extrabold text-mint-deep hover:underline">ثبت مصرف</button>;
  return (
    <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
      <input value={amount} onChange={(e) => setAmount(fmtInput(e.target.value))} dir="ltr" inputMode="numeric" placeholder={`حداکثر ${fmtShort(max)}`} className="field py-1.5! text-left text-[12px]" autoFocus />
      <button disabled={!parseToman(amount) || m.isPending} className="btn-triboon px-3 text-[11px] disabled:opacity-50">ثبت</button>
    </form>
  );
}


function AddSupplierForm({ onDone }: { onDone: (id: string) => void }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [f, setF] = useState({ name: "", domain: "", city: "", contactName: "", phone: "" });
  const [err, setErr] = useState<ApiError | null>(null);
  const save = useMutation({
    mutationFn: () => api<{ id: string }>("/suppliers", { method: "POST", body: Object.fromEntries(Object.entries(f).filter(([, v]) => v.trim())) }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ["suppliers"] }); toast("تأمین‌کننده افزوده شد", "success"); onDone(r.id); },
    onError: (e) => setErr(e instanceof ApiError ? e : new ApiError(0, "ثبت نشد")),
  });
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <form className="space-y-3.5" onSubmit={(e) => { e.preventDefault(); setErr(null); save.mutate(); }}>
      <h3 className="text-[15px] font-black text-navy-deep">افزودن تأمین‌کننده</h3>
      <Field label="نام" error={err?.fields?.name}><input value={f.name} onChange={(e) => set("name", e.target.value)} className="field" autoFocus /></Field>
      <Field label="دامنهٔ وب‌سایت" hint="اختیاری" error={err?.fields?.domain && err.status !== 409 ? err.fields.domain : undefined}>
        <input value={f.domain} onChange={(e) => set("domain", e.target.value)} dir="ltr" className="field text-left" placeholder="example.ir" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="شهر" hint="اختیاری"><input value={f.city} onChange={(e) => set("city", e.target.value)} className="field" /></Field>
        <Field label="نام مخاطب" hint="اختیاری"><input value={f.contactName} onChange={(e) => set("contactName", e.target.value)} className="field" /></Field>
      </div>
      <Field label="شمارهٔ تماس" hint="اختیاری" error={err?.fields?.phone}><input value={f.phone} onChange={(e) => set("phone", e.target.value)} dir="ltr" inputMode="tel" className="field text-left" placeholder="۰۹۱۲…" /></Field>
      {err && !err.fields?.name && !err.fields?.phone && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-soft">{err.message}{err.status === 409 && err.fields?.domain && <Link to={`/suppliers/${err.fields.domain}`} className="ms-2 underline">باز کردن</Link>}</p>}
      <button disabled={save.isPending || f.name.trim().length < 2} className="btn-triboon w-full justify-center py-2.5 text-[12.5px] disabled:opacity-50">{save.isPending ? "در حال ثبت…" : "ثبت تأمین‌کننده"}</button>
    </form>
  );
}
