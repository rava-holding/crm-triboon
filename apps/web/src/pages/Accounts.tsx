import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams, useSearchParams, Link } from "react-router";
import { ArrowRight, Banknote, CalendarClock, Download, ExternalLink, Link2, MessageSquare, Plus, Scale, Search, ShieldAlert, Trash2 } from "lucide-react";
import {
  ENTRY_TYPES, ENTRY_LABELS, faNum, fmtShort, fmtToman, parseToman, fmtAgo,
  type AccountSummaryDto, type CommentDto, type EntryDto, type FacilityDto, type SupplierListDto,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useCan } from "../lib/auth";
import { useApp, usePageTitle } from "../lib/store";
import { Chip, colorFor, EmptyHint, Field, Modal, Select, initialOf } from "../components/ui";
import { EntriesList, EntryForm, FacilityCard, FacilityForm, SummaryCards, UsageBar, VoidDialog, jd, netText } from "../components/AccountParts";
import { useConfirm } from "../components/ConfirmDialog";

interface OverviewRow { supplier: { id: string; name: string; domain: string | null }; summary: AccountSummaryDto; lastActivity: string | null }
interface Overview { rows: OverviewRow[]; totals: AccountSummaryDto }
interface AccountData { supplier: { id: string; name: string; domain: string | null }; summary: AccountSummaryDto; facilities: FacilityDto[]; entries: EntryDto[]; comments: CommentDto[] }
interface LinkRow { id: number; label: string; expiresAt: string | null; revoked: boolean; lastViewedAt: string | null; views: number; createdAt: string }

const FILTERS = [["all", "همه"], ["disputes", "مغایرت باز"], ["expiring", "منقضی‌شونده"], ["owe", "ما بدهکاریم"], ["owed", "آن‌ها بدهکارند"]] as const;

/* ---------- نمای کلی ---------- */
export function AccountsPage() {
  const can = useCan();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all");
  const [q, setQ] = useState("");
  const [picking, setPicking] = useState(false);
  const data = useQuery({ queryKey: ["accounts", "overview"], queryFn: () => api<Overview>("/accounts") });
  const rows = useMemo(() => (data.data?.rows ?? []).filter((r) => {
    if (q.trim() && !`${r.supplier.name} ${r.supplier.domain ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())) return false;
    if (filter === "disputes") return r.summary.openDisputes > 0;
    if (filter === "expiring") return r.summary.expiringSoon > 0;
    if (filter === "owe") return r.summary.net > 0;
    if (filter === "owed") return r.summary.net < 0;
    return true;
  }), [data.data, filter, q]);
  const t = data.data?.totals;

  return (
    <div className="space-y-5">
      {t && <SummaryCards s={t} />}

      <section className="glass flex flex-wrap items-center gap-2.5 rounded-3xl p-3 sm:p-4">
        <div className="relative min-w-[220px] flex-1">
          <Search size={15} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist/60" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجوی طرف‌حساب…" className="field rounded-full! py-2.5! pr-10! text-[12.5px]" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map(([id, label]) => (
            <button key={id} onClick={() => setFilter(id)} aria-pressed={filter === id}
              className={`rounded-full px-3.5 py-1.5 text-[11.5px] font-extrabold transition ${filter === id ? "bg-navy-deep text-ink" : "bg-surface/70 text-navy/80 hover:bg-surface"}`}>{label}</button>
          ))}
        </div>
        {can("accounts.manage") && <button onClick={() => setPicking(true)} className="btn-triboon ms-auto px-4 py-2.5 text-[12px]"><Plus size={14} /> طرف‌حساب یا تعهد تازه</button>}
      </section>

      {data.isPending && <p className="py-10 text-center text-[12px] font-bold text-mist">در حال بارگذاری…</p>}
      {data.data && rows.length === 0 && <EmptyHint icon={<Scale size={22} />} text={data.data.rows.length ? "طرف‌حسابی با این فیلتر نیست" : "هنوز حسابی ثبت نشده؛ با «طرف‌حساب یا تعهد تازه» شروع کنید."} />}

      {rows.length > 0 && (
        <section className="glass overflow-hidden rounded-3xl">
          <div className="hidden grid-cols-[minmax(0,1.8fr)_minmax(0,1.5fr)_minmax(0,1.5fr)_minmax(0,1.4fr)_minmax(0,0.9fr)] gap-4 border-b border-navy/8 bg-surface/40 px-5 py-2.5 text-[10.5px] font-black text-mist lg:grid">
            <span>طرف‌حساب</span><span>دریافتی (مانده از تعهد)</span><span>اعطایی (مانده از تعهد)</span><span>تراز</span><span>آخرین ثبت</span>
          </div>
          <ul className="divide-y divide-navy/6">
            {rows.map((r) => (
              <li key={r.supplier.id}>
                <button onClick={() => navigate(`/accounts/${r.supplier.id}`)} className="grid w-full items-center gap-x-4 gap-y-2 px-4 py-3.5 text-start transition hover:bg-mint/[0.04] sm:px-5 lg:grid-cols-[minmax(0,1.8fr)_minmax(0,1.5fr)_minmax(0,1.5fr)_minmax(0,1.4fr)_minmax(0,0.9fr)]">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl text-[15px] font-black uppercase text-white" style={{ background: colorFor(r.supplier.name) }}>{initialOf(r.supplier.name)}</span>
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-black text-navy-deep" dir="ltr">{r.supplier.name}</div>
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {r.summary.openDisputes > 0 && <Chip tone="rose"><ShieldAlert size={10} /> {faNum(r.summary.openDisputes)} مغایرت</Chip>}
                        {r.summary.expiringSoon > 0 && <Chip tone="gold"><CalendarClock size={10} /> {faNum(r.summary.expiringSoon)} در حال انقضا</Chip>}
                      </div>
                    </div>
                  </div>
                  <Dir t={r.summary.received} />
                  <Dir t={r.summary.given} />
                  <div className={`text-[12.5px] font-black ${r.summary.net === 0 ? "text-mist" : r.summary.net > 0 ? "text-gold-deep" : "text-vio"}`}>{netText(r.summary.net)}</div>
                  <div className="text-[11px] font-bold text-mist">{fmtAgo(r.lastActivity) ?? "—"}</div>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <SupplierPicker open={picking} onClose={() => setPicking(false)} onPick={(id) => { setPicking(false); navigate(`/accounts/${id}?new=1`); }} />
    </div>
  );
}

function Dir({ t }: { t: AccountSummaryDto["received"] }) {
  if (t.committed === 0) return <span className="text-[11px] font-bold text-mist">—</span>;
  return (
    <div>
      <div className="flex justify-between text-[11px] font-extrabold text-navy"><span>{fmtShort(Math.max(0, t.remaining))}</span><span className="text-mist">از {fmtShort(t.committed)}</span></div>
      <div className="mt-1"><UsageBar used={t.used} total={t.committed} height={6} /></div>
    </div>
  );
}

/** جست‌وجو و انتخاب طرف‌حساب (از تأمین‌کننده‌های موجود). */
function SupplierPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [d, setD] = useState("");
  useEffect(() => { const t = setTimeout(() => setD(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const res = useQuery({ queryKey: ["suppliers", "pick", d], queryFn: () => api<SupplierListDto>(`/suppliers?${new URLSearchParams({ ...(d ? { q: d } : {}), sort: "calls" })}`), enabled: open, placeholderData: keepPreviousData });
  return (
    <Modal open={open} onClose={onClose}>
      <div className="space-y-3 pt-2">
        <h3 className="text-[16px] font-black text-navy-deep">کدام طرف‌حساب؟</h3>
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist/60" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="نام یا دامنه (مثلاً مسترکالا)…" className="field pr-10!" autoFocus />
        </div>
        <ul className="scroll-thin max-h-72 space-y-1 overflow-y-auto">
          {res.data?.items.map((s) => (
            <li key={s.id}><button onClick={() => onPick(s.id)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start hover:bg-surface/70">
              <span className="grid size-8 place-items-center rounded-lg text-[13px] font-black uppercase text-white" style={{ background: colorFor(s.name) }}>{initialOf(s.name)}</span>
              <span className="min-w-0"><span className="block truncate text-[12.5px] font-black text-navy-deep" dir="ltr">{s.name}</span><span className="block truncate text-[10.5px] font-bold text-mist" dir="ltr">{s.domain}</span></span>
            </button></li>
          ))}
          {res.data && res.data.items.length === 0 && <li className="py-6 text-center text-[12px] font-bold text-mist">پیدا نشد؛ اول از «تأمین‌کننده‌ها» اضافه‌اش کنید.</li>}
        </ul>
      </div>
    </Modal>
  );
}

/* ---------- جزئیات ---------- */
export function AccountDetailPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useApp();
  const can = useCan();
  const q = useQuery({ queryKey: ["accounts", id], queryFn: () => api<AccountData>(`/accounts/${id}`), retry: false });
  usePageTitle(q.data ? `حساب ${q.data.supplier.name}` : null);
  const [facilityForm, setFacilityForm] = useState<{ edit?: FacilityDto } | null>(null);
  const [entryForm, setEntryForm] = useState<{ facilityId?: string; mode: "usage" | "payment" } | null>(null);
  const [voiding, setVoiding] = useState<EntryDto | null>(null);
  const [adminAct, setAdminAct] = useState<{ f: FacilityDto; act: "amount" | "close" | "cancel" | "reopen" } | null>(null);
  const [tab, setTab] = useState<"facilities" | "entries" | "talk" | "share">("facilities");
  const [typeFilter, setTypeFilter] = useState("");
  const [facFilter, setFacFilter] = useState("");
  const [showVoided, setShowVoided] = useState(false);

  useEffect(() => { if (params.get("new") === "1") { setFacilityForm({}); setParams({}, { replace: true }); } }, [params, setParams]);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["accounts"] }); };

  const entries = useMemo(() => (q.data?.entries ?? []).filter((e) => (showVoided || !e.voided) && (!typeFilter || e.type === typeFilter) && (!facFilter || e.facilityId === facFilter)), [q.data, typeFilter, facFilter, showVoided]);

  if (q.isPending) return <p className="py-10 text-center text-[12px] font-bold text-mist">در حال بارگذاری…</p>;
  if (q.isError || !q.data) return (
    <div className="py-10 text-center"><p className="text-[12px] font-bold text-rose-soft">{(q.error as Error)?.message ?? "پیدا نشد"}</p><button onClick={() => navigate("/accounts")} className="btn-ghost mt-4 px-4 py-2 text-[12px]">بازگشت</button></div>
  );
  const a = q.data;
  const openTalk = a.comments.filter((c) => c.author === "counterparty" && !c.resolved).length;
  const tabs = [["facilities", "تعهدها"], ["entries", "ریز حساب"], ["talk", `گفتگو و مغایرت${openTalk ? ` (${faNum(openTalk)})` : ""}`], ...(can("accounts.admin") ? [["share", "لینک اشتراک"]] : [])] as [typeof tab, string][];

  return (
    <div className="space-y-5">
      <button onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/accounts"))} className="flex items-center gap-1.5 text-[11.5px] font-extrabold text-mist hover:text-navy"><ArrowRight size={14} /> بازگشت</button>

      <section className="glass flex flex-wrap items-center gap-3 rounded-3xl p-4 sm:p-5">
        <span className="grid size-12 place-items-center rounded-2xl text-[19px] font-black uppercase text-white" style={{ background: colorFor(a.supplier.name) }}>{initialOf(a.supplier.name)}</span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-black text-navy-deep" dir="ltr">{a.supplier.name}</h2>
          <Link to={`/suppliers/${a.supplier.id}`} className="flex items-center gap-1 text-[11.5px] font-bold text-vio hover:underline"><ExternalLink size={11} /> صفحهٔ تأمین‌کننده و تاریخچهٔ تماس</Link>
        </div>
        {can("accounts.manage") && <button onClick={() => setFacilityForm({})} className="btn-triboon px-4 py-2.5 text-[12px]"><Plus size={14} /> تعهد تازه</button>}
        {can("accounts.manage") && <button onClick={() => setEntryForm({ mode: "payment" })} className="btn-ghost px-4 py-2.5 text-[12px]"><Banknote size={14} /> پرداخت نقدی</button>}
        <a href={`/api/accounts/${a.supplier.id}/export`} className="btn-ghost px-4 py-2.5 text-[12px]"><Download size={14} /> Excel</a>
      </section>

      <SummaryCards s={a.summary} />

      <nav className="flex gap-1.5 overflow-x-auto">
        {tabs.map(([id2, label]) => <button key={id2} onClick={() => setTab(id2)} aria-pressed={tab === id2} className={`shrink-0 rounded-full px-4 py-2 text-[12px] font-extrabold transition ${tab === id2 ? "bg-mint/10 text-mint-deep" : "text-navy/75 hover:bg-surface/70"}`}>{label}</button>)}
      </nav>

      {tab === "facilities" && (
        a.facilities.length === 0 ? <EmptyHint icon={<Scale size={22} />} text="هنوز تعهدی ثبت نشده؛ مثلاً «۱ میلیارد خرید از مسترکالا» یا «۵۰۰ میلیون اعتبار لفظی»." /> : (
          <div className="grid gap-4 xl:grid-cols-2">
            {a.facilities.map((f) => <FacilityCard key={f.id} f={f} onUse={() => setEntryForm({ facilityId: f.id, mode: "usage" })} onEdit={() => setFacilityForm({ edit: f })} onAdmin={(act) => setAdminAct({ f, act })} />)}
          </div>
        )
      )}

      {tab === "entries" && (
        <section className="glass rounded-3xl p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Select pill value={facFilter} onChange={setFacFilter} ariaLabel="تعهد" options={[{ value: "", label: "همهٔ تعهدها" }, ...a.facilities.map((f) => ({ value: f.id, label: f.title }))]} />
            <Select pill value={typeFilter} onChange={setTypeFilter} ariaLabel="نوع" options={[{ value: "", label: "همهٔ انواع" }, ...ENTRY_TYPES.map((t) => ({ value: t, label: ENTRY_LABELS[t] }))]} />
            <label className="flex items-center gap-1.5 text-[11.5px] font-extrabold text-navy"><input type="checkbox" checked={showVoided} onChange={(e) => setShowVoided(e.target.checked)} className="size-4 accent-[#c8193f]" /> ردیف‌های باطل</label>
            <span className="ms-auto text-[11px] font-bold text-mist">{faNum(entries.length)} ردیف</span>
          </div>
          <EntriesList entries={entries} onVoid={setVoiding} />
        </section>
      )}

      {tab === "talk" && <Talk supplierId={a.supplier.id} comments={a.comments} entries={a.entries} onChange={refresh} />}
      {tab === "share" && can("accounts.admin") && <SharePanel supplierId={a.supplier.id} />}

      <Modal open={!!facilityForm} onClose={() => setFacilityForm(null)} wide>
        {facilityForm && <FacilityForm supplierId={a.supplier.id} facility={facilityForm.edit} onDone={() => { setFacilityForm(null); refresh(); }} />}
      </Modal>
      <Modal open={!!entryForm} onClose={() => setEntryForm(null)}>
        {entryForm && <EntryForm supplierId={a.supplier.id} facilities={a.facilities} facilityId={entryForm.facilityId} mode={entryForm.mode} onDone={() => { setEntryForm(null); refresh(); }} />}
      </Modal>
      <VoidDialog entry={voiding} onClose={() => setVoiding(null)} onDone={() => setVoiding(null)} />
      <AdminAction state={adminAct} onClose={() => setAdminAct(null)} onDone={() => { setAdminAct(null); refresh(); toast("انجام شد", "success"); }} />
    </div>
  );
}

function AdminAction({ state, onClose, onDone }: { state: { f: FacilityDto; act: "amount" | "close" | "cancel" | "reopen" } | null; onClose: () => void; onDone: () => void }) {
  const { toast } = useApp();
  const [reason, setReason] = useState("");
  const [amount, setAmount] = useState("");
  const run = useMutation({
    mutationFn: () => {
      const { f, act } = state!;
      if (act === "reopen") return api(`/accounts/facilities/${f.id}/reopen`, { method: "POST", body: {} });
      if (act === "amount") return api(`/accounts/facilities/${f.id}/amount`, { method: "POST", body: { amount: parseToman(amount), reason: reason.trim() } });
      return api(`/accounts/facilities/${f.id}/${act}`, { method: "POST", body: { reason: reason.trim() } });
    },
    onSuccess: () => { setReason(""); setAmount(""); onDone(); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger"),
  });
  const titles = { amount: "تغییر مبلغ تعهد", close: "بستن تعهد", cancel: "لغو تعهد", reopen: "باز کردن دوبارهٔ تعهد" } as const;
  return (
    <Modal open={!!state} onClose={onClose}>
      {state && (
        <form onSubmit={(e) => { e.preventDefault(); run.mutate(); }} className="space-y-4 pt-2">
          <h3 className="text-[16px] font-black text-navy-deep">{titles[state.act]}</h3>
          <p className="text-[12px] font-bold text-navy/80">{state.f.title} — تعهد فعلی {fmtToman(state.f.amount)}، استفاده‌شده {fmtToman(state.f.used)}</p>
          {state.act === "amount" && <Field label="مبلغ جدید (تومان)"><input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="numeric" dir="ltr" className="field text-left" autoFocus /></Field>}
          {state.act !== "reopen" && <Field label="دلیل"><input value={reason} onChange={(e) => setReason(e.target.value)} className="field" autoFocus={state.act !== "amount"} /></Field>}
          <button disabled={run.isPending || (state.act !== "reopen" && reason.trim().length < 3) || (state.act === "amount" && !amount.trim())} className="btn-triboon w-full justify-center py-3 text-[13px] disabled:opacity-50">تأیید</button>
        </form>
      )}
    </Modal>
  );
}

/* ---------- گفتگو و مغایرت ---------- */
function Talk({ supplierId, comments, entries, onChange }: { supplierId: string; comments: CommentDto[]; entries: EntryDto[]; onChange: () => void }) {
  const { toast } = useApp();
  const can = useCan();
  const [body, setBody] = useState("");
  const [pub, setPub] = useState(false);
  const add = useMutation({
    mutationFn: () => api(`/accounts/${supplierId}/comments`, { method: "POST", body: { body: body.trim(), isPublic: pub } }),
    onSuccess: () => { setBody(""); onChange(); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ثبت نشد", "danger"),
  });
  const resolve = useMutation({ mutationFn: (id: number) => api(`/accounts/comments/${id}/resolve`, { method: "POST", body: {} }), onSuccess: onChange });
  const disputed = entries.filter((e) => e.ack === "disputed" && !e.voided);
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <section className="glass space-y-3 rounded-3xl p-4 sm:p-5">
        <h3 className="flex items-center gap-2 text-[14px] font-black text-navy-deep"><MessageSquare size={15} /> پیام‌ها</h3>
        {can("accounts.manage") && (
          <div className="space-y-2">
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} placeholder="یادداشت یا پاسخ…" className="field resize-y text-[12.5px]" />
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-[11.5px] font-extrabold text-navy"><input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} className="size-4 accent-[#c8193f]" /> طرف‌حساب هم ببیند (پاسخ در پورتال)</label>
              <button onClick={() => add.mutate()} disabled={add.isPending || !body.trim()} className="btn-triboon ms-auto px-4 py-2 text-[12px] disabled:opacity-50">ثبت</button>
            </div>
          </div>
        )}
        {comments.length === 0 && <p className="py-4 text-center text-[12px] font-bold text-mist">پیامی نیست.</p>}
        <ul className="space-y-2">
          {comments.map((c) => (
            <li key={c.id} className={`rounded-2xl p-3 ${c.author === "counterparty" ? "bg-rose-soft/[0.07]" : "bg-surface/60"} ${c.resolved ? "opacity-60" : ""}`}>
              <div className="flex items-center gap-2 text-[11px] font-extrabold text-navy"><span>{c.authorName}</span>
                <Chip tone={c.author === "counterparty" ? "rose" : c.public ? "sky" : "mist"}>{c.author === "counterparty" ? "طرف‌حساب" : c.public ? "پاسخ عمومی" : "داخلی"}</Chip>
                <span className="ms-auto text-[10px] font-bold text-mist">{fmtAgo(c.createdAt)}</span></div>
              <p className="mt-1 whitespace-pre-wrap text-[12.5px] font-bold leading-6 text-navy-deep">{c.body}</p>
              {c.author === "counterparty" && !c.resolved && can("accounts.manage") && <button onClick={() => resolve.mutate(c.id)} className="mt-1 text-[11px] font-extrabold text-mint-deep hover:underline">بررسی شد</button>}
            </li>
          ))}
        </ul>
      </section>
      <aside className="glass h-fit space-y-2 rounded-3xl p-4">
        <h3 className="flex items-center gap-2 text-[13.5px] font-black text-navy-deep"><ShieldAlert size={14} className="text-rose-soft" /> ردیف‌های مورد اعتراض</h3>
        {disputed.length === 0 && <p className="text-[11.5px] font-bold text-mist">مغایرتی اعلام نشده.</p>}
        {disputed.map((e) => <div key={e.id} className="rounded-xl bg-rose-soft/[0.07] p-2.5 text-[11.5px] font-bold text-navy"><b>{fmtToman(e.amount)}</b> · {e.description ?? ENTRY_LABELS[e.type]}<div className="mt-0.5 text-rose-soft">{e.ackNote}</div></div>)}
      </aside>
    </div>
  );
}

/* ---------- لینک اشتراک ---------- */
function SharePanel({ supplierId }: { supplierId: string }) {
  const { toast } = useApp();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const links = useQuery({ queryKey: ["accounts", supplierId, "links"], queryFn: () => api<LinkRow[]>(`/accounts/${supplierId}/links`) });
  const [label, setLabel] = useState("");
  const [days, setDays] = useState("30");
  const [fresh, setFresh] = useState<{ url: string } | null>(null);
  const make = useMutation({
    mutationFn: () => api<{ token: string; path: string; url: string | null }>(`/accounts/${supplierId}/links`, { method: "POST", body: { label: label.trim() || undefined, expiresInDays: days === "never" ? null : Number(days) } }),
    onSuccess: (r) => { setFresh({ url: r.url ?? `${window.location.origin}${r.path}` }); setLabel(""); qc.invalidateQueries({ queryKey: ["accounts", supplierId, "links"] }); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ساخته نشد", "danger"),
  });
  const revoke = useMutation({ mutationFn: (id: number) => api(`/accounts/links/${id}`, { method: "DELETE", body: {} }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["accounts", supplierId, "links"] }); toast("لینک باطل شد", "success"); } });
  return (
    <section className="glass space-y-4 rounded-3xl p-4 sm:p-5">
      <div>
        <h3 className="flex items-center gap-2 text-[14px] font-black text-navy-deep"><Link2 size={15} /> لینک اشتراک برای طرف‌حساب</h3>
        <p className="mt-1 text-[11.5px] font-bold leading-6 text-mist">با این لینک، طرف‌حساب بدون ورود، فقط حساب خودش را می‌بیند (تعهدها، مصرف، مانده و ریز حساب‌های قابل‌نمایش) و می‌تواند ردیف‌ها را تأیید یا به آن‌ها اعتراض کند. یادداشت‌های داخلی، پیوست‌ها و حساب دیگران هرگز نمایش داده نمی‌شود. لینک فقط یک‌بار نشان داده می‌شود.</p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[200px] flex-1"><Field label="برچسب (برای خودتان)"><input value={label} onChange={(e) => setLabel(e.target.value)} className="field" placeholder="مثلاً: برای آقای احمدی" /></Field></div>
        <div className="w-40"><Field label="اعتبار لینک"><Select value={days} onChange={setDays} options={[{ value: "7", label: "۷ روز" }, { value: "30", label: "۳۰ روز" }, { value: "90", label: "۹۰ روز" }, { value: "never", label: "بدون انقضا" }]} /></Field></div>
        <button onClick={() => make.mutate()} disabled={make.isPending} className="btn-triboon px-5 py-3 text-[12px]"><Plus size={14} /> ساخت لینک</button>
      </div>
      {fresh && (
        <div className="rounded-2xl border border-mint/40 bg-mint/[0.06] p-3">
          <p className="text-[11px] font-extrabold text-mint-deep">لینک ساخته شد؛ همین حالا کپی کنید (دوباره نشان داده نمی‌شود):</p>
          <div className="mt-2 flex gap-2"><input readOnly value={fresh.url} dir="ltr" className="field flex-1 text-left text-[12px]" onFocus={(e) => e.currentTarget.select()} />
            <button onClick={() => { void navigator.clipboard?.writeText(fresh.url); toast("کپی شد", "success"); }} className="btn-ghost shrink-0 px-4 text-[12px]">کپی</button></div>
        </div>
      )}
      <ul className="divide-y divide-navy/6">
        {links.data?.map((l) => (
          <li key={l.id} className={`flex flex-wrap items-center gap-3 py-3 ${l.revoked ? "opacity-50" : ""}`}>
            <div className="min-w-0 flex-1"><div className="text-[12.5px] font-black text-navy-deep">{l.label || "بدون برچسب"}</div>
              <div className="text-[10.5px] font-bold text-mist">{l.revoked ? "باطل‌شده" : l.expiresAt ? `تا ${jd(l.expiresAt)}` : "بدون انقضا"} · {faNum(l.views)} بازدید{l.lastViewedAt ? ` · آخرین: ${fmtAgo(l.lastViewedAt)}` : ""}</div></div>
            {!l.revoked && <button onClick={async () => { if (await confirm.yes({ title: "لینک اشتراک باطل شود؟", message: "کسی که این لینک را دارد دیگر نمی‌تواند حساب را ببیند. این کار برگشت ندارد؛ در صورت نیاز لینک تازه بسازید.", confirmLabel: "ابطال لینک", danger: true })) revoke.mutate(l.id); }} className="btn-ghost px-3 py-1.5 text-[11px] text-rose-soft"><Trash2 size={12} /> ابطال</button>}
          </li>
        ))}
        {links.data?.length === 0 && <li className="py-3 text-[12px] font-bold text-mist">هنوز لینکی ساخته نشده.</li>}
      </ul>
    </section>
  );
}

/** کارت کوچک برای صفحهٔ تأمین‌کننده. */
export function AccountMiniCard({ supplierId }: { supplierId: string }) {
  const can = useCan();
  const q = useQuery({ queryKey: ["accounts", supplierId], queryFn: () => api<AccountData>(`/accounts/${supplierId}`), enabled: can("accounts.view"), retry: false });
  if (!can("accounts.view") || !q.data) return null;
  const s = q.data.summary;
  const empty = q.data.facilities.length === 0 && q.data.entries.length === 0;
  return (
    <section className="glass rounded-3xl p-5">
      <header className="flex items-center gap-2">
        <Scale size={16} className="text-vio" />
        <h3 className="text-[14px] font-black text-navy-deep">حساب فی‌مابین</h3>
        <Link to={`/accounts/${supplierId}`} className="ms-auto text-[11.5px] font-extrabold text-vio hover:underline">باز کردن حساب</Link>
      </header>
      {empty ? <p className="mt-3 text-[12px] font-bold text-mist">هنوز تعهد یا اعتباری با این طرف‌حساب ثبت نشده. <Link to={`/accounts/${supplierId}?new=1`} className="font-extrabold text-vio underline underline-offset-2">ثبت تعهد</Link></p> : (
        <div className="mt-3 grid gap-3 sm:grid-cols-3 text-[11.5px] font-bold text-mist">
          <div>دریافتی<div className="text-[15px] font-black text-navy-deep">{fmtShort(Math.max(0, s.received.remaining))}</div><UsageBar used={s.received.used} total={s.received.committed} height={5} /></div>
          <div>اعطایی<div className="text-[15px] font-black text-navy-deep">{fmtShort(Math.max(0, s.given.remaining))}</div><UsageBar used={s.given.used} total={s.given.committed} height={5} /></div>
          <div>تراز<div className={`text-[13px] font-black ${s.net > 0 ? "text-gold-deep" : s.net < 0 ? "text-vio" : "text-navy-deep"}`}>{netText(s.net)}</div></div>
        </div>
      )}
    </section>
  );
}
