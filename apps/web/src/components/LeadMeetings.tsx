import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, CheckCircle2, Loader2, Plus, X, XCircle } from "lucide-react";
import { MEETING_STATUS_LABELS, fmtDate, fmtTime, tehranIsoDate, type LeadMeetingDto, type MeetingStatus } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { atTehran } from "../lib/followup";
import { useApp } from "../lib/store";
import { useConfirm } from "./ConfirmDialog";
import { JalaliDateInput } from "./JalaliDateInput";
import { Chip, HoverTip } from "./ui";

const TONE: Record<MeetingStatus, string> = { pending_schedule: "gold", scheduled: "sky", held: "growth", cancelled: "mist" };
const hhmm = (iso: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Tehran" }).format(new Date(iso));
const whenLabel = (m: LeadMeetingDto) => (m.scheduledAt ? `${fmtDate(new Date(m.scheduledAt))} · ${fmtTime(new Date(m.scheduledAt))}` : "زمان تعیین نشده");

/** جلسه‌های یک سرنخ: چندتا، زمان اختیاری، برگزاری با نتیجه، لغو. ثبت یا برگزاری جلسه مرحله را خودکار به پروپوزال نمی‌برد. */
export function LeadMeetings({ leadId, closed }: { leadId: string; closed: boolean }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const confirm = useConfirm();
  const q = useQuery({ queryKey: ["leads", "meetings", leadId], queryFn: () => api<LeadMeetingDto[]>(`/leads/${leadId}/meetings`) });
  // فرم: جلسهٔ تازه، یا تغییر زمان / ثبت برگزاری یک جلسه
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
    setDay(m.scheduledAt ? tehranIsoDate(new Date(m.scheduledAt)) : ""); setTime(m.scheduledAt ? hhmm(m.scheduledAt) : "10:00");
  };
  const askCancel = async (m: LeadMeetingDto) => {
    const ok = await confirm.yes({ title: "این جلسه لغو شود؟", message: "جلسهٔ لغوشده با سابقه‌اش می‌ماند ولی دیگر قابل تغییر نیست.", confirmLabel: "بله، لغو شود", danger: true });
    if (ok) patch.mutate({ id: m.id, body: { status: "cancelled" } });
  };

  const meetings = q.data ?? [];
  const timeFields = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="w-44"><JalaliDateInput value={day} onChange={setDay} showPeriod={false} /></div>
      <input type="time" value={time} onChange={(e) => setTime(e.target.value)} disabled={!day} aria-label="ساعت جلسه" className="field w-28 !py-1.5 text-[12px] disabled:opacity-50" dir="ltr" />
    </div>
  );

  return (
    <section aria-label="جلسه‌ها">
      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-[11px] font-black text-navy">جلسه‌ها</h4>
        {!closed && form === null && (
          <HoverTip text="ثبت جلسهٔ تازه" align="end">
            <button type="button" onClick={() => { close(); setForm("new"); }} aria-label="ثبت جلسهٔ تازه" className="grid size-7 place-items-center rounded-full bg-vio/8 text-vio transition hover:bg-vio/15"><Plus size={14} /></button>
          </HoverTip>
        )}
      </div>

      {form === "new" && (
        <div className="mb-2 space-y-2 rounded-2xl border border-navy/10 bg-surface/40 p-3">
          {timeFields}
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={2000} placeholder="توضیحات (اختیاری)" className="field resize-y text-[12px]" />
          <p className="text-[10.5px] font-bold text-mist">زمان اختیاری است؛ بدون زمان «در انتظار تعیین زمان» می‌ماند.</p>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => add.mutate()} disabled={add.isPending} className="btn-triboon px-4 py-1.5 text-[11.5px] disabled:opacity-60">{add.isPending ? <Loader2 size={13} className="animate-spin" /> : null} ثبت جلسه</button>
            <button type="button" onClick={close} aria-label="انصراف" className="grid size-8 place-items-center rounded-full text-mist transition hover:bg-surface"><X size={14} /></button>
          </div>
        </div>
      )}

      {q.isPending && <p className="text-[11.5px] font-bold text-mist">در حال بارگذاری…</p>}
      {!q.isPending && meetings.length === 0 && form !== "new" && <p className="rounded-2xl border border-dashed border-navy/15 p-3 text-center text-[11.5px] font-bold text-mist">جلسه‌ای ثبت نشده.</p>}
      <ul className="space-y-2">
        {meetings.map((m) => {
          const active = m.status === "pending_schedule" || m.status === "scheduled";
          const editing = typeof form === "object" && form !== null && form.id === m.id ? form.mode : null;
          return (
            <li key={m.id} className="rounded-2xl border border-navy/8 bg-panel p-3">
              <div className="flex items-center gap-2">
                <Chip tone={TONE[m.status]}>{MEETING_STATUS_LABELS[m.status]}</Chip>
                <span className="min-w-0 flex-1 truncate text-[12px] font-extrabold text-navy-deep">{whenLabel(m)}</span>
                {active && !closed && editing === null && (
                  <span className="flex shrink-0 items-center gap-1">
                    <HoverTip text={m.scheduledAt ? "تغییر زمان" : "تعیین زمان"} align="end"><button type="button" onClick={() => startTime(m)} aria-label="تعیین یا تغییر زمان" className="grid size-7 place-items-center rounded-full text-mist transition hover:bg-surface hover:text-navy"><CalendarClock size={14} /></button></HoverTip>
                    <HoverTip text="برگزار شد" align="end"><button type="button" onClick={() => { close(); setForm({ id: m.id, mode: "held" }); }} aria-label="برگزار شد" className="grid size-7 place-items-center rounded-full text-mist transition hover:bg-surface hover:text-growth-deep"><CheckCircle2 size={14} /></button></HoverTip>
                    <HoverTip text="لغو جلسه" align="end"><button type="button" onClick={() => void askCancel(m)} aria-label="لغو جلسه" className="grid size-7 place-items-center rounded-full text-mist transition hover:bg-surface hover:text-rose-deep"><XCircle size={14} /></button></HoverTip>
                  </span>
                )}
              </div>
              {m.notes && <p className="mt-1.5 text-[11.5px] font-bold leading-6 text-mist">{m.notes}</p>}
              {m.result && <p className="mt-1.5 text-[11.5px] font-bold leading-6 text-navy"><span className="text-mist">نتیجه: </span>{m.result}</p>}
              {editing === "time" && (
                <div className="mt-2 space-y-2">
                  {timeFields}
                  <div className="flex items-center gap-2">
                    <button type="button" disabled={patch.isPending} onClick={() => patch.mutate({ id: m.id, body: { scheduledAt: when() } })} className="btn-triboon px-4 py-1.5 text-[11.5px] disabled:opacity-60">{day ? "ذخیرهٔ زمان" : "برداشتن زمان"}</button>
                    <button type="button" onClick={close} aria-label="انصراف" className="grid size-8 place-items-center rounded-full text-mist transition hover:bg-surface"><X size={14} /></button>
                  </div>
                </div>
              )}
              {editing === "held" && (
                <div className="mt-2 space-y-2">
                  <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={2000} autoFocus placeholder="نتیجهٔ جلسه (اختیاری)" className="field resize-y text-[12px]" />
                  <div className="flex items-center gap-2">
                    <button type="button" disabled={patch.isPending} onClick={() => patch.mutate({ id: m.id, body: { status: "held", result: text.trim() || null } })} className="btn-triboon px-4 py-1.5 text-[11.5px] disabled:opacity-60">ثبت برگزاری</button>
                    <button type="button" onClick={close} aria-label="انصراف" className="grid size-8 place-items-center rounded-full text-mist transition hover:bg-surface"><X size={14} /></button>
                  </div>
                  <p className="text-[10.5px] font-bold text-mist">برگزاری جلسه، مرحلهٔ سرنخ را تغییر نمی‌دهد.</p>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
