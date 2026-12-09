import { useEffect, useMemo, useRef, useState } from "react";
import { Cpu, Loader2, Plus, RefreshCw, Sparkles, X } from "lucide-react";
import { ModelPicker, suggestedForPrep } from "./ModelPicker";
import {
  DISCOVERY_MAX_QUERIES,
  classifyQueryDimension,
  dimensionLabelFa,
  isNearDuplicatePhrase,
} from "@triboon/shared";

export interface PhrasesCtl {
  /** پیام خطا/ناموفق بودن آخرین append_one (برای toast) */
  appendOneError?: string | null;
  text: string;
  setText: (t: string) => void;
  model: string | null;
  defaultModel: string | null;
  setModel: (m: string | null) => void;
  suggestReplace: () => void;
  suggestComplement: () => void;
  /** یک عبارت تازه با AI (برای دکمهٔ افزودن) */
  suggestAppendOne?: (existing: string[]) => Promise<string | null>;
  suggesting: boolean;
  suggestingAppend?: boolean;
  usedModel: string | null;
  vagueReason: string | null;
  queryUsage?: { total: number; torob: number; emalls: number; google: number; reach: number; ai: number } | null;
}

const faCount = (n: number) => String(n).replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]);
const MAX_PHRASES = DISCOVERY_MAX_QUERIES;

const dimClass: Record<string, string> = {
  product: "bg-navy/8 text-navy-deep",
  manufacturer: "bg-growth/12 text-growth-deep",
  wholesale: "bg-gold/12 text-gold-deep",
  organizational: "bg-vio/12 text-vio",
  service: "bg-mint/12 text-mint-deep",
  supplier: "bg-rose-soft/12 text-rose-deep",
  general: "bg-surface text-mist",
};

export function PhraseEditor({ ctl, autoFocus = false }: { ctl: PhrasesCtl; autoFocus?: boolean }) {
  const [modelOpen, setModelOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const shown = ctl.model ?? ctl.defaultModel;
  const boxes = ctl.text.split("\n");
  const lines = useMemo(() => boxes.map((l) => l.trim()).filter(Boolean), [boxes]);
  const dupIdx = useMemo(() => {
    const set = new Set<number>();
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i].trim();
      if (!a) continue;
      for (let j = i + 1; j < boxes.length; j++) {
        const b = boxes[j].trim();
        if (b && isNearDuplicatePhrase(a, b)) { set.add(i); set.add(j); }
      }
    }
    return set;
  }, [boxes]);
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const [focusAt, setFocusAt] = useState<number | null>(null);
  useEffect(() => { if (focusAt !== null) { refs.current[focusAt]?.focus(); setFocusAt(null); } }, [focusAt, boxes.length]);

  const write = (next: string[]) => ctl.setText(next.join("\n"));
  const edit = (i: number, v: string) => write(boxes.map((b, j) => (j === i ? v : b)));
  const addEmpty = (at: number) => { if (boxes.length >= MAX_PHRASES) return; const next = [...boxes]; next.splice(at, 0, ""); write(next); setFocusAt(at); };
  const addWithAi = async (at: number) => {
    if (boxes.length >= MAX_PHRASES || ctl.suggestingAppend) return;
    const existing = boxes.map((b) => b.trim()).filter(Boolean);
    if (!ctl.suggestAppendOne) { addEmpty(at); return; }
    const phrase = await ctl.suggestAppendOne(existing);
    if (!phrase?.trim()) return;
    const trimmed = boxes.map((b) => b.trim());
    const next = trimmed.every(Boolean) ? [...trimmed, phrase] : [...existing, phrase];
    write(next.slice(0, MAX_PHRASES));
    setFocusAt(Math.min(next.length - 1, at));
  };
  const remove = (i: number) => { const next = boxes.filter((_, j) => j !== i); write(next.length ? next : [""]); setFocusAt(Math.max(0, i - 1)); };
  const paste = (i: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const parts = e.clipboardData.getData("text").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    if (parts.length < 2) return;
    e.preventDefault();
    const next = [...boxes.slice(0, i), ...parts, ...boxes.slice(i + 1)].slice(0, MAX_PHRASES);
    write(next);
    setFocusAt(Math.min(next.length - 1, i + parts.length - 1));
  };

  const u = ctl.queryUsage;
  const usageHint = u && u.total > 0 ? (
    <span className="text-[10px] font-bold text-mist leading-5">
      در این اجرا تقریباً: ترب/ایمالز {faCount(u.torob)} · گوگل {faCount(u.google)} · Exa {faCount(u.reach)} · AI {faCount(u.ai)} از {faCount(u.total)} عبارت
    </span>
  ) : lines.length > 8 ? (
    <span className="text-gold-deep text-[10px] font-bold">جست‌وجوی AI تا ۸ عبارت منتخب (نه لزوماً اول فهرست)</span>
  ) : null;
  const manyPhrases = lines.length > 18;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="phrase-0" className="text-[12px] font-black text-navy-deep">عبارت‌های کشف تأمین‌کننده</label>
        <span className="text-[10.5px] font-bold text-mist">حداکثر {faCount(MAX_PHRASES)} · {faCount(lines.length)} عبارت</span>
        <span className="ms-auto flex flex-wrap items-center justify-end gap-1.5">
          <button type="button" onClick={ctl.suggestComplement} disabled={ctl.suggesting || lines.length >= MAX_PHRASES}
            className="btn-ghost px-2.5 py-1 text-[10.5px] disabled:opacity-50" title="عبارات جدید به انتها اضافه می‌شود؛ ویرایش‌های شما حفظ می‌ماند">
            {ctl.suggesting ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
            پیشنهاد تکمیلی
          </button>
          <button type="button" onClick={() => setReplaceOpen((o) => !o)} disabled={ctl.suggesting}
            className="btn-ghost px-2.5 py-1 text-[10.5px] disabled:opacity-50" title="جایگزینی کل فهرست">
            <RefreshCw size={12} /> پیشنهاد از نو
          </button>
          <button type="button" onClick={() => setModelOpen((o) => !o)} aria-expanded={modelOpen}
            className={`btn-ghost grid size-[26.5px] place-items-center !p-0 ${ctl.model ? "!border-vio/50 text-vio" : ""}`} title="مدل ساخت عبارت">
            <Cpu size={13} />
          </button>
        </span>
      </div>

      {replaceOpen && (
        <div className="rounded-xl border border-rose-soft/30 bg-rose-soft/8 px-3 py-2.5 text-[10.5px] font-bold leading-5 text-rose-deep">
          پیشنهاد از نو کل عبارت‌های فعلی را با خروجی مدل عوض می‌کند.
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => { setReplaceOpen(false); ctl.suggestReplace(); }} disabled={ctl.suggesting} className="btn-triboon px-3 py-1 text-[11px]">تأیید و جایگزینی</button>
            <button type="button" onClick={() => setReplaceOpen(false)} className="btn-ghost px-3 py-1 text-[11px]">انصراف</button>
          </div>
        </div>
      )}

      {modelOpen && (
        <div className="space-y-2 rounded-xl border border-vio/20 bg-vio/5 p-3">
          <p className="text-[10.5px] font-bold leading-5 text-mist">مدل مرحلهٔ آماده‌سازی: ساخت عبارت برای کشف تأمین‌کننده (بدون وب‌سرچ؛ یک مدل ارزان کافی است).</p>
          <ModelPicker single removable={!!ctl.model} suggest={suggestedForPrep} value={shown ? [shown] : []} onChange={(v) => { ctl.setModel(v[0] ?? null); if (v.length) setModelOpen(false); }} />
          {ctl.model && ctl.model !== ctl.defaultModel && (
            <button type="button" onClick={() => { ctl.setModel(null); setModelOpen(false); }} className="text-[11px] font-black text-mist underline">برگرد به مدل پیش‌فرض سیستم</button>
          )}
        </div>
      )}

      <ul className="max-h-[min(52vh,420px)] space-y-1.5 overflow-y-auto scroll-thin pe-0.5" aria-label="عبارت‌های جست‌وجو">
        {boxes.map((b, i) => {
          const trimmed = b.trim();
          const dim = trimmed ? classifyQueryDimension(trimmed) : null;
          const warn = trimmed && dupIdx.has(i);
          return (
            <li key={i} className="flex items-start gap-1.5">
              <span className="grid w-5 shrink-0 place-items-center pt-2 text-[10px] font-black text-mist" aria-hidden>{i + 1}</span>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <input id={i === 0 ? "phrase-0" : undefined} ref={(el) => { refs.current[i] = el; }} autoFocus={autoFocus && i === 0} value={b} maxLength={120}
                    onChange={(e) => edit(i, e.target.value)} onPaste={(e) => paste(i, e)} aria-label={`عبارت ${i + 1}`}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") { e.preventDefault(); if (b.trim()) void addWithAi(i + 1); }
                      else if (e.key === "Backspace" && !b && boxes.length > 1) { e.preventDefault(); remove(i); }
                    }}
                    className={`field min-w-0 flex-1 py-2! text-[12px] ${warn ? "!border-gold/50" : ""}`}
                    placeholder={i === 0 ? "مثلاً: میز اداری" : "بعد تأمین‌کننده، عمده، خدمات…"} />
                  {dim && (
                    <span className={`hidden shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-extrabold sm:inline ${dimClass[dim] ?? dimClass.general}`}>
                      {dimensionLabelFa[dim]}
                    </span>
                  )}
                </div>
                {warn && <p className="text-[9.5px] font-bold text-gold-deep">شبیه عبارت دیگری در فهرست — در صورت تمایل ویرایش کنید.</p>}
                {dim && <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-extrabold sm:hidden ${dimClass[dim] ?? dimClass.general}`}>{dimensionLabelFa[dim]}</span>}
              </div>
              <button type="button" onClick={() => remove(i)} disabled={boxes.length === 1 && !b} aria-label={`حذف عبارت ${i + 1}`}
                className="mt-1 grid size-8 shrink-0 place-items-center rounded-full text-mist transition hover:bg-rose-soft/15 hover:text-rose-deep disabled:opacity-30"><X size={14} /></button>
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => addEmpty(boxes.length)} disabled={boxes.length >= MAX_PHRASES || ctl.suggestingAppend}
          className="btn-ghost px-3 py-1.5 text-[11px] disabled:opacity-50">
          <Plus size={12} /> افزودن دستی
        </button>
        <button type="button" onClick={() => void addWithAi(boxes.length)} disabled={boxes.length >= MAX_PHRASES || ctl.suggestingAppend || ctl.suggesting}
          className="btn-ghost px-3 py-1.5 text-[11px] disabled:opacity-50">
          {ctl.suggestingAppend ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
          افزودن با AI
        </button>
      </div>

      <div className="flex flex-col gap-1 text-[10.5px] font-bold text-mist">
        {ctl.usedModel && <span>آخرین پیشنهاد با مدل <span dir="ltr" className="font-extrabold text-navy">{ctl.usedModel}</span></span>}
        {usageHint}
        {manyPhrases && <span className="text-gold-deep">بیش از {faCount(18)} عبارت: جست‌وجوی گوگل/وب برای هر عبارت زمان‌بر است؛ برای کشف سریع‌تر ۱۰ تا ۱۵ عبارت متنوع کافی است.</span>}
        {!lines.length && <span>خالی بماند، در اولین آماده‌سازی از نیاز ساخته می‌شود (پیش‌فرض سیستم).</span>}
      </div>
      {ctl.vagueReason !== null && (
        <p className="rounded-xl bg-gold/12 px-3 py-2 text-[11px] font-bold leading-5 text-gold-deep">
          این نیاز برای جست‌وجو مبهم است{ctl.vagueReason ? `: ${ctl.vagueReason}` : ""}. عبارت دقیق‌تر بنویسید.
        </p>
      )}
    </div>
  );
}