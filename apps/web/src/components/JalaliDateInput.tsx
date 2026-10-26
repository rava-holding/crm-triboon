import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import {
  JALALI_MONTHS, faNum, formatJalali, isValidJalali, isoToJalali, jalaliMonthLength, jalaliToIso, parseJalali, periodLabel, periodOfIso, saturdayIndex, tehranIsoDate,
} from "@triboon/shared";

const WEEKDAYS = ["ش", "ی", "د", "س", "چ", "پ", "ج"];

/** ورودی تاریخ شمسی: هم تایپ می‌شود (۱۴۰۵/۰۵/۱۲) و هم با کلیک تقویم شمسی باز می‌شود. مقدار بیرونی ISO میلادی است. */
export function JalaliDateInput({ value, onChange, invalid, showPeriod = true }: { value: string; onChange: (iso: string) => void; invalid?: boolean; showPeriod?: boolean }) {
  const [text, setText] = useState(() => (value ? faNum(formatJalali(isoToJalali(value))) : ""));
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  // وقتی مقدار از بیرون عوض شد (مثلاً «امروز» یا انتخاب از تقویم)، متن هم هماهنگ شود
  useEffect(() => {
    if (value && parseJalali(text) && jalaliToIso(parseJalali(text)!) === value) return;
    setText(value ? faNum(formatJalali(isoToJalali(value))) : "");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const parsed = parseJalali(text);
  const ok = !!parsed && isValidJalali(parsed);
  return (
    <div ref={wrap}>
      <div className="relative">
        <input
          value={text} dir="ltr" inputMode="numeric" placeholder="۱۴۰۵/۰۵/۱۲" aria-label="تاریخ شمسی" autoComplete="off"
          onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
          onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); } else if (e.key === "Enter" && open) setOpen(false); }}
          onChange={(e) => {
            setText(e.target.value);
            const j = parseJalali(e.target.value);
            if (j && isValidJalali(j)) onChange(jalaliToIso(j));
          }}
          className={`field pe-10! text-left ${invalid || (text && !ok) ? "field-error" : ""}`}
        />
        <button type="button" tabIndex={-1} onClick={() => setOpen((o) => !o)} aria-label="باز کردن تقویم" className="absolute right-3 top-1/2 -translate-y-1/2 text-mist hover:text-navy"><CalendarDays size={16} /></button>
      </div>
      {showPeriod && value && ok && <p className="mt-1 text-[10.5px] font-bold text-mist">دورهٔ تسویه: {periodLabel(periodOfIso(value))}</p>}
      {open && <Calendar anchor={wrap} value={value} onPick={(iso) => { onChange(iso); setOpen(false); }} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** تقویم شمسی شناور (شنبه تا جمعه) با رفتن به ماه و سال قبل/بعد و دکمهٔ «امروز». */
function Calendar({ anchor, value, onPick, onClose }: { anchor: React.RefObject<HTMLDivElement | null>; value: string; onPick: (iso: string) => void; onClose: () => void }) {
  const today = tehranIsoDate(new Date());
  const sel = value ? isoToJalali(value) : null;
  const start = sel ?? isoToJalali(today);
  const [ym, setYm] = useState({ jy: start.jy, jm: start.jm });
  const [pos, setPos] = useState<{ top: number; left: number; up: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const r = anchor.current?.getBoundingClientRect();
    if (!r) return;
    const W = 296, H = 340;
    const up = window.innerHeight - r.bottom < H && r.top > H;
    setPos({ top: up ? r.top - 6 : r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - W - 8)), up });
  }, [anchor]);
  useEffect(() => {
    const down = (e: Event) => { const t = e.target as Node; if (!box.current?.contains(t) && !anchor.current?.contains(t)) onClose(); };
    const scroll = (e: Event) => { if (!box.current?.contains(e.target as Node)) onClose(); };
    window.addEventListener("pointerdown", down);
    window.addEventListener("scroll", scroll, true);
    return () => { window.removeEventListener("pointerdown", down); window.removeEventListener("scroll", scroll, true); };
  }, [anchor, onClose]);

  const days = jalaliMonthLength(ym.jy, ym.jm);
  const first = saturdayIndex(jalaliToIso({ jy: ym.jy, jm: ym.jm, jd: 1 }));
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const step = (d: number) => setYm(({ jy, jm }) => { const n = jm + d; return n < 1 ? { jy: jy - 1, jm: 12 } : n > 12 ? { jy: jy + 1, jm: 1 } : { jy, jm: n }; });
  const todayJ = isoToJalali(today);
  if (!pos) return null;

  return createPortal(
    <div ref={box} role="dialog" aria-label="تقویم شمسی" dir="rtl"
      style={{ position: "fixed", left: pos.left, width: 296, ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }), zIndex: 220 }}
      className="rounded-2xl border border-navy/12 bg-panel p-3 shadow-[0_18px_50px_-12px_rgba(0,0,0,0.45)]">
      <div className="mb-2 flex items-center gap-1">
        <button type="button" onClick={() => step(-1)} aria-label="ماه قبل" className="grid size-8 place-items-center rounded-full text-mist hover:bg-surface hover:text-navy"><ChevronRight size={16} /></button>
        <div className="flex flex-1 items-center justify-center gap-1.5 text-[13px] font-black text-navy-deep">
          {JALALI_MONTHS[ym.jm - 1]}
          <button type="button" onClick={() => setYm((v) => ({ ...v, jy: v.jy - 1 }))} aria-label="سال قبل" className="rounded px-1 text-mist hover:text-navy">‹</button>
          <span className="tabular-nums">{faNum(ym.jy)}</span>
          <button type="button" onClick={() => setYm((v) => ({ ...v, jy: v.jy + 1 }))} aria-label="سال بعد" className="rounded px-1 text-mist hover:text-navy">›</button>
        </div>
        <button type="button" onClick={() => step(1)} aria-label="ماه بعد" className="grid size-8 place-items-center rounded-full text-mist hover:bg-surface hover:text-navy"><ChevronLeft size={16} /></button>
      </div>
      <div className="grid grid-cols-7 text-center text-[10px] font-black text-mist">{WEEKDAYS.map((w, i) => <span key={w} className={`py-1 ${i === 6 ? "text-rose-soft" : ""}`}>{w}</span>)}</div>
      <div className="grid grid-cols-7 gap-0.5">
        {cells.map((d, i) => {
          if (d === null) return <span key={`e${i}`} />;
          const iso = jalaliToIso({ jy: ym.jy, jm: ym.jm, jd: d });
          const isSel = !!sel && sel.jy === ym.jy && sel.jm === ym.jm && sel.jd === d;
          const isToday = todayJ.jy === ym.jy && todayJ.jm === ym.jm && todayJ.jd === d;
          const friday = (first + d - 1) % 7 === 6;
          return (
            <button key={d} type="button" onClick={() => onPick(iso)}
              className={`grid h-9 place-items-center rounded-xl text-[12.5px] font-extrabold tabular-nums transition ${isSel ? "bg-mint text-white shadow" : isToday ? "bg-mint/10 text-mint-deep ring-1 ring-mint/40" : friday ? "text-rose-soft hover:bg-surface" : "text-navy hover:bg-surface"}`}>
              {faNum(d)}
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex items-center justify-between border-t border-navy/8 pt-2">
        <button type="button" onClick={() => onPick(today)} className="rounded-full px-3 py-1 text-[11.5px] font-extrabold text-mint-deep hover:bg-mint/10">امروز</button>
        <button type="button" onClick={onClose} className="rounded-full px-3 py-1 text-[11.5px] font-extrabold text-mist hover:bg-surface">بستن</button>
      </div>
    </div>,
    document.body,
  );
}
