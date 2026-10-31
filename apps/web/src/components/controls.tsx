import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { X } from "lucide-react";

/** کلید روشن/خاموش. */
export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-50 ${on ? "bg-mint" : "bg-navy/20"}`}>
      <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${on ? "right-0.5" : "right-[22px]"}`} />
    </button>
  );
}

/** لغزنده با عدد کنارش؛ برای وزن‌ها و آستانه‌ها.
 *  راست‌به‌چپ و ساخت خودمان: کمینه سمت راست است و نوار از راست پر می‌شود. لغزندهٔ بومی مرورگر در RTL
 *  (به‌خصوص با ظاهر سفارشی) در بعضی نسخه‌های Chrome دستگیره را جای دیگری از نشانگر موس می‌کشد. */
export function RangeField({ value, onChange, min = 0, max = 100, step = 1, suffix = "", label, disabled }: {
  value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; suffix?: string; label: string; disabled?: boolean;
}) {
  const track = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState(false);
  const pct = max > min ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)) : 0;
  const snap = (v: number) => {
    const n = Math.round((v - min) / step) * step + min;
    return Math.min(max, Math.max(min, Number(n.toFixed(6))));
  };
  const set = (v: number) => { const n = snap(v); if (n !== value) onChange(n); };
  /** مختصات افقی موس → مقدار؛ هرچه به چپ نزدیک‌تر، بیشتر */
  const fromPointer = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (r.right - clientX) / r.width));
    return min + ratio * (max - min);
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag(true);
    thumb.current?.focus({ preventScroll: true });
    set(fromPointer(e.clientX));
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => { if (drag) set(fromPointer(e.clientX)); };
  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    setDrag(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  // جهت کلیدها با جهت دیداری یکی است: ← (به سمت بیشینه) زیاد و → کم می‌کند
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const big = Math.max(step, Math.round((max - min) / 10 / step) * step);
    const delta: Record<string, number> = { ArrowLeft: step, ArrowUp: step, ArrowRight: -step, ArrowDown: -step, PageUp: big, PageDown: -big };
    if (e.key in delta) { e.preventDefault(); set(value + delta[e.key]); }
    else if (e.key === "Home") { e.preventDefault(); set(min); }
    else if (e.key === "End") { e.preventDefault(); set(max); }
  };
  const shown = `${new Intl.NumberFormat("fa-IR").format(value)}${suffix}`;

  return (
    <div className="flex items-center gap-3">
      <div onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}
        className={`min-w-0 flex-1 touch-pan-y select-none px-2 py-2 ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}>
        <div ref={track} className="relative h-1.5 rounded-full bg-navy/15">
          <div className="absolute inset-y-0 right-0 rounded-full bg-mint" style={{ width: `${pct}%` }} />
          <div ref={thumb} role="slider" tabIndex={disabled ? -1 : 0} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value}
            aria-valuetext={shown} aria-disabled={disabled || undefined} aria-orientation="horizontal" onKeyDown={onKeyDown}
            className={`absolute top-1/2 size-4 -translate-y-1/2 translate-x-1/2 rounded-full border-2 border-panel bg-mint shadow-md transition-transform ${drag ? "scale-125" : "hover:scale-110"}`}
            style={{ right: `${pct}%` }} />
        </div>
      </div>
      <span className="w-14 shrink-0 text-end text-[12px] font-black tabular-nums text-navy-deep">{shown}</span>
    </div>
  );
}

/** ورودی برچسب‌ها: با Enter یا ویرگول اضافه می‌شود. */
export function TagInput({ tags, onChange, placeholder, max = 40, disabled, ltr }: { tags: string[]; onChange: (t: string[]) => void; placeholder?: string; max?: number; disabled?: boolean; ltr?: boolean }) {
  const [v, setV] = useState("");
  const add = () => {
    const parts = v.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean);
    if (!parts.length) return;
    onChange([...new Set([...tags, ...parts])].slice(0, max));
    setV("");
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === "," || e.key === "،") { e.preventDefault(); add(); }
    else if (e.key === "Backspace" && !v && tags.length) onChange(tags.slice(0, -1));
  };
  return (
    <div className={`field flex min-h-[44px] flex-wrap items-center gap-1.5 py-1.5! ${disabled ? "opacity-60" : ""}`}>
      {tags.map((t) => (
        <span key={t} className="flex items-center gap-1 rounded-full bg-vio/10 px-2.5 py-1 text-[11.5px] font-extrabold text-vio" dir={ltr ? "ltr" : undefined}>
          {t}{!disabled && <button type="button" aria-label={`حذف ${t}`} onClick={() => onChange(tags.filter((x) => x !== t))}><X size={11} /></button>}
        </span>
      ))}
      {!disabled && <input value={v} onChange={(e) => setV(e.target.value)} onKeyDown={onKey} onBlur={add} placeholder={tags.length ? "" : placeholder} dir={ltr ? "ltr" : undefined}
        className="min-w-[110px] flex-1 bg-transparent text-[12.5px] font-bold outline-none placeholder:text-mist/60" aria-label={placeholder ?? "افزودن"} />}
    </div>
  );
}
