import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FileSearch, Gauge, Link2, Loader2, Settings2, X } from "lucide-react";
import { SEO_ANALYSIS_PARTS, faNum, type SeoAnalysisPart } from "@triboon/shared";
import { PARTS } from "./SeoAnalysisDialog";

const ICON: Record<SeoAnalysisPart, typeof Link2> = {
  off_page: Link2,
  on_page: FileSearch,
  technical: Settings2,
};

const PRESETS: { id: string; label: string; parts: SeoAnalysisPart[] }[] = [
  { id: "all", label: "هر سه بخش", parts: [...SEO_ANALYSIS_PARTS] },
  { id: "off", label: "فقط خارجی (بک‌لینک)", parts: ["off_page"] },
  { id: "on", label: "فقط داخلی", parts: ["on_page"] },
  { id: "tech", label: "فقط تکنیکال", parts: ["technical"] },
  { id: "on_tech", label: "داخلی + تکنیکال", parts: ["on_page", "technical"] },
];

type Target = { id: number; name: string; domain: string };

export function DiscoveryBulkSeoDialog({
  open,
  targets,
  scopeLabel,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  targets: Target[];
  scopeLabel: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (parts: SeoAnalysisPart[], retryOffpageFailed: boolean) => void;
}) {
  const [picked, setPicked] = useState<SeoAnalysisPart[]>([...SEO_ANALYSIS_PARTS]);
  const [retryOffpage, setRetryOffpage] = useState(true);
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    setPicked([...SEO_ANALYSIS_PARTS]);
    setRetryOffpage(true);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const toggle = (part: SeoAnalysisPart) => {
    setPicked((prev) => prev.includes(part) ? prev.filter((p) => p !== part) : [...prev, part]);
  };

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-end justify-center bg-navy-deep/55 p-3 sm:items-center sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} role="dialog" aria-modal aria-labelledby="bulk-seo-title"
        className="flex w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-navy/10 bg-panel shadow-2xl">
        <header className="flex items-start gap-3 border-b border-navy/8 px-4 py-3.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-vio/12 text-vio"><Gauge size={18} /></span>
          <div className="min-w-0 flex-1">
            <h2 id="bulk-seo-title" className="text-sm font-black text-navy-deep">تحلیل سئوی گروهی</h2>
            <p className="mt-0.5 text-[11px] font-medium leading-5 text-mist">
              {scopeLabel} · <b className="text-navy">{faNum(targets.length)}</b> سایت
            </p>
          </div>
          <button type="button" aria-label="بستن" onClick={onClose} className="grid size-8 place-items-center rounded-full text-mist hover:bg-surface hover:text-navy"><X size={16} /></button>
        </header>

        <div className="space-y-4 px-4 py-4">
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => {
              const on = p.parts.length === picked.length && p.parts.every((x) => picked.includes(x));
              return (
                <button key={p.id} type="button"
                  className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold transition ${on ? "bg-vio text-ink" : "bg-surface text-mist hover:text-navy"}`}
                  onClick={() => setPicked([...p.parts])}>
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="grid gap-2">
            {SEO_ANALYSIS_PARTS.map((part) => {
              const Icon = ICON[part];
              const meta = PARTS[part];
              const on = picked.includes(part);
              return (
                <button key={part} type="button" onClick={() => toggle(part)}
                  className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 text-start transition ${on ? "border-vio/35 bg-vio/8" : "border-navy/8 bg-surface/40 hover:border-navy/15"}`}>
                  <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${on ? "bg-vio/15 text-vio" : "bg-surface text-mist"}`}><Icon size={16} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-black text-navy-deep">{meta.title}</span>
                    <span className="block truncate text-[10px] font-medium text-mist">{meta.hint}</span>
                  </span>
                  <span className={`size-4 shrink-0 rounded-full border-2 ${on ? "border-vio bg-vio" : "border-mist/40"}`} />
                </button>
              );
            })}
          </div>

          {picked.includes("off_page") && (
            <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-sky/15 bg-sky/5 px-3 py-2 text-[11px] font-medium leading-5 text-navy">
              <input type="checkbox" className="mt-0.5" checked={retryOffpage} onChange={(e) => setRetryOffpage(e.target.checked)} />
              <span>برای سایت‌هایی که بررسی خارجی قبلاً ناموفق بود، دوباره از صف کشف هم زده شود.</span>
            </label>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-navy/8 px-4 py-3">
          <button type="button" onClick={onClose} disabled={busy} className="rounded-xl px-4 py-2 text-xs font-bold text-mist hover:text-navy disabled:opacity-50">انصراف</button>
          <button type="button" disabled={busy || !picked.length || !targets.length}
            onClick={() => onSubmit(picked, retryOffpage)}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-vio px-5 text-xs font-black text-ink transition hover:bg-vio/90 disabled:opacity-50">
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Gauge size={15} />}
            شروع برای {faNum(targets.length)} سایت
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}