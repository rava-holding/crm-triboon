import { X } from "lucide-react";
import type { ReactNode } from "react";

/** سربرگ ثابت + بدنهٔ اسکرول + فوتر ثابت داخل `Modal` با `fixedChrome`. */
export function RequestModalLayout({
  title,
  subtitle,
  icon,
  onClose,
  footer,
  footerClassName,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  icon?: ReactNode;
  onClose: () => void;
  footer: ReactNode;
  /** فقط برای فوتر همین مودال؛ دسکتاپ با `sm:` دست‌نخورده می‌ماند */
  footerClassName?: string;
  children: ReactNode;
}) {
  return (
    <>
      <header className="shrink-0 border-b border-navy/8 px-4 pb-3 pt-4 sm:px-5 sm:pt-5">
        <div className="relative flex items-start gap-3 pe-10">
          {icon ? <div className="grid size-10 shrink-0 place-items-center rounded-2xl bg-mint/12 text-mint-deep">{icon}</div> : null}
          <div className="min-w-0 flex-1">
            <h3 className="text-[15px] font-black leading-6 text-navy-deep sm:text-[16px]">{title}</h3>
            {subtitle ? <p className="mt-1 text-[11px] font-bold leading-5 text-mist">{subtitle}</p> : null}
          </div>
          <button type="button" onClick={onClose} aria-label="بستن" className="absolute left-0 top-0 grid size-8 place-items-center rounded-full bg-surface text-mist transition hover:bg-navy/10 hover:text-navy">
            <X size={16} />
          </button>
        </div>
      </header>
      <div data-testid="request-form-scroll" className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
        {children}
      </div>
      <footer className={["shrink-0 border-t border-navy/8 bg-panel px-4 py-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-3", footerClassName].filter(Boolean).join(" ")}>
        {footer}
      </footer>
    </>
  );
}