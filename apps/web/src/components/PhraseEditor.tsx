import { useEffect, useMemo, useRef, useState } from "react";
import { Cpu, Loader2, MoreHorizontal, Plus, RefreshCw, Sparkles, X } from "lucide-react";
import { ModelPicker, suggestedForPrep } from "./ModelPicker";
import {
  DISCOVERY_MAX_QUERIES,
  classifyQueryDimension,
  faNum,
  isNearDuplicatePhrase,
  squashKey,
} from "@triboon/shared";

export type AppendOneResult = { phrase: string | null; reason?: string | null; reasonDetail?: string | null };

export interface PhrasesCtl {
  text: string;
  setText: (t: string) => void;
  model: string | null;
  defaultModel: string | null;
  setModel: (m: string | null) => void;
  suggestReplace: () => void;
  suggestComplement?: () => void;
  suggestAppendOne?: (existing: string[]) => Promise<AppendOneResult>;
  suggestingReplace?: boolean;
  complementBusy?: boolean;
  usedModel: string | null;
  lastAiErrorDetail?: string | null;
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

type PendingRow =
  | { kind: "loading" }
  | { kind: "error"; message: string; detail?: string | null };

export function PhraseEditor({ ctl, autoFocus = false }: { ctl: PhrasesCtl; autoFocus?: boolean }) {
  const [modelOpen, setModelOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [pendingRow, setPendingRow] = useState<PendingRow | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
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
  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: PointerEvent) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      setMenuOpen(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menuOpen]);

  const write = (next: string[]) => ctl.setText(next.join("\n"));
  const edit = (i: number, v: string) => write(boxes.map((b, j) => (j === i ? v : b)));
  const addEmpty = () => {
    if (boxes.length >= MAX_PHRASES || pendingRow) return;
    const trimmed = boxes.map((b) => b.trim());
    const next = trimmed.every(Boolean) ? [...trimmed, ""] : [...boxes, ""];
    write(next.slice(0, MAX_PHRASES));
    setFocusAt(next.length - 1);
  };
  const appendPhrase = (phrase: string) => {
    const p = phrase.trim();
    if (!p) return;
    const trimmed = boxes.map((b) => b.trim()).filter(Boolean);
    if (trimmed.some((x) => squashKey(x) === squashKey(p))) return;
    const next = [...trimmed, p].slice(0, MAX_PHRASES);
    write(next);
    setFocusAt(next.length - 1);
  };
  const buildWithAi = async () => {
    if (pendingRow?.kind === "loading" || lines.length >= MAX_PHRASES) return;
    if (!ctl.suggestAppendOne) { addEmpty(); return; }
    const existing = boxes.map((b) => b.trim()).filter(Boolean);
    setPendingRow({ kind: "loading" });
    try {
      const r = await ctl.suggestAppendOne(existing);
      if (r.phrase?.trim()) {
        appendPhrase(r.phrase);
        setPendingRow(null);
        return;
      }
      setPendingRow({
        kind: "error",
        message: r.reason ?? "ساخت عبارت انجام نشد.",
        detail: r.reasonDetail ?? ctl.lastAiErrorDetail,
      });
    } catch {
      setPendingRow({
        kind: "error",
        message: "ارتباط با سرور برقرار نشد.",
        detail: ctl.lastAiErrorDetail,
      });
    }
  };
  const retryPending = () => { setPendingRow(null); void buildWithAi(); };
  const manualFromPending = () => {
    setPendingRow(null);
    addEmpty();
  };
  const remove = (i: number) => {
    const next = boxes.filter((_, j) => j !== i);
    write(next.length ? next : [""]);
    setFocusAt(Math.max(0, i - 1));
  };
  const paste = (i: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const parts = e.clipboardData.getData("text").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    if (parts.length < 2) return;
    e.preventDefault();
    const next = [...boxes.slice(0, i), ...parts, ...boxes.slice(i + 1)].slice(0, MAX_PHRASES);
    write(next);
    setFocusAt(Math.min(next.length - 1, i + parts.length - 1));
  };

  const u = ctl.queryUsage;
  const manyPhrases = lines.length > 18;
  const listCount = lines.length + (pendingRow ? 1 : 0);

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor="phrase-0" className="text-[11.5px] font-black text-navy-deep">عبارت‌های جست‌وجو</label>
        <span className="text-[10px] font-bold text-mist">{faNum(lines.length)} / {faNum(MAX_PHRASES)}</span>
      </div>

      <ul className="max-h-[min(50vh,400px)] space-y-1 overflow-y-auto scroll-thin pe-0.5" aria-label="عبارت‌های جست‌وجو">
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
                  if (e.key === "Backspace" && !b && boxes.length > 1) { e.preventDefault(); remove(i); }
                }}
                className={`field field-phrase min-w-0 flex-1 py-1.5! text-[11.5px] ${warn ? "!border-gold/50 !shadow-none" : ""}`}
                placeholder={i === 0 ? "مثلاً: مک‌بوک / MacBook" : "عمده، واردات، B2B…"} />
              {showDim && (
                <span className={`hidden shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-extrabold sm:inline ${dimClass[dim] ?? ""}`}>
                  {dim === "wholesale" ? "عمده" : dim === "organizational" ? "سازمانی" : dim === "manufacturer" ? "تولید" : dim === "supplier" ? "تأمین" : dim}
                </span>
              )}
              <button type="button" onClick={() => remove(i)} disabled={boxes.length === 1 && !b} aria-label={`حذف عبارت ${i + 1}`}
                className="grid size-7 shrink-0 place-items-center rounded-full text-mist transition hover:bg-rose-soft/15 hover:text-rose-deep disabled:opacity-30"><X size={13} /></button>
            </li>
          );
        })}
        {pendingRow?.kind === "loading" && (
          <li className="flex items-center gap-2 rounded-xl border border-vio/25 bg-vio/8 px-2 py-2">
            <Loader2 size={14} className="animate-spin shrink-0 text-vio" />
            <span className="text-[11px] font-bold text-navy">در حال ساخت عبارت با AI…</span>
          </li>
        )}
        {pendingRow?.kind === "error" && (
          <li className="rounded-xl border border-gold/30 bg-gold/8 px-2.5 py-2">
            <p className="text-[11px] font-bold leading-5 text-gold-deep">{pendingRow.message}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={retryPending} className="btn-ghost px-2 py-1 text-[10.5px]">تلاش دوباره</button>
              <button type="button" onClick={manualFromPending} className="btn-ghost px-2 py-1 text-[10.5px]">افزودن دستی</button>
            </div>
            {pendingRow.detail && (
              <details className="mt-1.5 text-[10px] font-bold text-mist">
                <summary className="cursor-pointer list-none text-gold-deep/90">جزئیات فنی</summary>
                <p className="mt-1 break-words font-mono text-[9.5px]" dir="ltr">{pendingRow.detail}</p>
              </details>
            )}
          </li>
        )}
      </ul>

      <div className="flex flex-wrap items-center gap-2 border-t border-navy/8 pt-2">
        <button type="button" onClick={addEmpty} disabled={lines.length >= MAX_PHRASES || !!pendingRow}
          className="btn-ghost px-3 py-1.5 text-[11px] disabled:opacity-50">
          <Plus size={13} /> افزودن دستی
        </button>
        <button type="button" onClick={() => void buildWithAi()}
          disabled={lines.length >= MAX_PHRASES || pendingRow?.kind === "loading"}
          className="btn-ghost px-3 py-1.5 text-[11px] disabled:opacity-50">
          <Sparkles size={13} /> ساخت با AI
        </button>
        {ctl.complementBusy && (
          <span className="flex items-center gap-1 text-[10px] font-bold text-mist">
            <Loader2 size={11} className="animate-spin" /> تکمیل فهرست…
          </span>
        )}
        <div ref={menuRef} className="relative ms-auto">
          <button type="button" onClick={() => setMenuOpen((o) => !o)} aria-expanded={menuOpen} aria-label="اقدامات بیشتر"
            className="btn-ghost grid size-8 place-items-center !p-0">
            <MoreHorizontal size={15} />
          </button>
          {menuOpen && (
            <ul className="absolute end-0 bottom-full z-30 mb-1 min-w-[12.5rem] rounded-xl border border-navy/12 bg-panel py-1 shadow-lg">
              {ctl.suggestComplement && (
                <li>
                  <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-start text-[11px] font-extrabold text-navy hover:bg-surface/80 disabled:opacity-50"
                    disabled={ctl.complementBusy || lines.length >= MAX_PHRASES}
                    onClick={() => { setMenuOpen(false); ctl.suggestComplement?.(); }}>
                    <Sparkles size={12} /> تکمیل هوشمند فهرست
                  </button>
                </li>
              )}
              <li>
                <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-start text-[11px] font-extrabold text-navy hover:bg-surface/80 disabled:opacity-50"
                  disabled={ctl.suggestingReplace}
                  onClick={() => { setMenuOpen(false); setReplaceOpen(true); }}>
                  <RefreshCw size={12} /> تولید مجدد کل فهرست…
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
      </div>

      {replaceOpen && (
        <div className="rounded-lg border border-rose-soft/30 bg-rose-soft/8 px-3 py-2 text-[10.5px] font-bold leading-5 text-rose-deep">
          کل فهرست با پیشنهاد مدل جایگزین می‌شود؛ عبارت‌های ویرایش‌شده از بین می‌روند.
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => { setReplaceOpen(false); ctl.suggestReplace(); }} disabled={ctl.suggestingReplace} className="btn-triboon px-3 py-1 text-[11px]">تأیید جایگزینی</button>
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

      <details className="rounded-lg border border-navy/10 bg-surface/30 px-2.5 py-1.5 text-[10px] font-bold text-mist">
        <summary className="cursor-pointer list-none text-[10.5px] font-extrabold text-navy/80">جزئیات فنی</summary>
        <div className="mt-1.5 space-y-1 leading-5">
          <p>تعداد در فهرست: {faNum(listCount)}{pendingRow ? " (شامل ردیف AI)" : ""}</p>
          {ctl.usedModel && <p>آخرین مدل AI: <span dir="ltr" className="text-navy">{ctl.usedModel}</span></p>}
          {u && u.total > 0 && (
            <p>
              برآورد منابع جست‌وجو: گوگل {faNum(u.google)} · وب AI {faNum(u.ai)}
              {(u.torob > 0 || u.emalls > 0) && <> · ترب/ایمالز {faNum(u.torob)}</>}
              {u.reach > 0 && <> · Exa {faNum(u.reach)}</>}
            </p>
          )}
          {ctl.lastAiErrorDetail && (
            <p className="break-words font-mono text-[9.5px]" dir="ltr">{ctl.lastAiErrorDetail}</p>
          )}
          {manyPhrases && <p className="text-gold-deep">بیش از ۱۸ عبارت: جست‌وجوی وب زمان‌برتر می‌شود.</p>}
          {!lines.length && <p>خالی بماند، در آماده‌سازی از نیاز ساخته می‌شود.</p>}
          <p className="text-[9.5px] text-mist/90">«ساخت با AI» همیشه یک عبارت جدید به انتهای فهرست اضافه می‌کند.</p>
        </div>
      </details>

      {ctl.vagueReason !== null && (
        <p className="rounded-lg bg-gold/12 px-3 py-1.5 text-[10.5px] font-bold leading-5 text-gold-deep">
          نیاز مبهم است{ctl.vagueReason ? `: ${ctl.vagueReason}` : ""}.
        </p>
      )}
    </div>
  );
}