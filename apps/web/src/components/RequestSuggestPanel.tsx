import { Loader2, Plus, RefreshCw, Sparkles } from "lucide-react";
import { Link } from "react-router";
import type { useRequestCatalogSuggest } from "../lib/use-request-catalog-suggest";

type SuggestCtl = ReturnType<typeof useRequestCatalogSuggest>;

export function RequestSuggestStatus({ ctl }: { ctl: SuggestCtl }) {
  const { scheduled, isAnalyzing, suggestFailed, failReason, titleReady, aiNote } = ctl;
  const autoProduct = ctl.aiSuggestedProductIds.length > 0;
  const autoCategory = ctl.categorySource === "ai";
  const filled = autoProduct && autoCategory ? "محصول و دسته" : autoProduct ? "محصول" : autoCategory ? "دسته" : "";
  return (
    <div className="mb-3 flex items-start gap-2.5" data-testid="suggest-status">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-vio/10 text-vio">
        {isAnalyzing && !scheduled ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={18} />}
      </span>
      <div className="min-w-0 flex-1">
        <h4 className="text-[13px] font-black text-navy-deep">تحلیل هوشمند</h4>
        <div role="status" aria-busy={isAnalyzing} className="mt-1 break-words text-[11.5px] font-medium leading-5 text-mist">
          {scheduled ? "بعد از مکث در تایپ، عنوان بررسی می‌شود." : isAnalyzing ? "در حال بررسی محصول و دسته…" : suggestFailed ? (
            <span className="text-rose-deep">
              {failReason || "نتیجه قطعی نبود. دستی انتخاب کنید یا دوباره تلاش کنید."}
              {failReason && /تنظیمات|پیکربندی|هم‌خوان/.test(failReason) && (
                <>{" "}<Link to="/settings/ai" className="underline">تنظیمات هوش مصنوعی</Link></>
              )}
            </span>
          ) : filled ? (
            <span className="font-bold text-growth-deep">{filled} تکمیل شد.</span>
          ) : aiNote || "برای عنوان کوتاه، با خروج از کادر تحلیل شروع می‌شود."}
        </div>
      </div>
      {titleReady && (
        <button type="button" data-testid="suggest-retry" onMouseDown={e => e.preventDefault()} disabled={isAnalyzing}
          onClick={() => ctl.runSuggest(false, { force: true, forceAi: true })}
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl border border-vio/20 bg-panel px-2.5 text-[11px] font-extrabold text-vio hover:bg-vio/10 disabled:opacity-50">
          <RefreshCw size={13} /> {suggestFailed ? "تلاش دوباره" : "تحلیل دوباره"}
        </button>
      )}
    </div>
  );
}

export function ProductProposalCard({
  name,
  onNameChange,
  categoryName,
  onAccept,
  onDismiss,
  busy,
}: {
  name: string;
  onNameChange: (v: string) => void;
  categoryName?: string | null;
  onAccept: () => void;
  onDismiss: () => void;
  busy?: boolean;
}) {
  return (
    <div role="group" aria-label="پیشنهاد محصول تازه" data-testid="product-proposal" className="mt-3 rounded-2xl border border-gold/30 bg-gold/10 px-3.5 py-3">
      <p className="text-[11.5px] font-bold leading-6 text-navy">
        در کاتالوگ نیست — با تأیید شما ساخته و انتخاب می‌شود
        {categoryName ? <> در دستهٔ «<b className="font-black text-navy-deep">{categoryName}</b>»</> : null}
      </p>
      <input value={name} onChange={(e) => onNameChange(e.target.value)} aria-label="نام محصول تازه" maxLength={80} className="field mt-2 w-full py-1.5 text-[12px]" placeholder="نام محصول" />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" onClick={onAccept} disabled={name.trim().length < 2 || busy}
          className="inline-flex items-center gap-1.5 rounded-full bg-gold px-3.5 py-1.5 text-[11.5px] font-extrabold text-slate-900 transition hover:brightness-110 disabled:opacity-60">
          {busy ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} بساز و انتخاب کن
        </button>
        <button type="button" onClick={onDismiss} className="rounded-full px-3 py-1.5 text-[11.5px] font-extrabold text-mist transition hover:text-navy">خودم انتخاب می‌کنم</button>
      </div>
    </div>
  );
}

export function CategoryProposalCard({
  name,
  onNameChange,
  parentName,
  uncertain,
  onAccept,
  onDismiss,
}: {
  name: string;
  onNameChange: (v: string) => void;
  parentName?: string | null;
  uncertain?: boolean;
  onAccept: () => void;
  onDismiss: () => void;
}) {
  return (
    <div role="group" aria-label="پیشنهاد دستهٔ تازه" data-testid="category-proposal" className="mt-3 rounded-2xl border border-sky/30 bg-sky/10 px-3.5 py-3">
      <p className="text-[11.5px] font-bold leading-6 text-navy">
        {uncertain ? "اطمینان پایین — در صورت تمایل اصلاح و تأیید کنید:" : "دستهٔ پیشنهادی در کاتالوگ نیست."}
        {" "}پیشنهاد: «<b className="font-black text-navy-deep">{name}</b>»
        {parentName ? <> زیر «<b className="font-black text-navy-deep">{parentName}</b>»</> : null}
      </p>
      <p className="mt-1 text-[10px] font-bold text-mist">تا ثبت نیاز ذخیره نمی‌شود؛ فقط با تأیید شما در کاتالوگ ثبت می‌گردد.</p>
      <input value={name} onChange={(e) => onNameChange(e.target.value)} aria-label="نام دستهٔ تازه" maxLength={60} className="field mt-2 w-full py-1.5 text-[12px]" placeholder="نام دسته" />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" onClick={onAccept} disabled={name.trim().length < 2} data-testid="accept-new-category"
          className="inline-flex items-center gap-1.5 rounded-full bg-sky px-3.5 py-1.5 text-[11.5px] font-extrabold text-slate-900 transition hover:brightness-110 disabled:opacity-60">
          <Plus size={12} /> تأیید برای ثبت نیاز
        </button>
        <button type="button" onClick={onDismiss} className="rounded-full px-3 py-1.5 text-[11.5px] font-extrabold text-mist transition hover:text-navy">نه، دستی انتخاب می‌کنم</button>
      </div>
    </div>
  );
}
