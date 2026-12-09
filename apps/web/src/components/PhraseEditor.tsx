import { useEffect, useMemo, useRef, useState } from "react";
import { Cpu, Loader2, MoreHorizontal, Plus, RefreshCw, Sparkles, X } from "lucide-react";
import { ModelPicker, suggestedForPrep } from "./ModelPicker";
import {
  DISCOVERY_MAX_QUERIES,
  classifyQueryDimension,
  faNum,
  isNearDuplicatePhrase,
} from "@triboon/shared";

export interface PhrasesCtl {
  appendOneError?: string | null;
  text: string;
  setText: (t: string) => void;
  model: string | null;
  defaultModel: string | null;
  setModel: (m: string | null) => void;
  suggestReplace: () => void;
  suggestComplement: () => void;
  suggestAppendOne?: (existing: string[]) => Promise<string | null>;
  suggesting: boolean;
  suggestingComplement?: boolean;
  suggestingAppend?: boolean;
  suggestingReplace?: boolean;
  usedModel: string | null;
  vagueReason: string | null;
  queryUsage?: { total: number; torob: number; emalls: number; google: number; reach: number; ai: number } | null;
}

const MAX_PHRASES = DISCOVERY_MAX_QUERIES;

const dimClass: Record<string, string> = {
  manufacturer: "bg-growth/12 text-growth-deep",
  wholesale: "bg-gold/12 text-gold-deep",
  organizational: "bg-vio/12 text-vio",
  service: "bg-mint/12 text-mint-deep",
  supplier: "bg-rose-soft/12 text-rose-deep",
};

export function PhraseEditor({
  ctl,
  autoFocus = false,
  queryAi,
}: {
  ctl: PhrasesCtl;
  autoFocus?: boolean;
  queryAi?: { state: "idle" | "enriching" | "ok" | "error"; detail?: string | null };
}) {
  const [modelOpen, setModelOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [aiKind, setAiKind] = useState<"complement" | "append_one">("complement");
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
  const aiBusy = !!(ctl.suggestingComplement || ctl.suggestingAppend || queryAi?.state === "enriching");
  const manyPhrases = lines.length > 18;

  const runAiSuggest = () => {
    if (aiKind === "complement") {
      if (lines.length >= MAX_PHRASES || ctl.suggesting) return;
      ctl.suggestComplement();
      return;
    }
    void addWithAi(boxes.length);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <label htmlFor="phrase-0" className="text-[11.5px] font-black text-navy-deep">عبارت‌های جست‌وجو</label>
        <span className="text-[10px] font-bold text-mist">{faNum(lines.length)} / {faNum(MAX_PHRASES)}</span>
        <span className="ms-auto flex flex-wrap items-center justify-end gap-1">
          <button type="button" onClick={() => addEmpty(boxes.length)} disabled={boxes.length >= MAX_PHRASES}
            className="btn-ghost px-2 py-1 text-[10.5px]" title="افزودن ردیف خالی">
            <Plus size={12} /> دستی
          </button>
          <div className="relative">
            <button type="button" onClick={() => setMenuOpen((o) => !o)} aria-expanded={menuOpen} aria-label="اقدامات بیشتر"
              className="btn-ghost grid size-[26px] place-items-center !p-0">
              <MoreHorizontal size={14} />
            </button>
            {menuOpen && (
              <ul className="absolute end-0 top-full z-20 mt-1 min-w-[11rem] rounded-xl border border-navy/12 bg-surface py-1 shadow-lg">
                <li>
                  <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-start text-[11px] font-extrabold text-navy hover:bg-surface/80 disabled:opacity-50"
                    disabled={ctl.suggesting} onClick={() => { setMenuOpen(false); setReplaceOpen(true); }}>
                    <RefreshCw size={12} /> تولید مجدد کل عبارت‌ها…
                  </button>
                </li>
                <li>
                  <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-start text-[11px] font-extrabold text-navy hover:bg-surface/80"
                    onClick={() => { setMenuOpen(false); setModelOpen(true); }}>
                    <Cpu size={12} /> مدل ساخت عبارت
                  </button>
                </li>
              </ul>
            )}
          </div>
        </span>
      </div>

      <div className="flex flex-wrap items-stretch gap-1 rounded-xl border border-navy/12 bg-surface/40 p-0.5" role="group" aria-label="پیشنهاد با هوش مصنوعی">
        <div className="flex shrink-0 rounded-lg bg-panel/80 p-0.5">
          <button type="button" aria-pressed={aiKind === "complement"} onClick={() => setAiKind("complement")}
            className={`rounded-md px-2 py-1.5 text-[10px] font-extrabold ${aiKind === "complement" ? "bg-navy-deep text-ink" : "text-mist hover:text-navy"}`}>
            تکمیل فهرست
          </button>
          <button type="button" aria-pressed={aiKind === "append_one"} onClick={() => setAiKind("append_one")}
            className={`rounded-md px-2 py-1.5 text-[10px] font-extrabold ${aiKind === "append_one" ? "bg-navy-deep text-ink" : "text-mist hover:text-navy"}`}>
            یک عبارت
          </button>
        </div>
        <button type="button" onClick={runAiSuggest}
          disabled={ctl.suggesting || (aiKind === "complement" && lines.length >= MAX_PHRASES) || (aiKind === "append_one" && (boxes.length >= MAX_PHRASES || ctl.suggestingAppend))}
          className="btn-ghost min-h-8 flex-1 px-3 py-1.5 text-[10.5px] disabled:opacity-50">
          {aiBusy ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
          {aiKind === "complement" ? "پیشنهاد تکمیلی" : "ساخت عبارت با AI"}
        </button>
      </div>
      {ctl.appendOneError && aiKind === "append_one" && (
        <p className="text-[10px] font-bold text-gold-deep">{ctl.appendOneError}</p>
      )}

      {replaceOpen && (
        <div className="rounded-lg border border-rose-soft/30 bg-rose-soft/8 px-3 py-2 text-[10.5px] font-bold leading-5 text-rose-deep">
          کل فهرست با پیشنهاد مدل جایگزین می‌شود؛ عبارت‌های ویرایش‌شده از بین می‌روند.
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => { setReplaceOpen(false); ctl.suggestReplace(); }} disabled={ctl.suggesting} className="btn-triboon px-3 py-1 text-[11px]">تأیید جایگزینی</button>
            <button type="button" onClick={() => setReplaceOpen(false)} className="btn-ghost px-3 py-1 text-[11px]">انصراف</button>
          </div>
        </div>
      )}

      {modelOpen && (
        <div className="space-y-2 rounded-lg border border-vio/20 bg-vio/5 p-2.5">
          <p className="text-[10px] font-bold leading-5 text-mist">مدل مرحلهٔ آماده‌سازی (بدون وب‌سرچ)</p>
          <ModelPicker single removable={!!ctl.model} suggest={suggestedForPrep} value={shown ? [shown] : []} onChange={(v) => { ctl.setModel(v[0] ?? null); if (v.length) setModelOpen(false); }} />
          {ctl.model && ctl.model !== ctl.defaultModel && (
            <button type="button" onClick={() => { ctl.setModel(null); setModelOpen(false); }} className="text-[10.5px] font-black text-mist underline">پیش‌فرض سیستم</button>
          )}
        </div>
      )}

      <ul className="max-h-[min(48vh,380px)] space-y-1 overflow-y-auto scroll-thin pe-0.5" aria-label="عبارت‌های جست‌وجو">
        {boxes.map((b, i) => {
          const trimmed = b.trim();
          const dim = trimmed ? classifyQueryDimension(trimmed) : null;
          const showDim = dim && dim !== "product" && dim !== "general";
          const warn = trimmed && dupIdx.has(i);
          return (
            <li key={i} className="flex items-center gap-1">
              <span className="w-4 shrink-0 text-center text-[9px] font-black text-mist/80" aria-hidden>{i + 1}</span>
              <input id={i === 0 ? "phrase-0" : undefined} ref={(el) => { refs.current[i] = el; }} autoFocus={autoFocus && i === 0} value={b} maxLength={120}
                onChange={(e) => edit(i, e.target.value)} onPaste={(e) => paste(i, e)} aria-label={`عبارت ${i + 1}`}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { e.preventDefault(); if (b.trim()) void addWithAi(i + 1); }
                  else if (e.key === "Backspace" && !b && boxes.length > 1) { e.preventDefault(); remove(i); }
                }}
                className={`field field-phrase min-w-0 flex-1 py-1.5! text-[11.5px] ${warn ? "!border-gold/50 !shadow-none" : ""}`}
                placeholder={i === 0 ? "مثلاً: مک‌بوک / MacBook" : "عمده، واردات، B2B…"} />
              {showDim && (
                <span className={`hidden shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-extrabold sm:inline ${dimClass[dim] ?? ""}`} title={dim}>
                  {dim === "wholesale" ? "عمده" : dim === "organizational" ? "سازمانی" : dim === "manufacturer" ? "تولید" : dim === "supplier" ? "تأمین" : dim}
                </span>
              )}
              <button type="button" onClick={() => remove(i)} disabled={boxes.length === 1 && !b} aria-label={`حذف عبارت ${i + 1}`}
                className="grid size-7 shrink-0 place-items-center rounded-full text-mist transition hover:bg-rose-soft/15 hover:text-rose-deep disabled:opacity-30"><X size={13} /></button>
            </li>
          );
        })}
      </ul>

      {(ctl.usedModel || u || manyPhrases || !lines.length) && (
        <details className="rounded-lg border border-navy/10 bg-surface/30 px-2.5 py-1.5 text-[10px] font-bold text-mist">
          <summary className="cursor-pointer list-none text-[10.5px] font-extrabold text-navy/80">جزئیات فنی (مدل و منابع جست‌وجو)</summary>
          <div className="mt-1.5 space-y-1 leading-5">
            {ctl.usedModel && <p>آخرین پیشنهاد AI: <span dir="ltr" className="text-navy">{ctl.usedModel}</span></p>}
            {u && u.total > 0 && (
              <p>
                برآورد منابع برای {faNum(u.total)} عبارت در فهرست: گوگل {faNum(u.google)} · جست‌وجوی وب AI {faNum(u.ai)}
                {(u.torob > 0 || u.emalls > 0) && <> · ترب/ایمالز {faNum(u.torob)}</>}
                {u.reach > 0 && <> · Exa {faNum(u.reach)}</>}
              </p>
            )}
            {manyPhrases && <p className="text-gold-deep">بیش از ۱۸ عبارت: جست‌وجوی وب زمان‌برتر می‌شود.</p>}
            {!lines.length && <p>خالی بماند، در آماده‌سازی از نیاز ساخته می‌شود.</p>}
            <p className="text-[9.5px] font-bold text-mist/90">با «ادامه به تأیید هزینه» فهرست ذخیره و برآورد هزینه ثابت می‌شود.</p>
          </div>
        </details>
      )}
      {ctl.vagueReason !== null && (
        <p className="rounded-lg bg-gold/12 px-3 py-1.5 text-[10.5px] font-bold leading-5 text-gold-deep">
          نیاز مبهم است{ctl.vagueReason ? `: ${ctl.vagueReason}` : ""}.
        </p>
      )}
    </div>
  );
}