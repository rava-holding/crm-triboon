import { useState } from "react";
import { CalendarClock, ChevronDown } from "lucide-react";
import { fmtDate, tehranIsoDate } from "@triboon/shared";
import { AUTO, DAY_PRESETS, HOUR_PRESETS, NONE, atTehran, eveningPreset, followLabel, timeLabel, type FollowUp } from "../lib/followup";
import { JalaliDateInput } from "./JalaliDateInput";

const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-[11.5px] font-extrabold transition ${on ? "border-mint bg-mint text-white" : "border-navy/12 bg-panel text-navy/80 hover:border-mint/50"}`;

/** انتخاب پیگیری بعدی: ساعتی («یک ساعت دیگر»)، روزی، دلخواه (تاریخ و ساعت) یا هیچ. جمع‌شونده تا فرم‌ها شلوغ نشوند. */
export function FollowUpPicker({ value, onChange, autoLabel = "پیش‌فرض", allowAuto = true, startOpen = false }: {
  value: FollowUp; onChange: (v: FollowUp) => void; autoLabel?: string; allowAuto?: boolean; startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const [custom, setCustom] = useState(false);
  const [day, setDay] = useState(tehranIsoDate(new Date()));
  const [time, setTime] = useState("10:00");
  const pick = (v: FollowUp) => { onChange(v); setCustom(false); };
  const eve = eveningPreset();
  const customOk = !!day && /^\d{2}:\d{2}$/.test(time) && new Date(atTehran(day, time)).getTime() > Date.now() - 60_000;
  return (
    <div>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="flex w-full items-center gap-2 rounded-2xl border border-navy/12 bg-panel px-3.5 py-2.5 text-start text-[12.5px] font-extrabold text-navy transition hover:border-mint/50">
        <CalendarClock size={15} className="text-mist" />
        <span className="text-mist">پیگیری:</span><span className="min-w-0 flex-1 truncate text-navy-deep">{followLabel(value, autoLabel)}</span>
        <ChevronDown size={14} className={`text-mist transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="mt-2 space-y-3 rounded-2xl border border-navy/8 bg-surface/40 p-3">
          <div>
            <div className="mb-1.5 text-[10px] font-black text-mist">خیلی زود (مثلاً «یک ساعت دیگر زنگ بزنید»)</div>
            <div className="flex flex-wrap gap-1.5">
              {HOUR_PRESETS.map((p) => <button type="button" key={p.label} onClick={() => pick(p.make())} className={chip(value.k === "at" && value.label === p.label)}>{p.label}</button>)}
              {eve && <button type="button" onClick={() => pick(eve)} className={chip(value.k === "at" && value.label === eve.label)}>{eve.label}</button>}
            </div>
          </div>
          <div>
            <div className="mb-1.5 text-[10px] font-black text-mist">روزهای بعد (ساعت ۱۰ صبح)</div>
            <div className="flex flex-wrap gap-1.5">
              {DAY_PRESETS.map((p) => <button type="button" key={p.label} onClick={() => pick({ k: "days", days: p.days, label: p.label })} className={chip(value.k === "days" && value.days === p.days)}>{p.label}</button>)}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setCustom((c) => !c)} className={chip(custom || (value.k === "at" && value.label.startsWith("در ")))}>تاریخ و ساعت دلخواه…</button>
            <button type="button" onClick={() => pick(NONE)} className={chip(value.k === "none")}>بدون پیگیری</button>
            {allowAuto && <button type="button" onClick={() => pick(AUTO)} className={chip(value.k === "auto")}>{autoLabel}</button>}
          </div>
          {custom && (
            <div className="grid gap-2 sm:grid-cols-[1fr_120px_auto]">
              <JalaliDateInput value={day} onChange={setDay} showPeriod={false} />
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} dir="ltr" aria-label="ساعت" className="field text-center" />
              <button type="button" disabled={!customOk} className="btn-triboon px-4 text-[12px] disabled:opacity-50"
                onClick={() => { const at = atTehran(day, time); pick({ k: "at", at, label: `در ${fmtDate(new Date(at))} ${timeLabel(at)}` }); }}>تأیید</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
