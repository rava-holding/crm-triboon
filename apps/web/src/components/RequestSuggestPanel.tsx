import { Loader2, Plus, RefreshCw, Sparkles } from "lucide-react";
import { Link } from "react-router";
import { faNum } from "@triboon/shared";
import { MIN_SUGGEST_TITLE } from "../lib/use-request-catalog-suggest";
import type { useRequestCatalogSuggest } from "../lib/use-request-catalog-suggest";

type SuggestCtl = ReturnType<typeof useRequestCatalogSuggest>;

export function RequestSuggestStatus({
  titleLen,
  suggest,
  suggestFailed,
  failReason,
  aiNote,
  titleReady,
  onRetry,
}: {
  titleLen: number;
  suggest: SuggestCtl["suggest"];
  suggestFailed: boolean;
  failReason?: string | null;
  aiNote: string | null;
  titleReady: boolean;
  onRetry: () => void;
}) {
  const pending = suggest.isPending;
  return (
    <div
      className="mt-2 min-h-[2.25rem] rounded-xl border border-navy/8 bg-surface/40 px-3 py-2"
      data-testid="suggest-status"
      aria-live="polite"
      aria-busy={pending}
    >
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="suggest-retry"
          onClick={onRetry}
          disabled={!titleReady || pending}
          className="inline-flex items-center gap-1.5 rounded-full border border-mint/40 bg-mint/10 px-3 py-1 text-[11px] font-extrabold text-mint-deep transition hover:bg-mint/20 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? <Loader2 size={12} className="animate-spin" /> : suggestFailed ? <RefreshCw size={12} /> : <Sparkles size={12} />}
          {suggestFailed ? "تلاش دوباره" : pending ? "در حال پیشنهاد…" : "پیشنهاد هوشمند"}
        </button>
        {pending && <span className="text-[10.5px] font-bold text-mist">مدل پنل هوش مصنوعی محصول و دسته را از روی عنوان پر می‌کند…</span>}
        {!pending && suggestFailed && (
          <span className="text-[10.5px] font-bold leading-5 text-rose-deep">
            {failReason || "پیشنهاد ناموفق بود؛ می‌توانید دستی ادامه دهید یا دوباره تلاش کنید."}
            {failReason && /تنظیمات|پیکربندی|هم‌خوان/.test(failReason) ? (
              <>{" "}<Link to="/settings/ai" className="font-extrabold underline">باز کردن پنل هوش مصنوعی</Link></>
            ) : null}
          </span>
        )}
        {!pending && !suggestFailed && aiNote && <span className="min-w-0 text-[10.5px] font-bold leading-5 text-mist">{aiNote}</span>}
        {!pending && titleLen > 0 && titleLen < MIN_SUGGEST_TITLE && (
          <span className="text-[10.5px] font-bold text-mist">حداقل {faNum(MIN_SUGGEST_TITLE)} حرف برای پیشنهاد خودکار</span>
        )}
      </div>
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

export function PickSourceBadge({ source }: { source: "ai" | "manual" | null }) {
  if (!source) return null;
  return (
    <span className={`rounded-full px-2 py-0.5 text-[9.5px] font-extrabold ${source === "ai" ? "bg-mint/12 text-mint-deep" : "bg-navy/8 text-mist"}`}>
      {source === "ai" ? "پیشنهاد هوشمند" : "انتخاب دستی"}
    </span>
  );
}