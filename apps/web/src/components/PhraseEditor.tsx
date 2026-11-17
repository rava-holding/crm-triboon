import { useEffect, useRef, useState } from "react";
import { Cpu, Loader2, Plus, Sparkles, X } from "lucide-react";
import { ModelPicker, suggestedForPrep } from "./ModelPicker";

/** وضعیت و کارهای ویرایش عبارت‌های جست‌وجو؛ والد (WebDiscovery) نگهشان می‌دارد تا مودال هزینه و ویرایشگر صفحه یکی باشند. */
export interface PhrasesCtl {
  text: string; setText: (t: string) => void;
  /** مدل انتخاب‌شدهٔ کاربر و پیش‌فرض سیستم برای ساخت عبارت‌ها */
  model: string | null; defaultModel: string | null; setModel: (m: string | null) => void;
  suggest: () => void; suggesting: boolean;
  /** مدلی که آخرین پیشنهاد را ساخت؛ و دلیل مبهم‌بودن اگر نیاز مبهم است */
  usedModel: string | null; vagueReason: string | null; /* null = مبهم نیست، "" = مبهم بدون دلیل */
}

/** هم‌سقف سرور (MAX_QUERIES)؛ هر عبارت یک اعتبار جست‌وجوی وب مصرف می‌کند. */
export const MAX_PHRASES = 12;
const faCount = (n: number) => String(n).replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]);

/**
 * ویرایش عبارت‌های جست‌وجوی کشف: کادر (هر خط یک عبارت)، «پیشنهاد با هوش مصنوعی» و انتخاب مدل ساخت عبارت‌ها.
 * هم مرحلهٔ دوم مودال کشف است و هم ویرایشگر مستقل صفحه.
 */
export function PhraseEditor({ ctl, autoFocus = false }: { ctl: PhrasesCtl; autoFocus?: boolean }) {
  const [modelOpen, setModelOpen] = useState(false);
  const shown = ctl.model ?? ctl.defaultModel;
  const lines = ctl.text.split("\n").map((l) => l.trim()).filter(Boolean);
  // هر عبارت یک باکس؛ وضعیت همان رشتهٔ چندخطی است (خط خالی = باکس خالی)
  const boxes = ctl.text.split("\n");
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const [focusAt, setFocusAt] = useState<number | null>(null);
  useEffect(() => { if (focusAt !== null) { refs.current[focusAt]?.focus(); setFocusAt(null); } }, [focusAt, boxes.length]);
  const write = (next: string[]) => ctl.setText(next.join("\n"));
  const edit = (i: number, v: string) => write(boxes.map((b, j) => (j === i ? v : b)));
  const add = (at: number) => { if (boxes.length >= MAX_PHRASES) return; const next = [...boxes]; next.splice(at, 0, ""); write(next); setFocusAt(at); };
  const remove = (i: number) => { const next = boxes.filter((_, j) => j !== i); write(next.length ? next : [""]); setFocusAt(Math.max(0, i - 1)); };
  const paste = (i: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const parts = e.clipboardData.getData("text").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    if (parts.length < 2) return;
    e.preventDefault();
    const next = [...boxes.slice(0, i), ...parts, ...boxes.slice(i + 1)].slice(0, MAX_PHRASES);
    write(next); setFocusAt(Math.min(next.length - 1, i + parts.length - 1));
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="phrase-0" className="text-[12px] font-black text-navy-deep">عبارت‌های جست‌وجو</label>
        <span className="text-[10.5px] font-bold text-mist">هر عبارت یک باکس، حداکثر {MAX_PHRASES} تا</span>
        <span className="ms-auto flex items-center gap-1.5">
          <button type="button" onClick={ctl.suggest} disabled={ctl.suggesting} className="btn-ghost px-3 py-1 text-[11px] disabled:opacity-60">
            {ctl.suggesting ? <><Loader2 size={12} className="animate-spin" /> در حال ساخت…</> : <><Sparkles size={12} /> پیشنهاد با هوش مصنوعی</>}
          </button>
          <button type="button" onClick={() => setModelOpen((o) => !o)} aria-expanded={modelOpen} aria-label={`مدل ساخت عبارت‌ها: ${shown ?? "پیش‌فرض سیستم"}`} title={`مدل ساخت عبارت‌ها: ${shown ?? "پیش‌فرض سیستم"}`}
            className={`btn-ghost grid size-[26.5px] place-items-center !p-0 ${ctl.model ? "!border-vio/50 text-vio" : ""}`}><Cpu size={13} /></button>
        </span>
      </div>

      {modelOpen && (
        <div className="space-y-2 rounded-xl border border-vio/20 bg-vio/5 p-3">
          <p className="text-[10.5px] font-bold leading-5 text-mist">مدل مرحلهٔ آماده‌سازی: ساخت عبارت‌ها، سوال‌های روشن‌ساز و برآورد آن‌ها. جست‌وجوی فروشگاه و امتیازدهی مدل‌های جدای خودشان را دارند. وب‌سرچ لازم نیست؛ یک مدل ارزان کافی است.</p>
          <ModelPicker single removable={!!ctl.model} suggest={suggestedForPrep} value={shown ? [shown] : []} onChange={(v) => { ctl.setModel(v[0] ?? null); if (v.length) setModelOpen(false); }} />
          {ctl.model && ctl.model !== ctl.defaultModel && <button type="button" onClick={() => { ctl.setModel(null); setModelOpen(false); }} className="text-[11px] font-black text-mist underline">برگرد به مدل پیش‌فرض سیستم</button>}
        </div>
      )}

      <ul className="space-y-2" aria-label="عبارت‌های جست‌وجو">
        {boxes.map((b, i) => (
          <li key={i} className="flex items-center gap-2">
            <input id={`phrase-${i}`} ref={(el) => { refs.current[i] = el; }} autoFocus={autoFocus && i === 0} value={b} maxLength={120}
              onChange={(e) => edit(i, e.target.value)} onPaste={(e) => paste(i, e)} aria-label={`عبارت ${i + 1}`}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); if (b.trim()) add(i + 1); }
                else if (e.key === "Backspace" && !b && boxes.length > 1) { e.preventDefault(); remove(i); }
              }}
              className="field min-w-0 flex-1 text-[12.5px]" placeholder={i === 0 ? "مثلاً: خودکار آبی" : "عبارت دیگر…"} />
            <button type="button" onClick={() => remove(i)} disabled={boxes.length === 1 && !b} aria-label={`حذف عبارت ${i + 1}`} title="حذف"
              className="grid size-8 shrink-0 place-items-center rounded-full text-mist transition hover:bg-rose-soft/15 hover:text-rose-deep disabled:opacity-30"><X size={14} /></button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => add(boxes.length)} disabled={boxes.length >= MAX_PHRASES || !boxes[boxes.length - 1]?.trim()}
        className="btn-ghost px-3 py-1 text-[11px] disabled:opacity-50"><Plus size={12} /> افزودن عبارت</button>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] font-bold text-mist">
        {ctl.usedModel && <span>آخرین پیشنهاد با مدل <span dir="ltr" className="font-extrabold text-navy">{ctl.usedModel}</span> ساخته شد.</span>}
        {lines.length > 0 && <span>{faCount(lines.length)} عبارت</span>}
        {lines.length > 8 && <span className="text-gold-deep">هوش مصنوعی ۸ عبارت اول را می‌خواند؛ گوگل و Exa همه را.</span>}
        {!lines.length && <span>خالی بماند، خودکار از عنوان نیاز ساخته می‌شود.</span>}
      </div>
      {ctl.vagueReason !== null && <p className="rounded-xl bg-gold/12 px-3 py-2 text-[11px] font-bold leading-5 text-gold-deep">این نیاز برای جست‌وجو مبهم است{ctl.vagueReason ? `: ${ctl.vagueReason}` : ""}. عبارت دقیق‌تر بنویسید.</p>}
    </div>
  );
}
