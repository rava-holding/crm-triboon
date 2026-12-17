import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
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

export type BulkSeoTarget = { id: number; name: string; domain: string; hint: string };

export function DiscoveryBulkSeoDialog({
  open,
  targets,
  scopeLabel,
  busy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  targets: BulkSeoTarget[];
  scopeLabel: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (parts: SeoAnalysisPart[], retryOffpageFailed: boolean, candidateIds: number[]) => void;
}) {
  const [picked, setPicked] = useState<SeoAnalysisPart[]>([...SEO_ANALYSIS_PARTS]);
  const [retryOffpage, setRetryOffpage] = useState(true);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    setPicked([...SEO_ANALYSIS_PARTS]);
    setRetryOffpage(true);
    setSelected(new Set(targets.map((t) => t.id)));
  }, [open, targets]);

  useLayoutEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const toggle = (part: SeoAnalysisPart) => {
    setPicked((prev) => prev.includes(part) ? prev.filter((p) => p !== part) : [...prev, part]);
  };

  const toggleSite = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedCount = selected.size;
  const allSites = selectedCount === targets.length && targets.length > 0;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          role="presentation"
          className="fixed inset-0 z-[200] flex items-end justify-center p-3 sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
        >
          <motion.div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[#020a12]/72 backdrop-blur-[6px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal
            aria-labelledby="bulk-seo-title"
            className="relative flex max-h-[min(92dvh,44rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-navy/15 bg-panel shadow-2xl"
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ type: "spring", damping: 30, stiffness: 380, mass: 0.85 }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <header className="flex shrink-0 items-start gap-3 border-b border-navy/8 px-4 py-3.5">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-vio/12 text-vio"><Gauge size={18} /></span>
              <div className="min-w-0 flex-1">
                <h2 id="bulk-seo-title" className="text-sm font-black text-navy-deep">تحلیل سئوی گروهی</h2>
                <p className="mt-0.5 text-[11px] font-medium leading-5 text-mist">
                  {scopeLabel} · فقط سایت‌های نیازمند — <b className="text-navy">{faNum(targets.length)}</b> مورد
                </p>
              </div>
              <button type="button" aria-label="بستن" disabled={busy} onClick={onClose} className="grid size-8 place-items-center rounded-full text-mist hover:bg-surface hover:text-navy disabled:opacity-50"><X size={16} /></button>
            </header>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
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
                  <span>برای گزارش‌های ناقص، از صف تلاش مجدد استفاده شود. اگر جست‌وجو کامل بوده، فقط ابزارهای ناقص اعتبار دامنه بررسی می‌شوند.</span>
                </label>
              )}

              <section aria-labelledby="bulk-seo-sites-title" className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 id="bulk-seo-sites-title" className="text-[11px] font-black text-navy-deep">انتخاب سایت‌ها</h3>
                  {targets.length > 0 && (
                    <button
                      type="button"
                      className="text-[10px] font-extrabold text-vio hover:underline"
                      onClick={() => setSelected(allSites ? new Set() : new Set(targets.map((t) => t.id)))}
                    >
                      {allSites ? "لغو همه" : "انتخاب همه"}
                    </button>
                  )}
                </div>
                {targets.length === 0 ? (
                  <p className="rounded-xl bg-surface px-3 py-3 text-[11px] font-medium leading-5 text-mist">
                    در این فهرست سایتی با تحلیل ناقص یا انجام‌نشده نیست.
                  </p>
                ) : (
                  <ul className="max-h-44 space-y-1 overflow-y-auto rounded-xl border border-navy/8 bg-surface/30 p-1.5">
                    {targets.map((t) => {
                      const on = selected.has(t.id);
                      return (
                        <li key={t.id}>
                          <label className={`flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 transition ${on ? "bg-vio/8" : "hover:bg-surface"}`}>
                            <input type="checkbox" className="mt-0.5 shrink-0" checked={on} onChange={() => toggleSite(t.id)} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-black text-navy-deep">{t.domain || t.name}</span>
                              <span className="block text-[10px] font-medium text-gold-deep">{t.hint}</span>
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>

            <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-navy/8 px-4 py-3">
              <button type="button" onClick={onClose} disabled={busy} className="rounded-xl px-4 py-2 text-xs font-bold text-mist hover:text-navy disabled:opacity-50">انصراف</button>
              <button
                type="button"
                disabled={busy || !picked.length || !selectedCount}
                onClick={() => onSubmit(picked, retryOffpage, [...selected])}
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-vio px-5 text-xs font-black text-ink transition hover:bg-vio/90 disabled:opacity-50"
              >
                {busy ? <Loader2 size={15} className="animate-spin" /> : <Gauge size={15} />}
                شروع برای {faNum(selectedCount)} سایت
              </button>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}