import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, CheckCircle2, Loader2, Plus, XCircle } from "lucide-react";
import { MEETING_STATUS_LABELS, fmtDate, fmtTime, tehranIsoDate, type LeadMeetingDto, type MeetingStatus } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { atTehran } from "../lib/followup";
import { useApp } from "../lib/store";
import { useConfirm } from "./ConfirmDialog";
import { JalaliDateInput } from "./JalaliDateInput";
import { TimeInput } from "./TimeInput";
import { Chip, Field, HoverTip, Modal } from "./ui";

const TONE: Record<MeetingStatus, string> = { pending_schedule: "gold", scheduled: "sky", held: "growth", cancelled: "mist" };
const hhmm = (iso: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Tehran" }).format(new Date(iso));
const whenLabel = (m: LeadMeetingDto) => (m.scheduledAt ? `${fmtDate(new Date(m.scheduledAt))} · ${fmtTime(new Date(m.scheduledAt))}` : "زمان تعیین نشده");

/** جلسه‌های یک سرنخ: چندتا، زمان اختیاری، برگزاری با نتیجه، لغو. ثبت یا برگزاری جلسه مرحله را خودکار به پروپوزال نمی‌برد. */
export function LeadMeetings({ leadId, closed }: { leadId: string; closed: boolean }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const confirm = useConfirm();
  const q = useQuery({ queryKey: ["leads", "meetings", leadId], queryFn: () => api<LeadMeetingDto[]>(`/leads/${leadId}/meetings`) });
  // فرم داخل مودال: جلسهٔ تازه، یا تغییر زمان / ثبت برگزاری یک جلسه
  const [form, setForm] = useState<null | "new" | { id: number; mode: "time" | "held" }>(null);
  const [day, setDay] = useState("");
  const [time, setTime] = useState("10:00");
  const [text, setText] = useState("");

  const refresh = () => { for (const k of ["leads", "requests", "dashboard"]) qc.invalidateQueries({ queryKey: [k] }); qc.invalidateQueries({ queryKey: ["leads", "timeline", leadId] }); };
  const onError = (e: unknown) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger");
  const close = () => { setForm(null); setDay(""); setTime("10:00"); setText(""); };
  const when = () => (day ? atTehran(day, time || "10:00") : null);

  const add = useMutation({
    mutationFn: () => api(`/leads/${leadId}/meetings`, { method: "POST", body: { scheduledAt: when(), notes: text.trim() || null } }),
    onSuccess: () => { refresh(); close(); toast("جلسه ثبت شد", "success"); }, onError,
  });
  const patch = useMutation({
    mutationFn: (v: { id: number; body: Record<string, unknown> }) => api(`/leads/${leadId}/meetings/${v.id}`, { method: "PATCH", body: v.body }),
    onSuccess: () => { refresh(); close(); }, onError,
  });

  const startTime = (m: LeadMeetingDto) => {
    setForm({ id: m.id, mode: "time" });
    setDay(m.scheduledAt ? tehranIsoDate(new Date(m.scheduledAt)) : "");
    setTime(m.scheduledAt ? hhmm(m.scheduledAt) : "10:00");
  };
  const askCancel = async (m: LeadMeetingDto) => {
    const ok = await confirm.yes({ title: "این جلسه لغو شود؟", message: "جلسهٔ لغوشده با سابقه‌اش می‌ماند ولی دیگر قابل تغییر نیست.", confirmLabel: "بله، لغو شود", danger: true });
    if (ok) patch.mutate({ id: m.id, body: { status: "cancelled" } });
  };

  const meetings = q.data ?? [];
  const modalTitle = form === "new" ? "ثبت جلسهٔ تازه" : form?.mode === "time" ? "تعیین یا تغییر زمان جلسه" : form?.mode === "held" ? "ثبت برگزاری جلسه" : "";

  const timeFields = (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="تاریخ جلسه" hint="اختیاری">
        <JalaliDateInput value={day} onChange={setDay} showPeriod={false} />
      </Field>
      <Field label="ساعت جلسه" hint="اختیاری">
        <TimeInput value={time} onChange={setTime} disabled={!day} ariaLabel="ساعت جلسه" />
      </Field>
    </div>
  );

  return (
    <section aria-label="جلسه‌ها">
      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-[11px] font-black text-navy">جلسه‌ها</h4>
        {!closed && (
          <button type="button" onClick={() => { close(); setForm("new"); }} className="inline-flex items-center gap-1 rounded-full bg-vio/8 px-2.5 py-1 text-[10.5px] font-extrabold text-vio transition hover:bg-vio/14">
            <Plus size={12} /> ثبت جلسه
          </button>
        )}
      </div>

      {q.isPending && <p className="text-[11.5px] font-bold text-mist">در حال بارگذاری…</p>}
      {!q.isPending && meetings.length === 0 && <p className="rounded-2xl border border-dashed border-navy/15 p-3 text-center text-[11.5px] font-bold text-mist">جلسه‌ای ثبت نشده.</p>}
      <ul className="space-y-2">
        {meetings.map((m) => {
          const active = m.status === "pending_schedule" || m.status === "scheduled";
          return (
            <li key={m.id} className="rounded-2xl border border-navy/8 bg-panel p-3">
              <div className="flex items-center gap-2">
                <Chip tone={TONE[m.status]}>{MEETING_STATUS_LABELS[m.status]}</Chip>
                <span className="min-w-0 flex-1 truncate text-[12px] font-extrabold text-navy-deep">{whenLabel(m)}</span>
                {active && !closed && (
                  <span className="flex shrink-0 items-center gap-1">
                    <HoverTip text={m.scheduledAt ? "تغییر زمان" : "تعیین زمان"} align="end"><button type="button" onClick={() => startTime(m)} aria-label="تعیین یا تغییر زمان" className="grid size-7 place-items-center rounded-full text-mist transition hover:bg-surface hover:text-navy"><CalendarClock size={14} /></button></HoverTip>
                    <HoverTip text="برگزار شد" align="end"><button type="button" onClick={() => { close(); setForm({ id: m.id, mode: "held" }); }} aria-label="برگزار شد" className="grid size-7 place-items-center rounded-full text-mist transition hover:bg-surface hover:text-growth-deep"><CheckCircle2 size={14} /></button></HoverTip>
                    <HoverTip text="لغو جلسه" align="end"><button type="button" onClick={() => void askCancel(m)} aria-label="لغو جلسه" className="grid size-7 place-items-center rounded-full text-mist transition hover:bg-surface hover:text-rose-deep"><XCircle size={14} /></button></HoverTip>
                  </span>
                )}
              </div>
              {m.notes && <p className="mt-1.5 text-[11.5px] font-bold leading-6 text-mist">{m.notes}</p>}
              {m.result && <p className="mt-1.5 text-[11.5px] font-bold leading-6 text-navy"><span className="text-mist">نتیجه: </span>{m.result}</p>}
            </li>
          );
        })}
      </ul>

      <Modal open={form !== null} onClose={close} label={modalTitle}>
        {form === "new" && (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
            <div className="pe-10">
              <h3 className="text-[15px] font-black text-navy-deep">ثبت جلسهٔ تازه</h3>
              <p className="mt-0.5 text-[11px] font-bold text-mist">زمان اختیاری است؛ بدون زمان «در انتظار تعیین زمان» می‌ماند.</p>
            </div>
            {timeFields}
            <Field label="توضیحات" hint="اختیاری">
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={2000} placeholder="موضوع جلسه، لینک یا نکات لازم…" className="field resize-y text-[12.5px]" />
            </Field>
            <div className="flex gap-2.5">
              <button type="submit" disabled={add.isPending} className="btn-triboon flex-1 justify-center py-2.5 text-[12.5px] disabled:opacity-60">
                {add.isPending ? <Loader2 size={14} className="animate-spin" /> : null} ثبت جلسه
              </button>
              <button type="button" onClick={close} className="btn-ghost px-5 py-2.5 text-[12.5px]">انصراف</button>
            </div>
          </form>
        )}
        {typeof form === "object" && form !== null && form.mode === "time" && (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); patch.mutate({ id: form.id, body: { scheduledAt: when() } }); }}>
            <div className="pe-10">
              <h3 className="text-[15px] font-black text-navy-deep">تعیین یا تغییر زمان جلسه</h3>
              <p className="mt-0.5 text-[11px] font-bold text-mist">اگر تاریخ را خالی بگذارید، زمان جلسه برداشته می‌شود.</p>
            </div>
            {timeFields}
            <div className="flex gap-2.5">
              <button type="submit" disabled={patch.isPending} className="btn-triboon flex-1 justify-center py-2.5 text-[12.5px] disabled:opacity-60">
                {day ? "ذخیرهٔ زمان" : "برداشتن زمان"}
              </button>
              <button type="button" onClick={close} className="btn-ghost px-5 py-2.5 text-[12.5px]">انصراف</button>
            </div>
          </form>
        )}
        {typeof form === "object" && form !== null && form.mode === "held" && (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); patch.mutate({ id: form.id, body: { status: "held", result: text.trim() || null } }); }}>
            <div className="pe-10">
              <h3 className="text-[15px] font-black text-navy-deep">ثبت برگزاری جلسه</h3>
              <p className="mt-0.5 text-[11px] font-bold text-mist">برگزاری جلسه، مرحلهٔ سرنخ را به‌صورت خودکار تغییر نمی‌دهد.</p>
            </div>
            <Field label="نتیجهٔ جلسه" hint="اختیاری">
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={2000} autoFocus placeholder="خلاصهٔ جلسه و جمع‌بندی…" className="field resize-y text-[12.5px]" />
            </Field>
            <div className="flex gap-2.5">
              <button type="submit" disabled={patch.isPending} className="btn-triboon flex-1 justify-center py-2.5 text-[12.5px] disabled:opacity-60">ثبت برگزاری</button>
              <button type="button" onClick={close} className="btn-ghost px-5 py-2.5 text-[12.5px]">انصراف</button>
            </div>
          </form>
        )}
      </Modal>
    </section>
  );
}
