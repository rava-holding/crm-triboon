import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Download, FileSpreadsheet, Pencil, Plus, RefreshCw, Trash2, Undo2 } from "lucide-react";
import {
  LINE_TYPES, LINE_TYPE_LABELS, faNum, fmtInput, fmtToman, formatJalali, isoToJalali, periodLabel, periodOfInstant,
  type LineType, type Period,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useCan } from "../lib/auth";
import { useApp } from "../lib/store";
import { Chip, EmptyHint, Field, Modal, Select } from "../components/ui";
import PerformanceTab from "./Performance";

interface Line { id: number; type: LineType; payer: "triboon" | "kousha" | null; amount: string; label: string; manual: boolean; informational: boolean; sourceSettlementId: number | null }
interface SettlementDto {
  id: number; period: string; payeeId: string; payee: string; status: "draft" | "manager_approved" | "finance_approved" | "paid";
  warnings: string[]; total: string; roundedTotal: number; lines: Line[];
}
interface EntryDto {
  id: number; supplier: string; payee: string; payer: "triboon" | "kousha"; dealDate: string; base: number;
  suggested: string; override: string | null; overrideReason: string | null; final: string;
  breakdown: { kind: string; amount: number; ruleLabel: string | null; ratePct: string | null; milli: string }[];
}

const STATUS: Record<SettlementDto["status"], { label: string; tone: string }> = {
  draft: { label: "پیش‌نویس", tone: "mist" }, manager_approved: { label: "تأیید مدیر", tone: "gold" },
  finance_approved: { label: "تأیید مالی", tone: "sky" }, paid: { label: "پرداخت‌شده", tone: "growth" },
};
const PAYER_LABEL = { triboon: "تریبون", kousha: "کوشا" } as const;
/** مبلغ دقیق تا سه رقم اعشار؛ بخش اعشار فقط وقتی هست که صفر نباشد. */
const exact = (s: string) => {
  const n = Number(s);
  return `${faNum(n.toLocaleString("en-US", { maximumFractionDigits: 3 }))}`;
};

export function recentPeriods(n = 18): Period[] {
  const out: Period[] = [];
  let [y, m] = periodOfInstant(new Date()).split("-").map(Number);
  for (let i = 0; i < n; i++) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    if (--m === 0) { m = 12; y--; }
  }
  return out;
}

export default function ReportsPage() {
  const can = useCan();
  const [tab, setTab] = useState<"performance" | "settlements" | "entries">(can("reports.view") ? "performance" : "settlements");
  const [picked, setPicked] = useState<string | null>(null);
  const known = useQuery({ queryKey: ["commission-periods"], queryFn: () => api<string[]>("/commissions/periods") });
  // پیش‌فرض: تازه‌ترین دوره‌ای که داده دارد، وگرنه ماه جاری
  const period = picked ?? known.data?.[0] ?? periodOfInstant(new Date());
  const setPeriod = setPicked;
  const periods = useMemo(() => [...new Set([...recentPeriods(), ...(known.data ?? [])])].sort().reverse(), [known.data]);
  if (tab === "performance") {
    return (
      <div className="space-y-5">
        <TabBar tab={tab} setTab={setTab} />
        <PerformanceTab />
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <section className="glass flex flex-wrap items-center gap-3 rounded-3xl p-4">
        <TabBar tab={tab} setTab={setTab} inline />
        <div className="ms-auto flex shrink-0 items-center gap-2 whitespace-nowrap">
          <Select pill value={period} onChange={setPeriod} ariaLabel="دورهٔ تسویه" options={periods.map((p) => ({ value: p, label: periodLabel(p) }))} />
          {can("commissions.manage") && tab === "settlements" && (
            <a href={`/api/settlements/export?period=${period}`} className="btn-ghost px-4 py-2 text-[12px]"><Download size={14} /> خروجی Excel</a>
          )}
        </div>
      </section>
      {tab === "settlements" ? <Settlements period={period} /> : <Entries period={period} />}
    </div>
  );
}

function TabBar({ tab, setTab, inline }: { tab: string; setTab: (t: "performance" | "settlements" | "entries") => void; inline?: boolean }) {
  const can = useCan();
  const tabs = [["performance", can("reports.view") && !can("settings.view") && !can("commissions.manage") ? "عملکرد من" : "عملکرد تیم"], ["settlements", "تسویهٔ ماهانه"], ["entries", "کمیسیون توافق‌ها"]] as const;
  const bar = (
    <div className="flex flex-wrap gap-1.5">
      {tabs.filter(([id]) => (id === "performance" ? can("reports.view") : can("commissions.view"))).map(([id, label]) => (
        <button key={id} onClick={() => setTab(id)} className={`rounded-full px-4 py-2 text-[12px] font-extrabold transition ${tab === id ? "bg-mint/10 text-mint-deep" : "text-navy/75 hover:bg-surface/70"}`}>{label}</button>
      ))}
    </div>
  );
  return inline ? bar : <section className="glass rounded-3xl p-3">{bar}</section>;
}

/* ---------- تسویه‌ها ---------- */
function Settlements({ period }: { period: string }) {
  const can = useCan();
  const qc = useQueryClient();
  const { toast } = useApp();
  const q = useQuery({ queryKey: ["settlements", period], queryFn: () => api<SettlementDto[]>(`/settlements?period=${period}`) });
  const refresh = () => qc.invalidateQueries({ queryKey: ["settlements"] });
  const fail = (e: unknown) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger");
  const generate = useMutation({
    mutationFn: () => api<{ generated: number; skipped: number }>("/settlements/generate", { method: "POST", body: { period } }),
    onSuccess: (r) => { refresh(); toast(`${faNum(r.generated)} تسویه ساخته/به‌روز شد${r.skipped ? ` (${faNum(r.skipped)} تأییدشده دست نخورد)` : ""}`, "success"); },
    onError: fail,
  });

  return (
    <div className="space-y-4">
      {can("commissions.manage") && (
        <button onClick={() => generate.mutate()} disabled={generate.isPending} className="btn-triboon px-4 py-2.5 text-[12px]">
          <RefreshCw size={14} className={generate.isPending ? "animate-spin" : ""} /> ساخت یا به‌روزرسانی پیش‌نویس‌های {periodLabel(period)}
        </button>
      )}
      {q.data?.length === 0 && <EmptyHint icon={<FileSpreadsheet size={22} />} text={can("commissions.manage") ? "تسویه‌ای برای این ماه نیست؛ پیش‌نویس را بسازید." : "تسویه‌ای برای شما در این ماه ثبت نشده."} />}
      {q.data?.map((s) => <SettlementCard key={s.id} s={s} onChange={refresh} onError={fail} />)}
    </div>
  );
}

function SettlementCard({ s, onChange, onError }: { s: SettlementDto; onChange: () => void; onError: (e: unknown) => void }) {
  const can = useCan();
  const { toast } = useApp();
  const [adding, setAdding] = useState(false);
  const act = useMutation({
    mutationFn: (action: string) => api(`/settlements/${s.id}/${action}`, { method: "POST" }),
    onSuccess: () => { onChange(); toast("وضعیت تسویه تغییر کرد", "success"); },
    onError,
  });
  const del = useMutation({ mutationFn: (lineId: number) => api(`/settlements/${s.id}/lines/${lineId}`, { method: "DELETE" }), onSuccess: onChange, onError });
  const st = STATUS[s.status];
  const draft = s.status === "draft";
  return (
    <article className="glass rounded-3xl p-5">
      <header className="flex flex-wrap items-center gap-3">
        <h3 className="text-[15px] font-black text-navy-deep">{s.payee}</h3>
        <Chip tone={st.tone}>{st.label}</Chip>
        <div className="ms-auto text-end">
          <div className="text-[10px] font-bold text-mist">مبلغ نهایی (گرد شده)</div>
          <div className={`text-[17px] font-black tabular-nums ${s.roundedTotal < 0 ? "text-rose-soft" : "text-growth-deep"}`}>{fmtToman(s.roundedTotal)}</div>
          {Number(s.total) !== s.roundedTotal && <div className="text-[10px] font-bold text-mist">دقیق: {exact(s.total)}</div>}
        </div>
      </header>
      {s.warnings.map((w) => <p key={w} className="mt-2 rounded-xl bg-gold/12 px-3 py-1.5 text-[11px] font-bold text-gold-deep">{w}</p>)}

      <div className="mt-3 divide-y divide-navy/8">
        {s.lines.map((l) => (
          <div key={l.id} className={`flex items-center gap-3 py-2 ${l.informational ? "opacity-60" : ""}`}>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[12px] font-extrabold text-navy-deep">{l.label}</div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] font-bold text-mist">
                <span>{LINE_TYPE_LABELS[l.type]}</span>
                {l.payer && <Chip tone="mist">{PAYER_LABEL[l.payer]}</Chip>}
                {l.manual && <Chip tone="vio">دستی</Chip>}
                {l.informational && <span>(در جمع نیست)</span>}
              </div>
            </div>
            <span className={`text-[12.5px] font-black tabular-nums ${Number(l.amount) < 0 ? "text-rose-soft" : "text-navy-deep"}`} dir="ltr">{exact(l.amount)}</span>
            {draft && l.manual && can("commissions.manage") && (
              <button onClick={() => del.mutate(l.id)} aria-label="حذف" className="text-mist hover:text-rose-soft"><Trash2 size={14} /></button>
            )}
          </div>
        ))}
        {s.lines.length === 0 && <p className="py-3 text-[11.5px] font-bold text-mist">خطی ندارد</p>}
      </div>

      <footer className="mt-4 flex flex-wrap gap-2">
        {draft && can("commissions.manage") && <button onClick={() => setAdding(true)} className="btn-ghost px-3.5 py-2 text-[11.5px]"><Plus size={13} /> خط دستی</button>}
        {draft && can("commissions.approve.manager") && <button onClick={() => act.mutate("manager-approve")} disabled={act.isPending} className="btn-triboon px-4 py-2 text-[11.5px]"><Check size={13} /> تأیید مدیر</button>}
        {s.status === "manager_approved" && can("commissions.approve.finance") && <button onClick={() => act.mutate("finance-approve")} disabled={act.isPending} className="btn-triboon px-4 py-2 text-[11.5px]"><Check size={13} /> تأیید مالی</button>}
        {s.status === "finance_approved" && can("commissions.approve.finance") && <button onClick={() => act.mutate("pay")} disabled={act.isPending} className="rounded-full bg-growth px-4 py-2 text-[11.5px] font-extrabold text-white"><Check size={13} className="ml-1 inline" /> ثبت پرداخت</button>}
        {(s.status === "manager_approved" || s.status === "finance_approved") && can("commissions.approve.manager") && (
          <button onClick={() => act.mutate("reopen")} disabled={act.isPending} className="btn-ghost px-3.5 py-2 text-[11.5px]"><Undo2 size={13} /> بازگشت به پیش‌نویس</button>
        )}
      </footer>
      <Modal open={adding} onClose={() => setAdding(false)}>{adding && <ManualLine settlementId={s.id} onDone={() => { setAdding(false); onChange(); }} />}</Modal>
    </article>
  );
}

function ManualLine({ settlementId, onDone }: { settlementId: number; onDone: () => void }) {
  const [type, setType] = useState<LineType>("adjustment");
  const [payer, setPayer] = useState("");
  const [amount, setAmount] = useState("");
  const [label, setLabel] = useState("");
  const [err, setErr] = useState<ApiError | null>(null);
  const parsed = () => {
    const neg = amount.trim().startsWith("-");
    const n = Number((amount.replace(/[^\d۰-۹]/g, "")).replace(/[۰-۹]/g, (c) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(c))));
    return neg ? -n : n;
  };
  const save = useMutation({
    mutationFn: () => api(`/settlements/${settlementId}/lines`, { method: "POST", body: { type, payer: payer || null, amount: parsed(), label } }),
    onSuccess: onDone, onError: (e) => setErr(e instanceof ApiError ? e : new ApiError(0, "ثبت نشد")),
  });
  return (
    <form className="space-y-3.5" onSubmit={(e) => { e.preventDefault(); setErr(null); save.mutate(); }}>
      <h3 className="text-[15px] font-black text-navy-deep">خط دستی تسویه</h3>
      <Field label="نوع"><Select value={type} onChange={(v) => setType(v as LineType)} options={LINE_TYPES.filter((t) => t !== "commission" && t !== "tier_commission").map((t) => ({ value: t, label: LINE_TYPE_LABELS[t] }))} /></Field>
      <Field label="پرداخت‌کننده" hint="اختیاری"><Select value={payer} onChange={setPayer} placeholder="—" options={[{ value: "", label: "—" }, { value: "triboon", label: "تریبون" }, { value: "kousha", label: "کوشا" }]} /></Field>
      <Field label="مبلغ (تومان)" hint="مثبت = پرداخت به کارشناس، منفی = کسر" error={err?.fields?.amount}>
        <input value={amount} onChange={(e) => setAmount(e.target.value.startsWith("-") ? `-${fmtInput(e.target.value)}` : fmtInput(e.target.value))} dir="ltr" inputMode="numeric" className="field text-left" placeholder="-۲۵٬۰۰۰٬۰۰۰" />
      </Field>
      <Field label="شرح" error={err?.fields?.label}><input value={label} onChange={(e) => setLabel(e.target.value)} className="field" placeholder="مثلاً: کسر حقوق" /></Field>
      {err && !err.fields && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-soft">{err.message}</p>}
      <button disabled={save.isPending || !parsed() || label.trim().length < 2} className="btn-triboon w-full justify-center py-2.5 text-[12.5px] disabled:opacity-50">ثبت خط</button>
    </form>
  );
}

/* ---------- کمیسیون توافق‌ها ---------- */
function Entries({ period }: { period: string }) {
  const can = useCan();
  const q = useQuery({ queryKey: ["commission-entries", period], queryFn: () => api<EntryDto[]>(`/commissions/entries?period=${period}`) });
  const [editing, setEditing] = useState<EntryDto | null>(null);
  return (
    <div className="space-y-2.5">
      {q.data?.length === 0 && <EmptyHint icon={<FileSpreadsheet size={22} />} text="کمیسیونی برای این ماه ثبت نشده" />}
      {q.data?.map((e) => (
        <article key={e.id} className="glass rounded-2xl p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-black text-navy-deep" dir="ltr">{e.supplier}</div>
              <p className="mt-0.5 text-[10.5px] font-bold text-mist">
                {faNum(formatJalali(isoToJalali(e.dealDate)))} · {e.payee} · پایه {fmtToman(e.base)} · پرداخت‌کننده: {PAYER_LABEL[e.payer]}
              </p>
              <p className="mt-1 text-[10.5px] font-bold text-navy/70">{e.breakdown.map((b) => `${b.ruleLabel ?? "بدون قاعده"}${b.ratePct ? ` (${faNum(b.ratePct)}٪)` : ""}`).join(" · ")}</p>
            </div>
            <div className="text-end">
              <div className="text-[14px] font-black tabular-nums text-growth-deep" dir="ltr">{exact(e.final)}</div>
              {e.override !== null && <div className="text-[10px] font-bold text-gold-deep">دستی — پیشنهاد قواعد: {exact(e.suggested)}</div>}
            </div>
            {can("commissions.manage") && <button onClick={() => setEditing(e)} aria-label="ویرایش دستی" className="grid size-8 place-items-center rounded-full bg-surface text-mist hover:text-navy"><Pencil size={14} /></button>}
          </div>
          {e.overrideReason && <p className="mt-2 text-[11px] font-bold text-gold-deep">دلیل: {e.overrideReason}</p>}
        </article>
      ))}
      <Modal open={!!editing} onClose={() => setEditing(null)}>{editing && <OverrideForm entry={editing} onDone={() => setEditing(null)} />}</Modal>
    </div>
  );
}

function OverrideForm({ entry, onDone }: { entry: EntryDto; onDone: () => void }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [amount, setAmount] = useState(entry.override !== null ? String(Number(entry.override)) : String(Number(entry.suggested)));
  const [reason, setReason] = useState(entry.overrideReason ?? "");
  const [err, setErr] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (body: { amount: number | null; reason?: string }) => api(`/commissions/entries/${entry.id}`, { method: "PATCH", body }),
    onSuccess: () => { for (const k of ["commission-entries", "settlements"]) qc.invalidateQueries({ queryKey: [k] }); toast("کمیسیون ذخیره شد", "success"); onDone(); },
    onError: (e) => setErr(e instanceof ApiError ? e.message : "ذخیره نشد"),
  });
  return (
    <form className="space-y-3.5" onSubmit={(e) => { e.preventDefault(); setErr(null); save.mutate({ amount: Number(amount), reason }); }}>
      <h3 className="text-[15px] font-black text-navy-deep">تغییر دستی کمیسیون</h3>
      <p className="text-[11.5px] font-bold leading-6 text-mist" dir="ltr">{entry.supplier}</p>
      <p className="text-[11.5px] font-bold text-mist">پیشنهاد قواعد: {exact(entry.suggested)} تومان</p>
      <Field label="مبلغ کمیسیون (تومان، می‌تواند اعشار داشته باشد)"><input value={amount} onChange={(e) => setAmount(e.target.value)} dir="ltr" inputMode="decimal" className="field text-left" /></Field>
      <Field label="دلیل"><input value={reason} onChange={(e) => setReason(e.target.value)} className="field" placeholder="مثلاً: توافق ویژه با مدیریت" /></Field>
      {err && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-soft">{err}</p>}
      <div className="flex gap-2.5">
        <button disabled={save.isPending || !reason.trim() || amount === "" || Number.isNaN(Number(amount))} className="btn-triboon flex-1 justify-center py-2.5 text-[12.5px] disabled:opacity-50">ذخیره</button>
        {entry.override !== null && <button type="button" onClick={() => save.mutate({ amount: null })} className="btn-ghost px-4 py-2.5 text-[12px]">برگشت به قواعد</button>}
      </div>
    </form>
  );
}
