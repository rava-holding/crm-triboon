import { watchResearch, incompleteProfile } from "../components/analysisFeedback";
import { useEffect, useRef, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, UserPlus, UserRound, ArrowRight, Ban, Sparkles, ChevronDown, X, ExternalLink, Handshake, Merge, Pencil, Phone, PhoneCall, Plus, Search, Trash2, Wallet } from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import {
  CREDIT_LABELS, faNum, normalizeDomain, fmtDate, fmtInput, fmtShort, fmtToman, fmtTime, formatContactPickerLabel, formatJalali, isoToJalali, parseToman, periodLabel, fmtAgo, fmtFollowUp, stageById, type ActiveStageId,
  type CreditBalanceDto, type CreditKind, type DealDto, type RequestItemDto, type SupplierDetailDto, type SupplierFiltersDto, type SupplierListDto, type SupplierListItem,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { OUTCOME_TONE, outcomeLabel } from "../lib/outcomes";
import { useApp, usePageTitle } from "../lib/store";
import { BarterBadges } from "../components/BarterBadges";
import { LogCallModal, type LogCallTarget } from "../components/LogCallModal";
import { DealFormModal, type DealFormTarget } from "../components/DealForm";
import { DealLinesSummary } from "./Deals";
import { useCan, useMe } from "../lib/auth";
import { SuppliersTabs } from "../components/SuppliersTabs";
import { clearDraft, readDraft, useDraftSave } from "../lib/draft";
import { AccountMiniCard } from "./Accounts";
import { useConfirm } from "../components/ConfirmDialog";
import { LINK_SOURCE_LABEL, ProductPicker, SuggestionChip, type ProductLite } from "../components/CatalogParts";
import { CompanyProfile } from "../components/CompanyProfile";
import { Chip, Combobox, colorFor, EmptyHint, Field, FormActions, HoverTip, Modal, PhoneActions, Select as UiSelect, initialOf } from "../components/ui";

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

  const segment = get("barter") === "yektanet" ? "yektanet" : get("barter") === "triboon" ? "triboon" : get("partner") === "1" ? "partner" : get("dnc") === "1" ? "dnc" : get("contact") === "never" ? "never" : get("contact") === "stale" ? "stale" : get("hasPhone") === "1" ? "phone" : "all";
  const pickSegment = (id: string) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      for (const k of ["partner", "barter", "dnc", "contact", "hasPhone", "page"]) n.delete(k);
      if (id === "partner") n.set("partner", "1");
      else if (id === "yektanet" || id === "triboon") n.set("barter", id);
      else if (id === "dnc") n.set("dnc", "1");
      else if (id === "never") n.set("contact", "never");
      else if (id === "stale") n.set("contact", "stale");
      else if (id === "phone") n.set("hasPhone", "1");
      return n;
    }, { replace: true });
  const chips = [
    get("categoryId") && { k: "categoryId", label: filters.data?.categories.find((c) => String(c.id) === get("categoryId"))?.name },
    get("productId") && { k: "productId", label: filters.data?.products.find((x) => String(x.id) === get("productId"))?.name },
    get("orgId") && { k: "orgId", label: filters.data?.organizations.find((o) => String(o.id) === get("orgId"))?.name },
    get("q") && { k: "q", label: `«${get("q")}»` },
  ].filter(Boolean) as { k: string; label?: string }[];

  return (
    <div className="space-y-4">
      <SuppliersTabs current="suppliers" />
      <section className="glass space-y-3 rounded-3xl p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1">
            <Search size={15} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist/60" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="نام، دامنه، مخاطب یا شمارهٔ تلفن…" className="field rounded-full! py-2.5! pr-10! text-[12.5px]" />
          </div>
          <UiSelect pill value={get("sort") || "recent"} onChange={(v) => set("sort", v === "recent" ? "" : v)} ariaLabel="مرتب‌سازی"
            options={[{ value: "recent", label: "آخرین تماس" }, { value: "calls", label: "بیشترین تماس" }, { value: "answer", label: "بیشترین پاسخ‌دهی" }, { value: "new", label: "تازه‌ترین" }, { value: "name", label: "نام (الفبا)" }]} />
          <button onClick={() => setAdding(true)} className="btn-triboon ms-auto px-4 py-2.5 text-[12px]"><UserPlus size={14} /> افزودن تأمین‌کننده</button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {([["all", "همه"], ["yektanet", "تهاتر با یکتانت"], ["triboon", "تهاتر با تریبون"], ["never", "هرگز تماس نگرفته‌ایم"], ["stale", "بیش از ۳۰ روز بی‌تماس"], ["phone", "دارای شماره"], ["dnc", "تماس نگیرید"]] as const).map(([id, label]) => (
            <button key={id} onClick={() => pickSegment(id)} aria-pressed={segment === id}
              className={`rounded-full px-3.5 py-1.5 text-[11.5px] font-extrabold transition ${segment === id ? "bg-navy-deep text-ink" : "bg-surface/70 text-navy/80 hover:bg-surface"}`}>{label}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Select value={get("categoryId")} onChange={(v) => { setParams((p) => { const n = new URLSearchParams(p); n.delete("productId"); return n; }, { replace: true }); set("categoryId", v); }}
            label="همهٔ دسته‌ها" options={filters.data?.categories.map((c) => [String(c.id), c.name]) ?? []} />
          <Select value={get("productId")} onChange={(v) => set("productId", v)} label="همهٔ محصولات"
            options={(filters.data?.products ?? []).filter((p) => !get("categoryId") || String(p.categoryId) === get("categoryId")).map((p) => [String(p.id), p.name])} />
          <Select value={get("orgId")} onChange={(v) => set("orgId", v)} label="همهٔ سازمان‌ها" options={filters.data?.organizations.map((o) => [String(o.id), o.name]) ?? []} />
        </div>
        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {chips.map((c) => (
              <button key={c.k} onClick={() => { if (c.k === "q") setQ(""); set(c.k, ""); }} className="flex items-center gap-1 rounded-full bg-vio/10 px-2.5 py-1 text-[11px] font-extrabold text-vio">
                {c.label} <X size={11} />
              </button>
            ))}
            <button onClick={() => { setQ(""); setParams({}, { replace: true }); }} className="px-2 text-[11px] font-extrabold text-mist hover:text-rose-soft">پاک‌کردن همه</button>
          </div>
        )}
      </section>

      <p className="px-1 text-[11px] font-bold text-mist">
        {list.data ? `${faNum(list.data.total)} تأمین‌کننده` : "در حال بارگذاری…"}
        {list.data && pages > 1 && ` · صفحهٔ ${faNum(page)} از ${faNum(pages)}`}
      </p>
      {list.isError && <p className="py-8 text-center text-[12px] font-bold text-rose-soft">{(list.error as Error).message}</p>}
      {list.data?.items.length === 0 && <EmptyHint icon={<Search size={22} />} text="تأمین‌کننده‌ای با این فیلترها پیدا نشد" />}

      {list.data && list.data.items.length > 0 && (
        <section className={`glass overflow-hidden rounded-3xl transition-opacity ${list.isPlaceholderData ? "opacity-60" : ""}`}>
          <div className="hidden grid-cols-[minmax(0,2.2fr)_minmax(0,1.6fr)_minmax(0,1.9fr)_minmax(0,1.1fr)_minmax(0,1fr)] gap-4 border-b border-navy/8 bg-surface/40 px-5 py-2.5 text-[10.5px] font-black text-mist lg:grid">
            <span>تأمین‌کننده</span><span>محصولات</span><span>تماس</span><span>پاسخ‌دهی</span><span>آخرین تماس</span>
          </div>
          <ul className="divide-y divide-navy/6">
            {list.data.items.map((s) => {
              const last = s.lastCallAt ? new Date(s.lastCallAt) : null;
              const rate = s.calls > 0 ? Math.round((s.answered / s.calls) * 100) : null;
              const stale = last ? Date.now() - last.getTime() > 30 * 86_400_000 : false;
              return (
                <li key={s.id} className="group relative">
                  <Link to={`/suppliers/${s.id}`} aria-label={s.name} className="absolute inset-0 z-0" />
                  <div className="pointer-events-none relative z-10 grid items-center gap-x-4 gap-y-2 px-4 py-3 transition-colors group-hover:bg-mint/[0.04] sm:px-5 lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1.6fr)_minmax(0,1.9fr)_minmax(0,1.1fr)_minmax(0,1fr)]">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl text-[15px] font-black uppercase text-white" style={{ background: colorFor(s.name) }} aria-hidden>{initialOf(s.name)}</span>
                      <div className="min-w-0">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-[13px] font-black text-navy-deep" dir="auto">{s.name}</span>
                          <BarterBadges barterWith={s.barterWith} compact />
                          {s.doNotContact && <Chip tone="rose" className="shrink-0"><Ban size={10} /> تماس نگیرید</Chip>}
                        </div>
                        <p className="truncate text-[10.5px] font-bold text-mist" dir="ltr">{s.domain && s.domain !== s.name ? s.domain : `${faNum(s.contacts)} مخاطب`}{s.deals > 0 ? ` · ${faNum(s.deals)} توافق` : ""}</p>
                      </div>
                    </div>
                    <div className="flex min-w-0 flex-wrap gap-1">
                      {s.products.length === 0 ? <span className="text-[10.5px] font-bold text-mist">بدون محصول</span> : s.products.slice(0, 2).map((p) => <span key={p} className="max-w-[140px] truncate rounded-md bg-surface px-2 py-0.5 text-[10.5px] font-bold text-navy/80">{p}</span>)}
                      {s.products.length > 2 && <span className="rounded-md bg-surface px-1.5 py-0.5 text-[10.5px] font-bold text-mist">+{faNum(s.products.length - 2)}</span>}
                    </div>
                    <div className="pointer-events-auto w-fit">
                      {s.phoneRaw ? <PhoneActions phone={s.phoneRaw} display={s.phone} size="sm" /> : <span className="text-[10.5px] font-bold text-mist">بدون شمارهٔ معتبر</span>}
                    </div>
                    <div className="flex items-center gap-2">
                      {rate === null ? <span className="text-[10.5px] font-bold text-mist">—</span> : (
                        <>
                          <span className="h-1.5 w-14 overflow-hidden rounded-full bg-surface"><span className="block h-full rounded-full" style={{ width: `${rate}%`, background: rate >= 60 ? "var(--color-growth)" : rate >= 30 ? "var(--color-gold-deep)" : "#c8193f" }} /></span>
                          <span className="text-[11px] font-black tabular-nums text-navy">{faNum(rate)}٪</span>
                          <span className="text-[10px] font-bold text-mist">از {faNum(s.calls)}</span>
                        </>
                      )}
                    </div>
                    <div className={`text-[11px] font-bold ${stale ? "text-gold-deep" : "text-mist"}`}>{last ? fmtAgo(last) : "هنوز تماسی نیست"}</div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-center gap-3 pt-2 text-[12px] font-extrabold">
          <button disabled={page <= 1} onClick={() => setParams((p) => { const n = new URLSearchParams(p); n.set("page", String(page - 1)); return n; })} className="btn-ghost px-4 py-2 disabled:opacity-40">قبلی</button>
          <span className="tabular-nums text-mist">{faNum(page)} از {faNum(pages)}</span>
          <button disabled={page >= pages} onClick={() => setParams((p) => { const n = new URLSearchParams(p); n.set("page", String(page + 1)); return n; })} className="btn-ghost px-4 py-2 disabled:opacity-40">بعدی</button>
        </div>
      )}
      <Modal open={adding} onClose={() => setAdding(false)} wide>{adding && <AddSupplierForm onDone={({ supplierId }) => { setAdding(false); navigate(`/suppliers/${supplierId}`); }} />}</Modal>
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
  const q = useQuery({ queryKey: ["suppliers", "detail", id], queryFn: () => api<SupplierDetailDto>(`/suppliers/${id}`), retry: false, refetchInterval: (query) => (query.state.data?.profile?.status === "pending" ? 5000 : false) });
  usePageTitle(q.data?.name);
  const can = useCan();
  const [dealForm, setDealForm] = useState<DealFormTarget | null>(null);
  const credits = useQuery({ queryKey: ["credits", id], queryFn: () => api<CreditBalanceDto[]>(`/credits?supplierId=${id}`), enabled: can("deals.view") });
  const supplierDeals = useQuery({ queryKey: ["deals", "supplier", id], queryFn: () => api<{ items: DealDto[] }>(`/deals?supplierId=${id}`), enabled: can("deals.view") });
  const [logTarget, setLogTarget] = useState<LogCallTarget | null>(null);
  const [notes, setNotes] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [merging, setMerging] = useState(false);
  const [contactForm, setContactForm] = useState<{ edit?: SupplierDetailDto["contacts"][number] } | null>(null);
  const { setOpenLead } = useApp();
  const confirm = useConfirm();
  const removeSupplier = useMutation({
    mutationFn: () => api(`/suppliers/${id}`, { method: "DELETE" }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ["suppliers"] }); toast("تأمین‌کننده حذف شد", "success"); navigate("/suppliers"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "حذف نشد", "danger"),
  });
  const removeContact = useMutation({
    mutationFn: (cid: string) => api(`/suppliers/${id}/contacts/${cid}`, { method: "DELETE" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["suppliers"] }); toast("مخاطب حذف شد", "success"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "حذف نشد", "danger"),
  });

  const suggestAi = useMutation({
    mutationFn: () => api<{ suggested: number }>(`/suppliers/${id}/suggest-products`, { method: "POST", body: {} }),
    onSuccess: async (r) => { await Promise.all([qc.invalidateQueries({ queryKey: ["suppliers"] }), qc.invalidateQueries({ queryKey: ["catalog"] })]); toast(r.suggested ? `${faNum(r.suggested)} پیشنهاد تازه` : "پیشنهاد تازه‌ای پیدا نشد", r.suggested ? "success" : "info"); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "پیشنهاد گرفته نشد", "danger"),
  });

  const research = useMutation({
    mutationFn: () => api<{ domain: string }>("/discovery/profile", { method: "POST", body: { domain: q.data?.domain, name: q.data?.name } }),
    onSuccess: (res) => {
      watchResearch(qc, toast, res.domain);
      return qc.invalidateQueries({ queryKey: ["suppliers"] });
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "تحقیق شروع نشد", "danger"),
  });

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
  const contactOptions = s.contacts.map((c) => ({ id: c.id, label: formatContactPickerLabel(c) }));

  return (
    <div className="space-y-5">
      <button onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/suppliers"))} className="flex items-center gap-1.5 text-[11.5px] font-extrabold text-mist hover:text-navy">
        <ArrowRight size={14} /> بازگشت
      </button>

      <section className="glass rounded-3xl p-5">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-xl font-black text-navy-deep" dir="auto">{s.name}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {s.domain && (
                <a href={`https://${s.domain}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[11.5px] font-bold text-vio hover:underline" dir="ltr">
                  {s.domain} <ExternalLink size={12} />
                </a>
              )}
              <BarterBadges barterWith={s.barterWith} />
              {s.doNotContact && <Chip tone="rose"><Ban size={11} /> تماس نگیرید</Chip>}
              {s.productItems.map((p) => <HoverTip key={p.id} text={LINK_SOURCE_LABEL[p.source] ?? "ثبت دستی"}><span><Chip tone="mist">{p.name}</Chip></span></HoverTip>)}
              {s.productSuggestions.map((sg) => <SuggestionChip key={sg.productId} supplierId={s.id} sg={sg} />)}
              <HoverTip text="پیشنهاد محصول با هوش مصنوعی از روی پروفایل شرکت">
                <button type="button" onClick={() => suggestAi.mutate()} disabled={suggestAi.isPending} aria-label="پیشنهاد محصول با هوش مصنوعی"
                  className="grid size-6 place-items-center rounded-full text-mist transition hover:bg-mint/10 hover:text-mint-deep disabled:opacity-40"><Sparkles size={13} className={suggestAi.isPending ? "animate-pulse" : ""} /></button>
              </HoverTip>
            </div>
          </div>
          <button onClick={() => setEditing(true)} className="btn-ghost px-4 py-2 text-[11.5px]"><Pencil size={13} /> ویرایش مشخصات</button>
          {can("deals.manage") && (
            <button onClick={() => setDealForm({ supplier: { id: s.id, name: s.name } })} className="btn-triboon px-4 py-2 text-[11.5px]"><Plus size={13} /> ثبت توافق</button>
          )}
          {can("accounts.admin") && (
            <HoverTip text="این رکورد در رکورد دیگری ادغام و حذف می‌شود"><button onClick={() => setMerging(true)} className="btn-ghost px-4 py-2 text-[11.5px]"><Merge size={13} /> ادغام در رکورد دیگر</button></HoverTip>
          )}
          {can("accounts.admin") && (
            <HoverTip text="فقط وقتی سابقه (سرنخ، تماس، توافق، حساب) ندارد حذف می‌شود"><button disabled={removeSupplier.isPending}
              onClick={async () => { if (await confirm.yes({ title: `«${s.name}» حذف شود؟`, message: "مخاطب‌ها و برچسب‌های محصولش هم حذف می‌شوند. این کار برگشت ندارد. اگر سابقه داشته باشد حذف نمی‌شود.", confirmLabel: "حذف", danger: true })) removeSupplier.mutate(); }}
              className="btn-ghost px-4 py-2 text-[11.5px] text-rose-soft"><Trash2 size={13} /> حذف</button></HoverTip>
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
          <header className="mb-3 flex items-center gap-2">
            <h3 className="text-[14px] font-black text-navy-deep">مخاطب‌ها</h3>
            <button onClick={() => setContactForm({})} className="btn-ghost ms-auto px-3 py-1.5 text-[11px]"><UserPlus size={13} /> افزودن مخاطب</button>
          </header>
          {s.contacts.length === 0 && <EmptyHint icon={<Phone size={20} />} text="مخاطبی ثبت نشده" />}
          <div className="divide-y divide-navy/8">
            {s.contacts.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5">
                <div className="min-w-0 flex-1 leading-tight">
                  <div className="truncate text-[12.5px] font-extrabold text-navy-deep">{c.name ?? c.attnName ?? "بدون نام"}</div>
                  {(c.attnName || c.role) && (
                    <div className="mt-0.5 text-[10.5px] font-bold text-mist">{[c.attnName, c.role].filter(Boolean).join(" · ")}</div>
                  )}
                </div>
                {c.phone ? (
                  <PhoneActions phone={c.phone} phoneExtension={c.phoneExtension} display={c.phoneDisplay} size="sm" />
                ) : (
                  <span className="text-[11px] font-bold text-mist">{c.channel === "whatsapp" ? "واتس‌اپ" : c.channel === "meet" ? "گوگل میت" : c.phoneRaw ? `شمارهٔ ناقص: ${c.phoneRaw}` : "بدون شماره"}</span>
                )}
                <span className="flex items-center">
                  <button onClick={() => setContactForm({ edit: c })} aria-label={`ویرایش ${c.name ?? "مخاطب"}`} title="ویرایش"
                    className="grid size-8 place-items-center rounded-full text-mist transition hover:bg-surface hover:text-navy"><Pencil size={13} /></button>
                  <button onClick={async () => { if (await confirm.yes({ title: "مخاطب حذف شود؟", message: `«${c.name ?? c.phoneDisplay ?? "بدون نام"}» از مخاطب‌های ${s.name} حذف می‌شود. اگر در تاریخچهٔ تماس آمده باشد، به‌جای حذف باید ویرایش شود.`, confirmLabel: "حذف مخاطب", danger: true })) removeContact.mutate(c.id); }}
                    aria-label={`حذف ${c.name ?? "مخاطب"}`} title="حذف"
                    className="grid size-8 place-items-center rounded-full text-mist transition hover:bg-rose-soft/10 hover:text-rose-soft"><Trash2 size={13} /></button>
                </span>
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
                    <button onClick={() => setOpenLead(l.id)} title="باز کردن کارت سرنخ" className="block max-w-full truncate text-start text-[12.5px] font-extrabold text-navy-deep hover:underline">{l.requestTitle}</button>
                    <div className="mt-0.5 text-[10.5px] font-bold text-mist">
                      {l.organization ?? ""}
                      {l.nextFollowUpAt && ` · پیگیری ${fmtFollowUp(new Date(l.nextFollowUpAt))}`}
                      {l.loseReason && ` · ${l.loseReason}`}
                    </div>
                  </div>
                  <span className="rounded-full px-2 py-1 text-[10px] font-black" style={{ background: st.soft, color: st.color }}>{st.title}</span>
                  {!s.doNotContact && l.stage !== "won" && l.stage !== "lost" && (
                    <button onClick={() => setLogTarget({ leadId: l.id, supplierId: s.id, title: `${s.name} — ${l.requestTitle}`, contacts: contactOptions })}
                      className="btn-ghost px-3 py-1.5 text-[11px]"><PhoneCall size={12} /> ثبت تماس</button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {s.domain && (
        <details open={s.profile?.status === "done"} className="glass group rounded-3xl p-5 [&_summary::-webkit-details-marker]:hidden">
          <summary className="flex cursor-pointer list-none items-center gap-2">
            <h3 className="text-[14px] font-black text-navy-deep">معرفی شرکت</h3>
            {s.profile?.status === "done" && <span className="truncate text-[11px] font-bold text-mist">{s.profile.activity ?? s.profile.summary}</span>}
            <button onClick={(e) => { e.preventDefault(); research.mutate(); }} disabled={research.isPending || s.profile?.status === "pending"} className="btn-ghost ms-auto shrink-0 px-3 py-1.5 text-[11px] disabled:opacity-50">{research.isError || s.profile?.status === "failed" || incompleteProfile(s.profile) ? "تلاش مجدد" : s.profile ? "تحقیق دوباره" : "تحقیق دربارهٔ شرکت"}</button>
            <ChevronDown size={16} className="shrink-0 text-mist transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="mt-3">
            {s.profile ? <CompanyProfile profile={s.profile} /> : <p className="text-[11.5px] font-bold text-mist">هنوز دربارهٔ این شرکت تحقیق نشده است.</p>}
          </div>
        </details>
      )}

      <AccountMiniCard supplierId={s.id} />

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
                    {can("deals.manage") && <button onClick={() => setDealForm({ deal: d })} aria-label="ویرایش توافق" title="ویرایش توافق" className="grid size-8 place-items-center rounded-full text-mist transition hover:bg-surface hover:text-navy"><Pencil size={13} /></button>}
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
      <Modal open={merging} onClose={() => setMerging(false)}>{merging && <MergeDialog from={{ id: s.id, name: s.name }} onDone={(into) => { setMerging(false); navigate(`/suppliers/${into}`); }} />}</Modal>
      <DealFormModal target={dealForm} onClose={() => setDealForm(null)} />
      <Modal open={editing} onClose={() => setEditing(false)} label="ویرایش تأمین‌کننده">
        {editing && <SupplierEditForm s={s} onDone={() => setEditing(false)} />}
      </Modal>
      <Modal open={!!contactForm} onClose={() => setContactForm(null)} label={contactForm?.edit ? "ویرایش مخاطب" : "افزودن مخاطب"}>
        {contactForm && (
          <ContactForm
            key={contactForm.edit?.id ?? "new"}
            supplierId={s.id}
            edit={contactForm.edit}
            onDone={() => setContactForm(null)}
          />
        )}
      </Modal>
    </div>
  );
}

/** ویرایش نام، دامنه و شهر تأمین‌کننده (دامنهٔ تکراری پذیرفته نمی‌شود). */
function SupplierEditForm({ s, onDone }: { s: SupplierDetailDto; onDone: () => void }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [f, setF] = useState({ name: s.name, domain: s.domain ?? "", city: s.city ?? "" });
  const [prods, setProds] = useState<ProductLite[]>((s.productItems ?? []).map((p) => ({ id: p.id, name: p.name, categoryId: p.categoryId })));
  const [err, setErr] = useState<ApiError | null>(null);
  const save = useMutation({
    mutationFn: () => api(`/suppliers/${s.id}`, { method: "PATCH", body: { name: f.name.trim(), domain: f.domain.trim() || null, city: f.city.trim() || null, productIds: prods.map((p) => p.id) } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["suppliers"] }); qc.invalidateQueries({ queryKey: ["calls"] }); toast("مشخصات ذخیره شد", "success"); onDone(); },
    onError: (e) => setErr(e instanceof ApiError ? e : new ApiError(0, "ذخیره نشد")),
  });
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <form className="space-y-3.5" onSubmit={(e) => { e.preventDefault(); setErr(null); save.mutate(); }}>
      <h3 className="pe-10 text-[15px] font-black text-navy-deep">ویرایش تأمین‌کننده</h3>
      <Field label="نام" required error={err?.fields?.name}><input value={f.name} onChange={(e) => set("name", e.target.value)} className="field" autoFocus /></Field>
      <Field label="دامنهٔ وب‌سایت" hint="اختیاری" error={err?.status === 409 ? undefined : err?.fields?.domain}>
        <input value={f.domain} onChange={(e) => set("domain", e.target.value)} dir="ltr" className="field text-left" placeholder="example.ir" />
      </Field>
      <Field label="شهر" hint="اختیاری"><input value={f.city} onChange={(e) => set("city", e.target.value)} className="field" /></Field>
      <Field label="محصولات" hint="اختیاری؛ امتیاز «تطابق محصول» در کشف از همین‌ها می‌آید"><ProductPicker value={prods} onChange={setProds} /></Field>
      {err && !err.fields?.name && (err.status === 409 || !err.fields?.domain) && <p role="alert" className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">{err.message}</p>}
      <div className="flex gap-2.5">
        <button disabled={save.isPending || f.name.trim().length < 2} className="btn-triboon flex-1 justify-center py-2.5 text-[12.5px] disabled:opacity-50">{save.isPending ? "در حال ذخیره…" : "ذخیره"}</button>
        <button type="button" onClick={onDone} className="btn-ghost px-5 py-2.5 text-[12.5px]">انصراف</button>
      </div>
    </form>
  );
}

/** افزودن یا اصلاح مخاطب (نام، سمت، شماره). */
type ContactTitle = "mr" | "ms" | "";
const TITLE_PREFIX: Record<Exclude<ContactTitle, "">, string> = { mr: "آقای", ms: "خانم" };

function isPersonPrefixedName(rawName: string): boolean {
  return /^(?:آقای|آقا|(?:سرکار\s+)?خانم)\s+/.test(rawName.trim());
}

/** فرم «شخص» همیشه نام را با آقای/خانم ذخیره می‌کند؛ بقیهٔ نام‌ها = شمارهٔ شرکت (بخش/تلفن شرکت). */
function parsePersonNameFields(rawName: string): { title: ContactTitle; name: string } {
  const raw = rawName.trim();
  if (/^(?:آقای|آقا)\s+/.test(raw)) return { title: "mr", name: raw.replace(/^(?:آقای|آقا)\s+/, "").trim() };
  if (/^(?:سرکار\s+)?خانم\s+/.test(raw)) return { title: "ms", name: raw.replace(/^(?:سرکار\s+)?خانم\s+/, "").trim() };
  return { title: "", name: raw };
}

function parseContactInitial(edit?: SupplierDetailDto["contacts"][number]): {
  kind: "person" | "company";
  title: ContactTitle;
  name: string;
  companyLabel: string;
  role: string;
  phone: string;
  extension: string;
  attnTitle: ContactTitle;
  attnName: string;
} {
  const empty = {
    kind: "person" as const, title: "" as ContactTitle, name: "", companyLabel: "", role: "", phone: "",
    extension: "", attnTitle: "" as ContactTitle, attnName: "",
  };
  if (!edit) return empty;
  const rawName = (edit.name ?? "").trim();
  const phone = edit.phone ?? edit.phoneRaw ?? "";
  const role = edit.role ?? "";
  if (edit.phoneExtension || edit.attnName) {
    const attn = parsePersonNameFields(edit.attnName ?? "");
    return {
      kind: "company", title: "", name: "", companyLabel: rawName === "تلفن شرکت" ? "" : rawName, role, phone,
      extension: edit.phoneExtension ?? "", attnTitle: attn.title, attnName: attn.name,
    };
  }
  if (/^(?:آقای|آقا)\s+/.test(rawName)) {
    return { ...empty, kind: "person", title: "mr", name: rawName.replace(/^(?:آقای|آقا)\s+/, "").trim(), role, phone };
  }
  if (/^(?:سرکار\s+)?خانم\s+/.test(rawName)) {
    return { ...empty, kind: "person", title: "ms", name: rawName.replace(/^(?:سرکار\s+)?خانم\s+/, "").trim(), role, phone };
  }
  if (role.trim() && !isPersonPrefixedName(rawName)) {
    return { ...empty, kind: "person", title: "", name: rawName, role, phone };
  }
  if (rawName === "تلفن شرکت" || !rawName || !isPersonPrefixedName(rawName)) {
    return { ...empty, kind: "company", companyLabel: rawName === "تلفن شرکت" ? "" : rawName, phone };
  }
  return { ...empty, kind: "person", title: "", name: rawName, role, phone };
}

function stripTitlePrefix(name: string): string {
  return name.trim().replace(/^(?:آقای|آقا|(?:سرکار\s+)?خانم)\s+/, "").trim();
}

export function ContactForm({ supplierId, edit, onDone }: { supplierId: string; edit?: SupplierDetailDto["contacts"][number]; onDone: () => void }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [f, setF] = useState(() => parseContactInitial(edit));
  const [err, setErr] = useState<ApiError | null>(null);

  useEffect(() => {
    setF(parseContactInitial(edit));
    setErr(null);
  }, [supplierId, edit?.id]);
  const save = useMutation({
    mutationFn: () => {
      const cleanName = stripTitlePrefix(f.name);
      const cleanAttn = stripTitlePrefix(f.attnName);
      const finalName = f.kind === "company"
        ? (f.companyLabel.trim() || "تلفن شرکت")
        : (f.title ? `${TITLE_PREFIX[f.title]} ${cleanName}` : cleanName);
      const finalAttn = f.kind === "company" && f.attnName.trim()
        ? (f.attnTitle ? `${TITLE_PREFIX[f.attnTitle]} ${cleanAttn}` : cleanAttn)
        : null;
      return api<{ existing?: boolean }>(edit ? `/suppliers/${supplierId}/contacts/${edit.id}` : `/suppliers/${supplierId}/contacts`, {
        method: edit ? "PATCH" : "POST",
        body: f.kind === "company"
          ? {
            name: finalName || null,
            role: f.role.trim() || null,
            phone: f.phone.trim() || null,
            phoneExtension: f.extension.trim() || null,
            attnName: finalAttn,
          }
          : {
            name: finalName || null,
            role: f.role.trim() || null,
            phone: f.phone.trim() || null,
            phoneExtension: null,
            attnName: null,
          },
      });
    },
    onSuccess: (r) => {
      for (const k of ["suppliers", "calls", "leads", "contacts"]) qc.invalidateQueries({ queryKey: [k] });
      toast(r.existing ? "این شماره از قبل برای همین تأمین‌کننده ثبت بود" : edit ? "مخاطب ذخیره شد" : "مخاطب افزوده شد", r.existing ? "info" : "success");
      onDone();
    },
    onError: (e) => setErr(e instanceof ApiError ? e : new ApiError(0, "ذخیره نشد")),
  });
  const canSave = f.kind === "company"
    ? !!f.phone.trim()
    : !!f.title && !!stripTitlePrefix(f.name) && !!f.phone.trim();
  return (
    <form className="space-y-3.5" onSubmit={(e) => { e.preventDefault(); if (!canSave) return; setErr(null); save.mutate(); }}>
      <h3 className="pe-10 text-[15px] font-black text-navy-deep">{edit ? "ویرایش مخاطب" : "افزودن مخاطب"}</h3>
      <div className="inline-flex w-full items-center gap-1 rounded-xl bg-surface/75 p-1" role="tablist" aria-label="نوع مخاطب">
        <button
          type="button"
          role="tab"
          aria-selected={f.kind === "person"}
          onClick={() => setF((x) => ({
            ...x,
            kind: "person",
            name: x.name.trim() || x.attnName.trim() || x.companyLabel.trim(),
            companyLabel: "",
            extension: "",
            attnName: "",
            attnTitle: "",
          }))}
          className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[11.5px] font-extrabold transition ${
            f.kind === "person" ? "bg-panel text-navy-deep shadow-xs" : "text-mist hover:text-navy"
          }`}
        >
          <UserRound size={13} /> شخص
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={f.kind === "company"}
          onClick={() => setF((x) => ({
            ...x,
            kind: "company",
            companyLabel: x.companyLabel.trim() || x.name.trim(),
            name: "",
            title: "",
          }))}
          className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[11.5px] font-extrabold transition ${
            f.kind === "company" ? "bg-panel text-navy-deep shadow-xs" : "text-mist hover:text-navy"
          }`}
        >
          <Building2 size={13} /> شمارهٔ شرکت
        </button>
      </div>

      {f.kind === "person" ? (
        <>
          <div className="grid gap-3 sm:grid-cols-[auto_1fr]">
            <Field label="عنوان" required>
              <div className="inline-flex h-[42px] items-center gap-1 rounded-xl border border-navy/12 bg-surface/60 p-1" role="radiogroup" aria-label="جنسیت">
                {([["mr", "آقای"], ["ms", "خانم"]] as const).map(([val, label]) => {
                  const active = f.title === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setF((x) => ({ ...x, title: val }))}
                      className={`h-full rounded-lg px-3.5 text-[12px] font-extrabold transition ${
                        active ? "bg-vio text-ink shadow-xs" : "text-mist hover:text-navy"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </Field>
            <Field label="نام" required error={err?.fields?.name}>
              <input value={f.name} onChange={(e) => setF((x) => ({ ...x, name: e.target.value }))} className="field" autoFocus placeholder="مثلاً احمدی" />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="شمارهٔ تماس" required hint="موبایل یا ثابت" error={err?.fields?.phone}>
              <input value={f.phone} onChange={(e) => setF((x) => ({ ...x, phone: e.target.value }))} dir="ltr" inputMode="tel" className="field text-left" placeholder="۰۹۱۲…" />
            </Field>
            <Field label="سمت" hint="اختیاری">
              <input value={f.role} onChange={(e) => setF((x) => ({ ...x, role: e.target.value }))} className="field" placeholder="مثلاً مدیر فروش" />
            </Field>
          </div>
        </>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="شمارهٔ تماس" required hint="تلفن ثابت یا موبایل شرکت" error={err?.fields?.phone}>
              <input value={f.phone} onChange={(e) => setF((x) => ({ ...x, phone: e.target.value }))} dir="ltr" inputMode="tel" className="field text-left" autoFocus placeholder="۰۲۱۸۸۷۷…" />
            </Field>
            <Field label="داخلی" hint="اختیاری" error={err?.fields?.phoneExtension}>
              <input value={f.extension} onChange={(e) => setF((x) => ({ ...x, extension: e.target.value }))} dir="ltr" inputMode="numeric" className="field text-left" placeholder="مثلاً ۱۰۰" />
            </Field>
          </div>
          <Field label="بخش / عنوان" hint="اختیاری">
            <input value={f.companyLabel} onChange={(e) => setF((x) => ({ ...x, companyLabel: e.target.value }))} className="field" placeholder="مثلاً دفتر مرکزی یا فروش" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-[auto_1fr]">
            <Field label="عنوان مخاطب" hint="اختیاری">
              <div className="inline-flex h-[42px] items-center gap-1 rounded-xl border border-navy/12 bg-surface/60 p-1" role="radiogroup" aria-label="جنسیت مخاطب پشت خط">
                {([["mr", "آقای"], ["ms", "خانم"]] as const).map(([val, label]) => {
                  const active = f.attnTitle === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setF((x) => ({ ...x, attnTitle: x.attnTitle === val ? "" : val }))}
                      className={`h-full rounded-lg px-3.5 text-[12px] font-extrabold transition ${
                        active ? "bg-vio text-ink shadow-xs" : "text-mist hover:text-navy"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </Field>
            <Field label="نام مخاطب" hint="اختیاری">
              <input value={f.attnName} onChange={(e) => setF((x) => ({ ...x, attnName: e.target.value }))} className="field" placeholder="مثلاً کریمی" />
            </Field>
          </div>
          <Field label="سمت" hint="اختیاری">
            <input value={f.role} onChange={(e) => setF((x) => ({ ...x, role: e.target.value }))} className="field" placeholder="مثلاً مدیر مالی" />
          </Field>
        </>
      )}

      {err && !err.fields && <p role="alert" className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">{err.message}</p>}
      <div className="flex gap-2.5">
        <button disabled={save.isPending || !canSave} className="btn-triboon flex-1 justify-center py-2.5 text-[12.5px] disabled:opacity-50">{save.isPending ? "در حال ذخیره…" : "ذخیره"}</button>
        <button type="button" onClick={onDone} className="btn-ghost px-5 py-2.5 text-[12.5px]">انصراف</button>
      </div>
    </form>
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


type DraftContact = { name: string; role: string; phone: string; channel: "tel" | "whatsapp" };
const emptyContact = (): DraftContact => ({ name: "", role: "", phone: "", channel: "tel" });

export type AddSupplierDone = { supplierId: string; leadId?: string; requestId?: number };

type AddLeadsResponse = {
  added: number;
  skipped: number;
  skippedActive: number;
  skippedDnc: number;
  leads: { id: string; supplierId: string; ownerId: string; stage: string }[];
};

const PIPELINE_LOOKUP_LIMIT = 8;

/** جست‌وجوی تأمین‌کنندهٔ موجود — فقط مودال پایپ‌لاین */
function SupplierNamePipelineLookup({
  name,
  onNameChange,
  selected,
  onSelect,
  onClear,
  error,
}: {
  name: string;
  onNameChange: (v: string) => void;
  selected: SupplierListItem | null;
  onSelect: (s: SupplierListItem) => void;
  onClear: () => void;
  error?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [dq, setDq] = useState(name);
  const [debounced, setDebounced] = useState("");

  useEffect(() => setDq(name), [name]);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(dq.trim()), 300);
    return () => clearTimeout(t);
  }, [dq]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);

  const found = useQuery({
    queryKey: ["suppliers", "pipeline-name", debounced],
    queryFn: () => api<SupplierListDto>(`/suppliers?q=${encodeURIComponent(debounced)}`),
    enabled: debounced.length >= 2 && !selected,
    staleTime: 10_000,
  });
  const hits = (found.data?.items ?? []).slice(0, PIPELINE_LOOKUP_LIMIT);
  const showList = open && !selected && debounced.length >= 2 && (found.isFetching || hits.length > 0);

  if (selected) {
    return (
      <div className="rounded-2xl border border-vio/25 bg-vio/8 px-3.5 py-3">
        <p className="text-[11px] font-black text-vio">متصل به تأمین‌کنندهٔ موجود</p>
        <p className="mt-1 text-[13px] font-black text-navy-deep">{selected.name}</p>
        <p className="mt-0.5 text-[10.5px] font-bold text-mist">
          {[selected.domain, selected.city, selected.phone].filter(Boolean).join(" · ")}
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <Link to={`/suppliers/${selected.id}`} className="text-[11px] font-extrabold text-vio underline">باز کردن پرونده</Link>
          <button type="button" onClick={onClear} className="text-[11px] font-extrabold text-mist underline hover:text-navy-deep">تأمین‌کنندهٔ دیگر</button>
        </div>
      </div>
    );
  }

  return (
    <div ref={wrap} className="relative space-y-0">
      <Field label="نام تأمین‌کننده" required error={error}>
        <input
          value={dq}
          onChange={(e) => { onNameChange(e.target.value); setDq(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          className="field"
          autoFocus
          placeholder="مثلاً فروشگاه گل‌های ایران"
          autoComplete="off"
          role="combobox"
          aria-expanded={showList}
          aria-haspopup="listbox"
        />
      </Field>
      {showList && (
        <ul role="listbox" className="absolute inset-x-0 top-full z-20 mt-1 max-h-52 overflow-y-auto rounded-2xl border border-navy/12 bg-panel py-1 shadow-lg">
          {found.isFetching && hits.length === 0 && (
            <li className="px-3 py-2 text-[11px] font-bold text-mist">در حال جست‌وجو…</li>
          )}
          {!found.isFetching && hits.length === 0 && (
            <li className="px-3 py-2 text-[11px] font-bold text-mist">تأمین‌کننده‌ای پیدا نشد — می‌توانید جدید ثبت کنید</li>
          )}
          {hits.map((s) => {
            const sub = [s.domain, s.city, s.phone].filter(Boolean).join(" · ");
            const dnc = s.doNotContact;
            return (
              <li key={s.id} role="option" aria-disabled={dnc}>
                {dnc ? (
                  <HoverTip text="تماس نگیرید — به پایپ‌لاین اضافه نمی‌شود">
                    <div className="flex cursor-not-allowed items-center justify-between gap-2 px-3 py-2 opacity-55">
                      <div className="min-w-0 text-start">
                        <div className="truncate text-[12px] font-black text-navy-deep">{s.name}</div>
                        {sub && <div className="truncate text-[10px] font-bold text-mist" dir="ltr">{sub}</div>}
                      </div>
                      <span className="shrink-0 rounded-full bg-rose-soft/15 px-2 py-0.5 text-[9px] font-black text-rose-deep">تماس نگیرید</span>
                    </div>
                  </HoverTip>
                ) : (
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-3 py-2 text-start transition hover:bg-surface/80"
                    onClick={() => { onSelect(s); setOpen(false); onNameChange(s.name); setDq(s.name); }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12px] font-black text-navy-deep">{s.name}</div>
                      {sub && <div className="truncate text-[10px] font-bold text-mist" dir="ltr">{sub}</div>}
                    </div>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

async function postRequestLeads(requestId: string, supplierId: string, stage?: ActiveStageId): Promise<AddLeadsResponse> {
  return api<AddLeadsResponse>(`/requests/${requestId}/leads`, {
    method: "POST",
    body: { supplierIds: [supplierId], ...(stage ? { stage } : {}) },
  });
}

function assertLeadsAdded(res: AddLeadsResponse) {
  if (res.added > 0 && res.leads.length) return;
  if (res.skippedDnc > 0) throw new ApiError(409, "تماس نگیرید برای این تأمین‌کننده فعال است");
  if (res.skippedActive > 0) throw new ApiError(409, "این تأمین‌کننده از قبل در پایپ‌لاین این نیاز است");
  throw new ApiError(409, "سرنخ به پایپ‌لاین اضافه نشد");
}

export function AddSupplierForm({
  onDone,
  initialRequestId,
  initialStage = "queued",
  pipelineMode,
}: {
  onDone: (result: AddSupplierDone) => void;
  initialRequestId?: number | null;
  initialStage?: ActiveStageId;
  pipelineMode?: boolean;
}) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const me = useMe();
  const can = useCan();
  // پیش‌نویس: با قطع اینترنت یا بستن اتفاقی پنجره، چیزی که تایپ شده از بین نمی‌رود
  const draftKey = `add-supplier:${me.id}`;
  type Draft = { f: { name: string; domain: string; city: string; notes: string }; people: DraftContact[]; requestId: string; prods?: ProductLite[] };
  const saved = useRef(readDraft<Draft>(draftKey)).current;
  const [f, setF] = useState(saved?.f ?? { name: "", domain: "", city: "", notes: "" });
  const [people, setPeople] = useState<DraftContact[]>(saved?.people?.length ? saved.people : [emptyContact()]);
  const [prods, setProds] = useState<ProductLite[]>(saved?.prods ?? []);
  const [requestId, setRequestId] = useState(initialRequestId ? String(initialRequestId) : (saved?.requestId ?? ""));
  const [selectedExisting, setSelectedExisting] = useState<SupplierListItem | null>(null);
  const [restored, setRestored] = useState(!!saved);
  const blank = !f.name.trim() && !f.domain.trim() && !f.city.trim() && !f.notes.trim() && people.every((c) => !c.name.trim() && !c.phone.trim() && !c.role.trim()) && prods.length === 0;
  useDraftSave(draftKey, { f, people, requestId, prods } satisfies Draft, blank);
  const resetDraft = () => { clearDraft(draftKey); setRestored(false); setF({ name: "", domain: "", city: "", notes: "" }); setPeople([emptyContact()]); setProds([]); };
  const [err, setErr] = useState<ApiError | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const setPerson = (i: number, patch: Partial<DraftContact>) => setPeople((l) => l.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  // تکراری بودن دامنه را همان‌جا نشان می‌دهیم، نه بعد از ثبت
  const domainKey = normalizeDomain(f.domain) ?? "";
  const dup = useQuery({
    queryKey: ["suppliers", "dup", domainKey],
    queryFn: () => api<SupplierListDto>(`/suppliers?q=${encodeURIComponent(domainKey)}`),
    enabled: domainKey.length >= 4,
    staleTime: 15_000,
  });
  const existing = dup.data?.items.find((s) => s.domain === domainKey);
  const reqs = useQuery({ queryKey: ["requests", "pipeline-picker"], queryFn: () => api<RequestItemDto[]>("/requests?status=active&limit=200"), staleTime: 60_000 });
  const [createdReq, setCreatedReq] = useState<{ value: string; label: string } | null>(null);
  const reqOptions = [
    ...(reqs.data ?? []).map((r) => ({ value: String(r.id), label: r.title })),
    ...(createdReq && !(reqs.data ?? []).some((r) => String(r.id) === createdReq.value) ? [createdReq] : []),
  ];
  const createRequest = async (title: string) => {
    const r = await api<RequestItemDto>("/requests", { method: "POST", body: { title } });
    await qc.invalidateQueries({ queryKey: ["requests"] });
    const opt = { value: String(r.id), label: r.title };
    setCreatedReq(opt);
    toast(`نیاز «${r.title}» ثبت شد`, "success");
    return opt;
  };

  const filled = people.filter((c) => c.name.trim() || c.phone.trim());
  const needRequired = !!pipelineMode;
  const needLocked = pipelineMode && !!initialRequestId;
  const stageTitle = stageById(initialStage).title;

  const linkExisting = !!(pipelineMode && selectedExisting);

  const save = useMutation({
    mutationFn: async () => {
      if (needRequired && !requestId) throw new ApiError(400, "نیاز را انتخاب کنید");
      if (linkExisting && selectedExisting) {
        const added = await postRequestLeads(requestId, selectedExisting.id, initialStage);
        assertLeadsAdded(added);
        return { supplierId: selectedExisting.id, leadId: added.leads[0]?.id, requestId: Number(requestId), linked: true as const };
      }
      const r = await api<{ id: string }>("/suppliers", {
        method: "POST",
        body: {
          name: f.name, ...(f.domain.trim() && { domain: f.domain }), ...(f.city.trim() && { city: f.city }), ...(f.notes.trim() && { notes: f.notes }),
          contacts: filled.map((c) => ({ name: c.name, role: c.role, phone: c.phone, channel: c.channel })),
          ...(prods.length && { productIds: prods.map((p) => p.id) }),
        },
      });
      let leadId: string | undefined;
      if (requestId) {
        const added = await postRequestLeads(requestId, r.id, pipelineMode ? initialStage : undefined);
        if (pipelineMode) assertLeadsAdded(added);
        leadId = added.leads?.[0]?.id;
      }
      return { supplierId: r.id, leadId, requestId: requestId ? Number(requestId) : undefined, linked: false as const };
    },
    onSuccess: (r) => {
      clearDraft(draftKey);
      setSelectedExisting(null);
      for (const k of ["suppliers", "leads", "requests", "contacts"]) qc.invalidateQueries({ queryKey: [k] });
      const msg = r.linked
        ? `به پایپ‌لاین در مرحلهٔ «${stageTitle}» وصل شد`
        : r.requestId
          ? pipelineMode
            ? `تأمین‌کننده در مرحلهٔ «${stageTitle}» اضافه شد`
            : "تأمین‌کننده افزوده و به پایپ‌لاین نیاز اضافه شد"
          : "تأمین‌کننده افزوده شد";
      toast(msg, "success");
      onDone(r);
    },
    onError: (e) => {
      const ae = e instanceof ApiError ? e : new ApiError(0, "ثبت نشد");
      setErr(ae);
      if (pipelineMode && (ae.status === 409 || ae.message.includes("پایپ‌لاین") || ae.message.includes("تماس نگیرید"))) {
        toast(ae.message, "danger");
      }
    },
  });
  const phoneErr = (i: number) => err?.fields?.[`contacts.${i}.phone`];

  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); setErr(null); save.mutate(); }}>
      <div className="pe-10">
        <h3 className="text-[15px] font-black text-navy-deep">افزودن تأمین‌کننده</h3>
        <p className="mt-0.5 text-[11px] font-bold text-mist">
          {pipelineMode
            ? "نام را تایپ کنید؛ اگر در سیستم بود مستقیم به پایپ‌لاین وصل می‌شود."
            : "فقط نام لازم است؛ هرچه بیشتر بدانید، امتیازدهی و پیگیری دقیق‌تر می‌شود."}
        </p>
      </div>
      {restored && (
        <div role="status" className="flex items-center gap-3 rounded-xl bg-gold/10 px-3 py-2 text-[11.5px] font-bold text-gold-deep">
          پیش‌نویس قبلی شما بازیابی شد.
          <button type="button" onClick={resetDraft} className="ms-auto underline">پاک‌کردن و شروع از نو</button>
        </div>
      )}

      <fieldset className="space-y-3.5">
        <legend className="mb-1 text-[11px] font-black text-vio">مشخصات شرکت</legend>
        {pipelineMode ? (
          <div className={`grid gap-3 ${linkExisting ? "" : "sm:grid-cols-2"}`}>
            <SupplierNamePipelineLookup
              name={f.name}
              onNameChange={(v) => { set("name", v); if (selectedExisting) setSelectedExisting(null); }}
              selected={selectedExisting}
              onSelect={setSelectedExisting}
              onClear={() => { setSelectedExisting(null); set("name", ""); }}
              error={err?.fields?.name}
            />
            {!linkExisting && (
              <Field label="دامنهٔ وب‌سایت" hint="اختیاری" error={err?.fields?.domain && err.status !== 409 ? err.fields.domain : undefined}>
                <input value={f.domain} onChange={(e) => set("domain", e.target.value)} dir="ltr" className="field text-left" placeholder="example.ir" />
              </Field>
            )}
          </div>
        ) : (
          <>
            <Field label="نام تأمین‌کننده" required error={err?.fields?.name}><input value={f.name} onChange={(e) => set("name", e.target.value)} className="field" autoFocus placeholder="مثلاً فروشگاه گل‌های ایران" /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="دامنهٔ وب‌سایت" hint="اختیاری" error={err?.fields?.domain && err.status !== 409 ? err.fields.domain : undefined}>
                <input value={f.domain} onChange={(e) => set("domain", e.target.value)} dir="ltr" className="field text-left" placeholder="example.ir" />
              </Field>
              <Field label="شهر" hint="اختیاری"><input value={f.city} onChange={(e) => set("city", e.target.value)} className="field" placeholder="مثلاً تهران" /></Field>
            </div>
          </>
        )}
        {!linkExisting && existing && (
          <p role="alert" className="flex flex-wrap items-center gap-x-2 rounded-xl bg-gold/12 px-3 py-2 text-[11.5px] font-bold text-gold-deep">
            این دامنه قبلاً با نام «{existing.name}» ثبت شده است.
            <Link to={`/suppliers/${existing.id}`} className="underline">باز کردن تأمین‌کنندهٔ موجود</Link>
          </p>
        )}
        {!pipelineMode && (
          <Field label="محصولات" hint="اختیاری؛ امتیاز «تطابق محصول» در کشف از همین‌ها می‌آید"><ProductPicker value={prods} onChange={setProds} /></Field>
        )}
        {!pipelineMode && (
          <Field label="یادداشت" hint="اختیاری"><textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={2} className="field resize-none" placeholder="چه محصولی دارد؟ از کجا معرفی شده؟" /></Field>
        )}
      </fieldset>

      <fieldset className="space-y-1.5">
        <legend className="mb-1 text-[11px] font-black text-vio">افزودن به پایپ‌لاین</legend>
        <Field label="نیاز" required={needRequired} optional={!needRequired} error={needRequired && !requestId && err?.message === "نیاز را انتخاب کنید" ? err.message : undefined}>
          <Combobox
            value={requestId}
            onChange={(v) => setRequestId(v)}
            ariaLabel="نیاز"
            placeholder={needRequired ? "نیاز را انتخاب یا تایپ کنید" : "بدون نیاز (فقط ثبت در فهرست)"}
            emptyLabel={!needRequired ? "بدون نیاز (فقط ثبت در فهرست)" : undefined}
            disabled={needLocked}
            openOnHover={false}
            createNoun="نیاز"
            onCreate={can("requests.create") ? createRequest : undefined}
            options={reqOptions}
          />
        </Field>
        <p className="text-[10.5px] font-bold text-mist">
          {pipelineMode
            ? linkExisting
              ? `با تأیید، همان تأمین‌کننده در مرحلهٔ «${stageTitle}» روی تخته ظاهر می‌شود.`
              : `با ثبت، سرنخ در مرحلهٔ «${stageTitle}» همان نیاز روی تخته پایپ‌لاین ظاهر می‌شود.`
            : "با انتخاب نیاز، تأمین‌کننده مستقیم در مرحلهٔ «در صف تماس» همان نیاز قرار می‌گیرد."}
        </p>
      </fieldset>

      {!linkExisting && <fieldset className="space-y-2.5">
        <legend className="mb-1 flex w-full items-center justify-between text-[11px] font-black text-vio">
          <span>مخاطب‌ها</span>
          <button type="button" onClick={() => setPeople((l) => (l.length < 10 ? [...l, emptyContact()] : l))} className="inline-flex items-center gap-1 rounded-full bg-vio/8 px-2.5 py-1 text-[10.5px] font-extrabold text-vio transition hover:bg-vio/14"><Plus size={12} /> مخاطب دیگر</button>
        </legend>
        {people.map((c, i) => (
          <div key={i} className="rounded-2xl border border-navy/10 bg-surface/30 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[10.5px] font-black text-mist">{i === 0 ? "مخاطب اصلی" : `مخاطب ${faNum(i + 1)}`}</span>
              {people.length > 1 && <button type="button" onClick={() => setPeople((l) => l.filter((_, j) => j !== i))} aria-label="حذف مخاطب" className="grid size-6 place-items-center rounded-full text-mist transition hover:bg-rose-soft/10 hover:text-rose-deep"><Trash2 size={13} /></button>}
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <input value={c.name} onChange={(e) => setPerson(i, { name: e.target.value })} className="field" placeholder="نام (مثلاً آقای احمدی)" aria-label="نام مخاطب" />
              <input value={c.role} onChange={(e) => setPerson(i, { role: e.target.value })} className="field" placeholder="سمت (مثلاً مدیر فروش)" aria-label="سمت مخاطب" />
            </div>
            <div className="mt-2.5">
              <input value={c.phone} onChange={(e) => setPerson(i, { phone: e.target.value })} dir="ltr" inputMode="tel" className="field w-full text-left" placeholder="۰۹۱۲…" aria-label="شمارهٔ تماس" />
            </div>
            {phoneErr(i) && <p role="alert" className="mt-1.5 text-[11px] font-bold text-rose-deep">شمارهٔ این مخاطب معتبر نیست</p>}
          </div>
        ))}
      </fieldset>}

      {err && !err.fields?.name && !Object.keys(err.fields ?? {}).some((k) => k.startsWith("contacts.")) && !err.fields?.phone && <p role="alert" className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">{err.message}{err.status === 409 && err.fields?.domain && <Link to={`/suppliers/${err.fields.domain}`} className="ms-2 underline">باز کردن</Link>}</p>}
      <FormActions>
        <button
          disabled={
            save.isPending
            || (needRequired && !requestId)
            || (linkExisting ? !selectedExisting : f.name.trim().length < 2 || !!existing)
          }
          className="btn-triboon flex-1 justify-center py-3 text-[13px] disabled:opacity-50"
        >
          {save.isPending ? "در حال ثبت…" : pipelineMode ? "افزودن به پایپ‌لاین" : "ثبت تأمین‌کننده"}
        </button>
      </FormActions>
    </form>
  );
}


/** ادغام یک رکورد تکراری در رکورد اصلی: رکورد اصلی را جست‌وجو و انتخاب کنید؛ همه‌چیز این رکورد به آن می‌رود و این رکورد حذف می‌شود. */
function MergeDialog({ from, onDone }: { from: { id: string; name: string }; onDone: (intoId: string) => void }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const confirm = useConfirm();
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  useEffect(() => { const t = setTimeout(() => setDq(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const found = useQuery({ queryKey: ["suppliers", "merge-search", dq], queryFn: () => api<SupplierListDto>(`/suppliers?q=${encodeURIComponent(dq)}`), enabled: dq.length >= 2 });
  const merge = useMutation({
    mutationFn: (intoId: string) => api<{ id: string; name: string }>(`/suppliers/${from.id}/merge`, { method: "POST", body: { intoId } }),
    onSuccess: async (r) => { await qc.invalidateQueries({ queryKey: ["suppliers"] }); toast(`ادغام شد؛ حالا «${r.name}» همهٔ سابقه را دارد`, "success"); onDone(r.id); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ادغام نشد", "danger"),
  });
  const items = (found.data?.items ?? []).filter((x) => x.id !== from.id);
  return (
    <div className="space-y-3 p-1">
      <h3 className="text-[15px] font-black text-navy-deep">ادغام «{from.name}» در رکورد دیگر</h3>
      <p className="text-[11.5px] font-bold leading-6 text-mist">رکوردی را که تاریخچهٔ بیشتری دارد (توافق، تماس) انتخاب کنید. مخاطب‌ها، سرنخ‌ها، تماس‌ها، توافق‌ها، محصولات و سابقهٔ یکتانت به آن می‌روند و «{from.name}» حذف می‌شود. برگشت ندارد.</p>
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-mist/60" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="نام یا دامنهٔ رکورد اصلی…" className="field pr-9!" aria-label="جست‌وجوی رکورد اصلی" />
      </div>
      <ul className="max-h-64 space-y-1.5 overflow-y-auto">
        {dq.length < 2 && <li className="py-3 text-center text-[11px] font-bold text-mist">حداقل دو حرف بنویسید</li>}
        {dq.length >= 2 && !found.isFetching && items.length === 0 && <li className="py-3 text-center text-[11px] font-bold text-mist">چیزی پیدا نشد</li>}
        {items.map((x) => (
          <li key={x.id}>
            <button type="button" disabled={merge.isPending}
              onClick={async () => { if (await confirm.yes({ title: "ادغام برگشت‌ناپذیر است", message: `«${from.name}» در «${x.name}» ادغام و حذف شود؟`, confirmLabel: "ادغام کن", danger: true })) merge.mutate(x.id); }}
              className="flex w-full items-center gap-3 rounded-xl border border-navy/10 bg-surface/50 px-3 py-2 text-start transition hover:border-mint/40 hover:bg-mint/[0.05] disabled:opacity-50">
              <span className="min-w-0 flex-1"><span className="block truncate text-[12.5px] font-extrabold text-navy-deep">{x.name}</span><span className="block truncate text-[10.5px] font-bold text-mist" dir="ltr">{x.domain ?? "بدون دامنه"}</span></span>
              <span className="shrink-0 text-[10.5px] font-bold text-mist">{faNum(x.deals)} توافق · {faNum(x.calls)} تماس</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
