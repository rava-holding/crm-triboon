import { useState, type KeyboardEvent } from "react";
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

/** لغزنده با عدد کنارش؛ برای وزن‌ها و آستانه‌ها. */
export function RangeField({ value, onChange, min = 0, max = 100, step = 1, suffix = "", label, disabled }: {
  value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; suffix?: string; label: string; disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <input type="range" min={min} max={max} step={step} value={value} aria-label={label} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))}
        style={{ background: `linear-gradient(to left, #c8193f ${((value - min) / Math.max(1, max - min)) * 100}%, rgba(100,116,139,0.22) ${((value - min) / Math.max(1, max - min)) * 100}%)` }}
        className="h-1.5 min-w-0 flex-1 cursor-pointer appearance-none rounded-full accent-[#c8193f] disabled:cursor-not-allowed disabled:opacity-50" dir="rtl" />
      <span className="w-14 shrink-0 text-end text-[12px] font-black tabular-nums text-navy-deep">{new Intl.NumberFormat("fa-IR").format(value)}{suffix}</span>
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
