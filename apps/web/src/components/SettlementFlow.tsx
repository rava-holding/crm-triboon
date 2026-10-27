import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Banknote, Check, ChevronDown, History, MessageSquarePlus, Undo2 } from "lucide-react";
import { fmtDate, fmtTime, fmtToman, periodLabel, tehranIsoDate } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useCan, useMe } from "../lib/auth";
import { useApp } from "../lib/store";
import { Field, Modal, Select } from "./ui";
import { JalaliDateInput } from "./JalaliDateInput";
import { jd } from "./AccountParts";

export interface FlowSettlement {
  id: number; period: string; payeeId: string; payee: string; status: "draft" | "manager_approved" | "finance_approved" | "paid";
  warnings: string[]; roundedTotal: number;
  managerApprovedBy: string | null; financeApprovedBy: string | null; paidBy: string | null;
  managerApprovedAt: string | null; financeApprovedAt: string | null; paidAt: string | null;
  payment: { paidOn: string | null; method: string | null; reference: string | null } | null;
  events: { id: number; type: string; from: string | null; to: string | null; by: string | null; note: string | null; extra: Record<string, unknown> | null; at: string }[];
}

type Act = "manager-approve" | "finance-approve" | "pay" | "reopen" | "reverse-payment";

const EVENT_LABEL: Record<string, string> = {
  manager_approve: "تأیید مدیر", finance_approve: "تأیید مالی", pay: "ثبت پرداخت", reopen: "بازگشت به پیش‌نویس",
  reverse_payment: "برگشت پرداخت", line_added: "افزودن خط دستی", line_removed: "حذف خط دستی", note: "یادداشت",
};
const EVENT_TONE: Record<string, string> = { pay: "bg-growth", manager_approve: "bg-gold", finance_approve: "bg-sky", reopen: "bg-rose-soft", reverse_payment: "bg-rose-soft", note: "bg-mist", line_added: "bg-vio", line_removed: "bg-vio" };

const when = (iso: string | null) => (iso ? `${fmtDate(new Date(iso))} ${fmtTime(new Date(iso))}` : "");

/** گردش تأیید تسویه: نوار مرحله‌ها با نام و زمان، اقدام بعدی با تأیید صریح، برگشت با دلیل، یادداشت و تاریخچهٔ کامل. */
export function SettlementFlow({ s, onChange, onError }: { s: FlowSettlement; onChange: () => void; onError: (e: unknown) => void }) {
  const can = useCan();
  const me = useMe();
  const [dialog, setDialog] = useState<Act | null>(null);
  const [showLog, setShowLog] = useState(false);
  const own = s.payeeId === me.id;
  const steps = [
    { id: "draft", label: "پیش‌نویس", by: null as string | null, at: null as string | null },
    { id: "manager_approved", label: "تأیید مدیر", by: s.managerApprovedBy, at: s.managerApprovedAt },
    { id: "finance_approved", label: "تأیید مالی", by: s.financeApprovedBy, at: s.financeApprovedAt },
    { id: "paid", label: "پرداخت", by: s.paidBy, at: s.paidAt },
  ];
  const cur = steps.findIndex((x) => x.id === s.status);

  const next: { act: Act; label: string; show: boolean; tone?: "pay" }[] = [
    { act: "manager-approve", label: "تأیید مدیر", show: s.status === "draft" && can("commissions.approve.manager") },
    { act: "finance-approve", label: "تأیید مالی", show: s.status === "manager_approved" && can("commissions.approve.finance") },
    { act: "pay", label: "ثبت پرداخت", show: s.status === "finance_approved" && can("commissions.approve.finance"), tone: "pay" },
  ];
  const primary = next.find((n) => n.show);

  return (
    <div className="mt-5 space-y-3 border-t border-navy/8 pt-4">
      <ol className="grid grid-cols-4 gap-1.5" aria-label="مراحل تسویه">
        {steps.map((x, i) => {
          const done = i < cur || (i === cur && s.status === "paid"), on = i === cur && s.status !== "paid";
          return (
            <li key={x.id} className="min-w-0">
              <div className={`h-1.5 rounded-full ${done ? "bg-growth" : on ? "bg-mint" : "bg-navy/10"}`} />
              <div className={`mt-1.5 text-[11px] font-extrabold ${done || on ? "text-navy-deep" : "text-mist"}`}>{x.label}</div>
              {x.by && x.at && <div className="truncate text-[10px] font-bold text-mist">{x.by} · {fmtDate(new Date(x.at))}</div>}
            </li>
          );
        })}
      </ol>

      {s.status === "paid" && s.payment && (
        <div className="rounded-2xl border border-growth/30 bg-growth/[0.06] p-3 text-[11.5px] font-bold leading-6 text-growth-deep">
          پرداخت‌شده{s.payment.paidOn ? ` در ${jd(s.payment.paidOn)}` : ""}{s.payment.method ? ` · ${s.payment.method}` : ""}{s.payment.reference ? ` · شمارهٔ پیگیری ${s.payment.reference}` : ""}{s.paidBy ? ` · ثبت: ${s.paidBy}` : ""}
        </div>
      )}
      {own && s.status !== "paid" && <p className="rounded-xl bg-gold/12 px-3 py-2 text-[11px] font-bold text-gold-deep">این تسویهٔ خودتان است؛ تأیید و پرداخت آن را باید شخص دیگری انجام دهد.</p>}

      <div className="flex flex-wrap items-center gap-2">
        {primary && !own && (
          <button onClick={() => setDialog(primary.act)} className={primary.tone === "pay" ? "rounded-full bg-growth px-5 py-2.5 text-[12px] font-extrabold text-white shadow-md" : "btn-triboon px-5 py-2.5 text-[12px]"}>
            {primary.tone === "pay" ? <Banknote size={14} className="ml-1 inline" /> : <Check size={14} />} {primary.label}…
          </button>
        )}
        {(s.status === "manager_approved" || s.status === "finance_approved") && can("commissions.approve.manager") && (
          <button onClick={() => setDialog("reopen")} className="btn-ghost px-3.5 py-2.5 text-[11.5px]"><Undo2 size={13} /> برگرداندن به پیش‌نویس</button>
        )}
        {s.status === "paid" && can("commissions.approve.finance") && (
          <button onClick={() => setDialog("reverse-payment")} className="btn-ghost px-3.5 py-2.5 text-[11.5px] text-rose-soft"><Undo2 size={13} /> برگشت پرداخت</button>
        )}
        <span className="ms-auto flex gap-1.5">
          {can("commissions.manage") && <NoteButton id={s.id} onDone={onChange} />}
          <button onClick={() => setShowLog((v) => !v)} aria-expanded={showLog} className="btn-ghost px-3.5 py-2.5 text-[11.5px]"><History size={13} /> تاریخچه ({s.events.length}) <ChevronDown size={12} className={`transition-transform ${showLog ? "rotate-180" : ""}`} /></button>
        </span>
      </div>

      {showLog && (
        <ol className="space-y-2.5 rounded-2xl bg-surface/50 p-3.5">
          {s.events.length === 0 && <li className="text-[11.5px] font-bold text-mist">هنوز رویدادی ثبت نشده.</li>}
          {[...s.events].reverse().map((e) => (
            <li key={e.id} className="flex gap-2.5">
              <span className={`mt-1.5 size-2 shrink-0 rounded-full ${EVENT_TONE[e.type] ?? "bg-mist"}`} />
              <div className="min-w-0 text-[11.5px] font-bold leading-6 text-navy">
                <b className="text-navy-deep">{EVENT_LABEL[e.type] ?? e.type}</b>{e.by ? ` · ${e.by}` : ""} <span className="text-[10px] text-mist">{when(e.at)}</span>
                {e.type === "pay" && e.extra?.reference ? <span className="text-mist"> · پیگیری {String(e.extra.reference)}</span> : null}
                {e.note && <p className="text-navy/80">«{e.note}»</p>}
              </div>
            </li>
          ))}
        </ol>
      )}

      <FlowDialog act={dialog} s={s} onClose={() => setDialog(null)} onDone={() => { setDialog(null); onChange(); }} onError={onError} />
    </div>
  );
}

function NoteButton({ id, onDone }: { id: number; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const { toast } = useApp();
  const save = useMutation({
    mutationFn: () => api(`/settlements/${id}/notes`, { method: "POST", body: { body: text.trim() } }),
    onSuccess: () => { setOpen(false); setText(""); toast("یادداشت ثبت شد", "success"); onDone(); },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ثبت نشد", "danger"),
  });
  return (
    <>
      <button onClick={() => setOpen(true)} className="btn-ghost px-3.5 py-2.5 text-[11.5px]"><MessageSquarePlus size={13} /> یادداشت</button>
      <Modal open={open} onClose={() => setOpen(false)}>
        {open && (
          <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-4 pt-2">
            <h3 className="text-[16px] font-black text-navy-deep">یادداشت روی تسویه</h3>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={1000} autoFocus className="field resize-none text-[12.5px]" placeholder="مثلاً: مبلغ با گزارش بانک تطبیق داده شد" />
            <button disabled={save.isPending || text.trim().length < 2} className="btn-triboon w-full justify-center py-3 text-[13px] disabled:opacity-50">ثبت یادداشت</button>
          </form>
        )}
      </Modal>
    </>
  );
}

const TITLE: Record<Act, string> = { "manager-approve": "تأیید مدیر", "finance-approve": "تأیید مالی", pay: "ثبت پرداخت", reopen: "برگرداندن به پیش‌نویس", "reverse-payment": "برگشت پرداخت" };
const HELP: Record<Act, string> = {
  "manager-approve": "با تأیید، خطوط و مبلغ قفل می‌شود و به مالی می‌رود. هر تغییری بعداً فقط با «برگرداندن به پیش‌نویس» (و ثبت دلیل) ممکن است.",
  "finance-approve": "با تأیید مالی، تسویه آمادهٔ پرداخت می‌شود.",
  pay: "پرداخت قطعی ثبت می‌شود و تسویهٔ این ماه بسته می‌شود؛ تغییرهای بعدی توافق‌ها به‌صورت اصلاحیه در ماه بعد می‌آید.",
  reopen: "تأییدها برداشته می‌شود و تسویه دوباره قابل ویرایش می‌شود. دلیل برای سابقه ثبت می‌شود.",
  "reverse-payment": "ثبت پرداخت برداشته می‌شود و تسویه به «تأیید مالی» برمی‌گردد (مثلاً وقتی فیش برگشت خورده یا اشتباه ثبت شده). دلیل الزامی است.",
};

function FlowDialog({ act, s, onClose, onDone, onError }: { act: Act | null; s: FlowSettlement; onClose: () => void; onDone: () => void; onError: (e: unknown) => void }) {
  const { toast } = useApp();
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const [paidOn, setPaidOn] = useState(tehranIsoDate(new Date()));
  const [method, setMethod] = useState("bank");
  const [ref, setRef] = useState("");
  const [sure, setSure] = useState(false);
  const needReason = act === "reopen" || act === "reverse-payment";
  const run = useMutation({
    mutationFn: () => api(`/settlements/${s.id}/${act}`, { method: "POST", body: needReason ? { reason: note.trim() } : {
      expectedTotal: s.roundedTotal, ...(note.trim() ? { note: note.trim() } : {}),
      ...(act === "pay" ? { paidOn, method, reference: ref.trim() || undefined } : {}),
    } }),
    onSuccess: () => { for (const k of ["settlements", "dashboard"]) qc.invalidateQueries({ queryKey: [k] }); toast(`${TITLE[act!]} انجام شد`, "success"); setNote(""); setRef(""); setSure(false); onDone(); },
    onError: (e) => { onError(e); if (e instanceof ApiError && e.status === 409) qc.invalidateQueries({ queryKey: ["settlements"] }); },
  });
  const warn = s.warnings.length > 0 || s.roundedTotal <= 0;
  const can = !run.isPending && (!needReason || note.trim().length >= 3) && (act !== "pay" || (paidOn && sure)) && (act === "pay" || act === "manager-approve" || act === "finance-approve" ? sure : true);
  return (
    <Modal open={!!act} onClose={onClose}>
      {act && (
        <form onSubmit={(e) => { e.preventDefault(); run.mutate(); }} className="space-y-4 pt-2">
          <h3 className="text-[17px] font-black text-navy-deep">{TITLE[act]}</h3>
          <div className="rounded-2xl border border-navy/10 bg-surface/50 p-4">
            <div className="text-[11px] font-black text-mist">{s.payee} · {periodLabel(s.period)}</div>
            <div className={`mt-1 text-[22px] font-black tabular-nums ${s.roundedTotal < 0 ? "text-rose-soft" : "text-growth-deep"}`}>{fmtToman(s.roundedTotal)}</div>
          </div>
          {warn && <p className="flex items-start gap-1.5 rounded-xl bg-gold/12 px-3 py-2 text-[11.5px] font-bold leading-6 text-gold-deep"><AlertTriangle size={14} className="mt-1 shrink-0" />{s.roundedTotal <= 0 ? "مبلغ صفر یا منفی است. " : ""}{s.warnings.join(" · ")}</p>}
          <p className="text-[12px] font-bold leading-6 text-navy/80">{HELP[act]}</p>
          {act === "pay" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="تاریخ پرداخت"><JalaliDateInput value={paidOn} onChange={setPaidOn} showPeriod={false} /></Field>
              <Field label="روش پرداخت"><Select value={method} onChange={setMethod} options={[{ value: "bank", label: "انتقال بانکی" }, { value: "cash", label: "نقدی" }, { value: "other", label: "سایر" }]} /></Field>
              <div className="sm:col-span-2"><Field label="شمارهٔ پیگیری یا فیش" hint="اختیاری ولی برای تطبیق با بانک مفید است"><input value={ref} onChange={(e) => setRef(e.target.value)} dir="ltr" className="field text-left" placeholder="مثلاً ۱۲۳۴۵۶" /></Field></div>
            </div>
          )}
          <Field label={needReason ? "دلیل (الزامی)" : "یادداشت"} hint={needReason ? undefined : "اختیاری"}>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="field resize-none text-[12.5px]" autoFocus={needReason} placeholder={needReason ? "مثلاً: یک پیش‌پرداخت جا افتاده بود" : "مثلاً: با گزارش ماه تطبیق دادم"} />
          </Field>
          {(act === "manager-approve" || act === "finance-approve" || act === "pay") && (
            <label className="flex cursor-pointer items-start gap-2.5 text-[12px] font-extrabold text-navy">
              <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="tri-check mt-0.5" />
              {act === "pay" ? "مبلغ بالا را به‌طور کامل پرداخت کرده‌ام" : "خطوط و مبلغ بالا را بررسی کرده‌ام"}
            </label>
          )}
          <div className="flex gap-2.5">
            <button disabled={!can} className={`flex-1 justify-center py-3 text-[13px] disabled:opacity-50 ${act === "pay" ? "rounded-full bg-growth font-extrabold text-white" : "btn-triboon"}`}>{run.isPending ? "در حال ثبت…" : TITLE[act]}</button>
            <button type="button" onClick={onClose} className="btn-ghost px-5 py-3 text-[12.5px]">انصراف</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
