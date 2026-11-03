import { useState } from "react";
import { Plus, Search, Sparkles, X } from "lucide-react";
import { faNum } from "@triboon/shared";
import { shortModel, useAiModels, type AiModelOption } from "../lib/scoring";

const MAX = 5;
const price = (m: AiModelOption) => (m.promptPerM == null ? null : `$${m.promptPerM} ورودی · $${m.completionPerM ?? "؟"} خروجی در هر میلیون توکن`);

/**
 * انتخاب چند مدل OpenRouter برای جست‌وجوی هوش مصنوعی. هر مدل جدا و با وب‌سرچ جست‌وجو می‌کند.
 * فهرست از OpenRouter زنده خوانده می‌شود؛ اگر در دسترس نبود شناسهٔ مدل را دستی بنویسید (مثلاً openai/gpt-4o).
 */
export function ModelPicker({ value, onChange, disabled }: { value: string[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  const models = useAiModels();
  const [q, setQ] = useState("");
  const list = models.data ?? [];
  const byId = new Map(list.map((m) => [m.id, m]));
  const nq = q.trim().toLowerCase();
  const hits = nq ? list.filter((m) => !value.includes(m.id) && `${m.id} ${m.name}`.toLowerCase().includes(nq)).slice(0, 30) : [];
  const manual = /^[\w.\-:/@]{3,100}$/.test(q.trim()) && q.includes("/") && !byId.has(q.trim()) && !value.includes(q.trim());
  const full = value.length >= MAX;
  const add = (id: string) => { if (!full && !value.includes(id)) onChange([...value, id]); setQ(""); };

  return (
    <div className="space-y-2.5">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {value.map((id) => (
            <li key={id} className="flex items-center gap-1.5 rounded-full bg-vio/10 py-1 ps-2.5 pe-1.5 text-[11.5px] font-extrabold text-vio" title={id}>
              <Sparkles size={11} />
              <span dir="ltr">{byId.get(id)?.name ?? shortModel(id)}</span>
              {!disabled && <button type="button" aria-label={`حذف ${id}`} onClick={() => onChange(value.filter((x) => x !== id))} className="grid size-4 place-items-center rounded-full hover:bg-vio/15"><X size={11} /></button>}
            </li>
          ))}
        </ul>
      )}
      {!disabled && (
        <div className="relative">
          <Search size={13} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist/70" />
          <input value={q} onChange={(e) => setQ(e.target.value)} disabled={full} aria-label="جست‌وجوی مدل"
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (hits[0]) add(hits[0].id); else if (manual) add(q.trim()); } }}
            placeholder={full ? `حداکثر ${faNum(MAX)} مدل` : models.isPending ? "در حال خواندن فهرست مدل‌ها…" : "نام مدل را بنویسید؛ مثلاً claude، gpt یا gemini"}
            className="field rounded-full! py-2! pr-9! text-[12px] disabled:opacity-60" />
        </div>
      )}
      {!disabled && (hits.length > 0 || manual) && (
        <ul className="scroll-thin max-h-56 space-y-0.5 overflow-y-auto rounded-2xl border border-navy/10 bg-surface/40 p-1.5" role="listbox" aria-label="مدل‌های پیشنهادی">
          {hits.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => add(m.id)} className="flex w-full items-start justify-between gap-3 rounded-xl px-3 py-2 text-start hover:bg-mint/10">
                <span className="min-w-0">
                  <span className="block truncate text-[12px] font-extrabold text-navy-deep" dir="ltr">{m.name}</span>
                  <span className="block truncate text-[10.5px] font-bold text-mist" dir="ltr">{m.id}</span>
                </span>
                <span className="shrink-0 text-[10px] font-bold text-mist">{price(m) ?? ""}</span>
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
      {!disabled && nq && hits.length === 0 && !manual && !models.isPending && (
        <p className="text-[10.5px] font-bold text-mist">{list.length ? "مدلی با این نام پیدا نشد." : "فهرست مدل‌ها در دسترس نیست؛ شناسه را کامل بنویسید، مثلاً openai/gpt-4o."}</p>
      )}
      <p className="text-[10.5px] font-bold leading-5 text-mist">
        هر مدل جدا و با وب‌سرچ جست‌وجو می‌کند و هزینه‌ی خودش را دارد؛ مدلی که منبع وب نیاورد رد می‌شود. تا {faNum(MAX)} مدل.
      </p>
    </div>
  );
}
