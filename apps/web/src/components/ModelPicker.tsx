import { useRef, useState } from "react";
import { ChevronDown, Plus, Search, Sparkles, X } from "lucide-react";
import { faNum } from "@triboon/shared";
import { shortModel, useAiModels, type AiModelOption } from "../lib/scoring";

const MAX = 5;

/** برندهای اصلی و پرکاربرد؛ به این ترتیب بالای فهرست می‌آیند و بقیه بعدشان به ترتیب نام. */
const PROVIDERS = ["google", "openai", "deepseek", "anthropic", "x-ai", "qwen", "meta-llama", "mistralai"];
const providerRank = (id: string) => { const i = PROVIDERS.indexOf(id.split("/")[0]); return i < 0 ? PROVIDERS.length : i; };
/**
 * مدل مناسب کارهای متنی سبک (ساخت عبارت و سوال): از برندهای اصلی، قیمت شناخته‌شده و ارزان (ورودی تا ۱ و خروجی تا ۴ دلار در میلیون توکن)
 * و بدون نوع تصویر/صدا/جاسازی و بدون نسخهٔ batch (که ناهم‌زمان است و برای کار تعاملی مناسب نیست). فقط یک راهنمایی است، نه محدودیت.
 */
export const suggestedForPrep = (m: AiModelOption) =>
  !m.blocked && providerRank(m.id) < 4 && m.promptPerM != null && m.completionPerM != null && m.promptPerM <= 1 && m.completionPerM <= 4 && !/image|audio|tts|embed|moderation|vision|:free|:batch/i.test(m.id);
/** قیمت هر میلیون توکن، فشرده: ورودی / خروجی */
const money = (n: number) => `$${n >= 10 ? Math.round(n) : n}`;
const price = (m: AiModelOption) => (m.promptPerM == null ? null : `${money(m.promptPerM)} / ${m.completionPerM == null ? "؟" : money(m.completionPerM)}`);
/** مدل‌هایی که در سه ماه اخیر منتشر شده‌اند */
const isNew = (m: AiModelOption) => m.created != null && Date.now() / 1000 - m.created < 90 * 86_400;

/**
 * انتخاب چند مدل OpenRouter برای جست‌وجوی هوش مصنوعی. هر مدل جدا و با وب‌سرچ جست‌وجو می‌کند.
 * فهرست از OpenRouter زنده خوانده می‌شود؛ اگر در دسترس نبود شناسهٔ مدل را دستی بنویسید (مثلاً openai/gpt-4o).
 */
export function ModelPicker({ value, onChange, disabled, single = false, suggest, removable = true, hideNote = false }: { value: string[]; onChange: (v: string[]) => void; disabled?: boolean; single?: boolean; suggest?: (m: AiModelOption) => boolean; removable?: boolean; hideNote?: boolean }) {
  const models = useAiModels();
  const [q, setQ] = useState("");
  /** فهرست با کلیک روی کادر باز می‌شود، حتی بدون تایپ؛ تایپ فقط آن را فیلتر می‌کند */
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // جدیدترین مدل‌ها بالاتر؛ بین هم‌تاریخ‌ها «پیشنهادی»ها، بعد برندهای اصلی، بعد نام
  const list = [...(models.data ?? [])].sort((a, b) => (b.created ?? 0) - (a.created ?? 0) || Number(!!suggest?.(b)) - Number(!!suggest?.(a)) || providerRank(a.id) - providerRank(b.id) || a.name.localeCompare(b.name));
  const byId = new Map(list.map((m) => [m.id, m]));
  const nq = q.trim().toLowerCase();
  const hits = (open || nq) ? list.filter((m) => !value.includes(m.id) && (!nq || `${m.id} ${m.name}`.toLowerCase().includes(nq))).slice(0, 40) : [];
  const manual = /^[\w.\-:/@]{3,100}$/.test(q.trim()) && q.includes("/") && !byId.has(q.trim()) && !value.includes(q.trim());
  const full = !single && value.length >= MAX;
  const add = (id: string) => { if (single) onChange([id]); else if (!full && !value.includes(id)) onChange([...value, id]); setQ(""); setOpen(false); };

  return (
    <div className="space-y-2.5">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {value.map((id) => (
            <li key={id} className={`flex items-center gap-1.5 rounded-full py-1 ps-2.5 pe-1.5 text-[11.5px] font-extrabold ${byId.get(id)?.blocked ? "bg-rose-soft/15 text-rose-deep" : "bg-vio/10 text-vio"}`} title={byId.get(id)?.blocked ? `${id} — آخرین جست‌وجو با این مدل از این سرور ۴۰۳ گرفت` : id}>
              <Sparkles size={11} />
              <span dir="ltr">{byId.get(id)?.name ?? shortModel(id)}</span>
              {!disabled && removable && <button type="button" aria-label={`حذف ${id}`} onClick={() => onChange(value.filter((x) => x !== id))} className="grid size-4 place-items-center rounded-full hover:bg-vio/15"><X size={11} /></button>}
            </li>
          ))}
        </ul>
      )}
      {value.filter((id) => byId.get(id)?.blocked).map((id) => (
        <p key={id} role="alert" className="flex items-start gap-1.5 rounded-xl bg-rose-soft/10 px-3 py-2 text-[11px] font-extrabold leading-5 text-rose-deep">
          <span aria-hidden="true">⚠</span>
          <span><b dir="ltr">{byId.get(id)?.name ?? shortModel(id)}</b>: {byId.get(id)?.problem ?? "آخرین جست‌وجو با این مدل از این سرور ۴۰۳ گرفت"}. مدل دیگری انتخاب کنید.</span>
        </p>
      ))}
      {!disabled && (
        <div className="relative">
          <Search size={13} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist/70" />
          <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} disabled={full} aria-label="جست‌وجوی مدل"
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (hits[0]) add(hits[0].id); else if (manual) add(q.trim()); } }}
            placeholder={full ? `حداکثر ${faNum(MAX)} مدل` : models.isPending ? "در حال خواندن فهرست مدل‌ها…" : single ? "انتخاب یا جست‌وجوی مدل؛ مثلاً claude، gpt یا gemini" : "نام مدل را بنویسید؛ مثلاً claude، gpt یا gemini"}
            className="field rounded-full! py-2! pl-9! pr-9! text-[12px] disabled:opacity-60" />
          <button type="button" tabIndex={-1} aria-label={open ? "بستن فهرست مدل‌ها" : "باز کردن فهرست مدل‌ها"} disabled={full}
            onMouseDown={(e) => e.preventDefault()} onClick={() => { if (open) { setOpen(false); input.current?.blur(); } else { setOpen(true); input.current?.focus(); } }}
            className="absolute left-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full text-mist hover:bg-navy/8 hover:text-navy disabled:opacity-40"><ChevronDown size={14} className={`transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} /></button>
        </div>
      )}
      {!disabled && (hits.length > 0 || manual) && (
        <ul className="scroll-thin max-h-56 space-y-0.5 overflow-y-auto rounded-2xl border border-navy/10 bg-surface/40 p-1.5" role="listbox" aria-label="مدل‌های پیشنهادی">
          <li aria-hidden="true" className="px-3 pb-1 text-[10px] font-bold text-mist/80">جدیدترین‌ها اول · قیمت هر میلیون توکن (ورودی / خروجی)</li>
          {hits.map((m) => (
            <li key={m.id}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => add(m.id)} className="flex w-full flex-col gap-0.5 rounded-xl px-3 py-2 text-start hover:bg-mint/10">
                <span className="flex items-start justify-between gap-2">
                  <span dir="ltr" className="min-w-0 break-words text-left text-[12px] font-extrabold leading-5 text-navy-deep">{m.name}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    {m.blocked ? <span title={m.problem ?? "آخرین جست‌وجو با این مدل از این سرور ۴۰۳ گرفت"} className="rounded-full bg-rose-soft/15 px-1.5 py-0.5 text-[9px] font-extrabold text-rose-deep">مناسب نیست</span> : suggest?.(m) && <span className="rounded-full bg-growth/15 px-1.5 py-0.5 text-[9px] font-extrabold text-growth-deep">پیشنهادی</span>}
                    {isNew(m) && <span className="rounded-full bg-vio/15 px-1.5 py-0.5 text-[9px] font-extrabold text-vio">جدید</span>}
                  </span>
                </span>
                <span className="flex items-baseline justify-between gap-3 text-[10.5px] font-bold text-mist">
                  <span dir="ltr" className="min-w-0 break-all text-left">{m.id}</span>
                  {price(m) && <span dir="ltr" title="قیمت هر میلیون توکن: ورودی / خروجی" className="shrink-0 tabular-nums">{price(m)}</span>}
                </span>
                {m.blocked && <span className="text-[10.5px] font-extrabold leading-5 text-rose-deep">⚠ {m.problem ?? "آخرین جست‌وجو با این مدل از این سرور ۴۰۳ گرفت"}</span>}
              </button>
            </li>
          ))}
          {manual && (
            <li>
              <button type="button" onClick={() => add(q.trim())} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-start text-[12px] font-extrabold text-mint-deep hover:bg-mint/10">
                <Plus size={13} /> افزودن دستی <span dir="ltr">«{q.trim()}»</span>
              </button>
            </li>
          )}
        </ul>
      )}
      {!disabled && (nq || open) && hits.length === 0 && !manual && !models.isPending && (
        <p className="text-[10.5px] font-bold leading-5 text-mist">{list.length ? "مدلی با این نام پیدا نشد." : "فهرست مدل‌ها از OpenRouter خوانده نشد (اتصال سرور یا رلهٔ خارج از ایران را در تنظیمات هوش مصنوعی ببینید). تا آن وقت شناسه را کامل بنویسید، مثلاً openai/gpt-4o-mini."}</p>
      )}
      {!single && !hideNote && (
        <p className="text-[10.5px] font-bold leading-5 text-mist">
          هر مدل جدا و با وب‌سرچ جست‌وجو می‌کند و هزینه‌ی خودش را دارد؛ مدلی که منبع وب نیاورد رد می‌شود. تا {faNum(MAX)} مدل.
        </p>
      )}
    </div>
  );
}
