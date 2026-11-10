import { useState } from "react";
import { Cpu, Loader2, Sparkles } from "lucide-react";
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

export const MAX_PHRASES = 4;

/**
 * ویرایش عبارت‌های جست‌وجوی کشف: کادر (هر خط یک عبارت)، «پیشنهاد با هوش مصنوعی» و انتخاب مدل ساخت عبارت‌ها.
 * هم مرحلهٔ دوم مودال کشف است و هم ویرایشگر مستقل صفحه.
 */
export function PhraseEditor({ ctl, autoFocus = false }: { ctl: PhrasesCtl; autoFocus?: boolean }) {
  const [modelOpen, setModelOpen] = useState(false);
  const shown = ctl.model ?? ctl.defaultModel;
  const lines = ctl.text.split("\n").map((l) => l.trim()).filter(Boolean);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="phrases-text" className="text-[12px] font-black text-navy-deep">عبارت‌های جست‌وجو</label>
        <span className="text-[10.5px] font-bold text-mist">هر خط یک عبارت، حداکثر {MAX_PHRASES} تا</span>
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

      <textarea id="phrases-text" rows={5} autoFocus={autoFocus} value={ctl.text} onChange={(e) => ctl.setText(e.target.value)} className="field text-[12.5px] leading-7"
        placeholder={"مثلاً:\nخودکار آبی\nدفتر مشق\nکاغذ A4"} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] font-bold text-mist">
        {ctl.usedModel && <span>آخرین پیشنهاد با مدل <span dir="ltr" className="font-extrabold text-navy">{ctl.usedModel}</span> ساخته شد.</span>}
        {lines.length > MAX_PHRASES && <span className="text-gold-deep">فقط {MAX_PHRASES} عبارت اول استفاده می‌شود.</span>}
        {!lines.length && <span>خالی بماند، خودکار از عنوان نیاز ساخته می‌شود.</span>}
      </div>
      {ctl.vagueReason !== null && <p className="rounded-xl bg-gold/12 px-3 py-2 text-[11px] font-bold leading-5 text-gold-deep">این نیاز برای جست‌وجو مبهم است{ctl.vagueReason ? `: ${ctl.vagueReason}` : ""}. عبارت دقیق‌تر بنویسید.</p>}
    </div>
  );
}
