import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, FilterX, LayoutGrid, List, ListChecks, ListFilter, Search, User, X } from "lucide-react";
import { faNum, squashKey, type LeadCardDto } from "@triboon/shared";
import { Avatar, colorFor } from "./ui";

export type PipelineView = "board" | "list" | "requests";
const VIEWS = [["board", "کانبان", LayoutGrid], ["list", "لیست", List], ["requests", "نیازها", ListChecks]] as const;

type Props = {
  view: PipelineView; onView: (v: PipelineView) => void;
  meId: string; meName: string;
  owners: { id: string; name: string }[];
  ownerId: string; onOwner: (id: string) => void;
  requests: { value: string; label: string }[];
  requestId: number | null; onRequest: (id: number | null) => void;
  search: string; onSearch: (q: string) => void;
};

/** جست‌وجوی محلی سرنخ در کانبان/لیست (نام تأمین‌کننده، نیاز، کد، مسئول، سازمان). */
export function leadMatchesPipelineSearch(lead: LeadCardDto, query: string) {
  const k = squashKey(query);
  if (!k) return true;
  return squashKey(`${lead.supplierName} ${lead.requestTitle} ${lead.requestCode} ${lead.owner ?? ""} ${lead.organization ?? ""}`).includes(k);
}

/**
 * نوار ابزار فشردهٔ پایپ‌لاین (به‌سبک ClickUp): نما، دکمهٔ «فیلترها» با شمارنده، «حالت من» و چیپ فیلترهای فعال.
 * انتخاب کارشناس و نیاز داخل پنجرهٔ فیلتر است تا ردیف بالا با زیاد شدن کارشناس‌ها شلوغ نشود.
 */
export function PipelineToolbar(p: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const ownerName = p.owners.find((o) => o.id === p.ownerId)?.name ?? (p.ownerId === p.meId ? p.meName : null);
  const requestLabel = p.requestId ? p.requests.find((r) => r.value === String(p.requestId))?.label ?? "نیاز انتخاب‌شده" : null;
  const count = (p.ownerId ? 1 : 0) + (p.requestId ? 1 : 0);
  const meMode = p.ownerId === p.meId;

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);

  const clearAll = () => { p.onOwner(""); p.onRequest(null); };

  const activeChips = (
    <>
      {ownerName && !meMode && <Removable icon={<User size={11} />} label={ownerName} onRemove={() => p.onOwner("")} what="کارشناس" />}
      {requestLabel && <Removable label={requestLabel} onRemove={() => p.onRequest(null)} what="نیاز" />}
    </>
  );

  const trimmed = p.search.trim();

  return (
    <div className="relative flex w-full flex-wrap items-center gap-x-2 gap-y-2 rounded-xl border border-navy/10 bg-panel/45 px-2 py-1.5 sm:gap-x-3 sm:px-2.5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <div className="flex shrink-0 rounded-lg border border-navy/12 bg-surface/35 p-0.5" role="group" aria-label="نحوهٔ نمایش">
          {VIEWS.map(([id, label, Icon]) => (
            <button key={id} onClick={() => p.onView(id)} aria-pressed={p.view === id}
              className={`flex h-8 items-center gap-1 rounded-md px-2 text-[11.5px] font-extrabold transition sm:px-2.5 ${p.view === id ? "bg-vio text-ink shadow-sm" : "text-mist hover:bg-panel/80 hover:text-navy"}`}><Icon size={13} /> {label}</button>
          ))}
        </div>

        <span className="hidden h-4 w-px shrink-0 bg-navy/12 sm:block" aria-hidden />

        <div ref={box} className="relative shrink-0">
          <button onClick={() => setOpen((o) => !o)} aria-haspopup="dialog" aria-expanded={open}
            className={`icon-hover-scale flex h-8 items-center gap-1.5 rounded-lg border border-transparent px-2.5 text-[11.5px] font-extrabold transition ${count || open ? "border-vio/25 bg-vio/10 text-vio" : "text-mist hover:border-navy/12 hover:bg-panel/70 hover:text-navy"}`}>
            <ListFilter size={13} /> فیلترها
            {count > 0 && <span className="grid size-4.5 place-items-center rounded-full bg-vio text-[9.5px] font-black text-ink">{faNum(count)}</span>}
          </button>
        <AnimatePresence>
          {open && (
            <motion.div role="dialog" aria-label="فیلترها" initial={{ opacity: 0, y: 6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6, scale: 0.98 }} transition={{ duration: 0.12 }}
              className="popover absolute start-0 top-full z-40 mt-1.5 w-[330px] max-w-full rounded-2xl p-3 sm:max-w-[calc(100vw-2rem)]">
              <div className="mb-2.5 flex items-center justify-between px-1">
                <h3 className="text-[12.5px] font-black text-navy-deep">فیلترها</h3>
                {count > 0 && <button onClick={clearAll} className="text-[11px] font-extrabold text-rose-deep hover:underline">پاک‌کردن همه</button>}
              </div>

              {p.owners.length > 0 && <section aria-label="کارشناس" className="rounded-xl bg-surface/40 p-2.5">
                <p className="mb-2 text-[10.5px] font-black text-mist">کارشناس</p>
                <div className="flex flex-wrap gap-1.5">
                  <Chip on={p.ownerId === ""} onClick={() => p.onOwner("")}>همه</Chip>
                  {p.owners.map((o) => (
                    <Chip key={o.id} on={p.ownerId === o.id} onClick={() => p.onOwner(o.id)}>
                      <Avatar name={o.name} color={colorFor(o.name)} size={16} /> {o.id === p.meId ? `${o.name} (من)` : o.name}
                    </Chip>
                  ))}
                </div>
              </section>}

              <RequestPicker className="mt-2" requests={p.requests} requestId={p.requestId} onRequest={(id) => { p.onRequest(id); }} />
            </motion.div>
          )}
        </AnimatePresence>
        </div>
      </div>

      <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1 sm:shrink-0">
        {p.owners.length > 0 && (
          <button onClick={() => p.onOwner(meMode ? "" : p.meId)} aria-pressed={meMode}
            className={`flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2 text-[11.5px] font-extrabold transition ${meMode ? "border-vio/25 bg-vio/10 text-vio" : "border-transparent text-mist hover:border-navy/12 hover:bg-panel/70 hover:text-navy"}`}>
            <Avatar name={p.meName} color={colorFor(p.meName)} size={20} /> حالت من
          </button>
        )}
        {activeChips}
        {count > 0 && (
          <button
            type="button"
            onClick={clearAll}
            className="icon-hover-scale flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-dashed border-navy/16 bg-panel/55 px-2.5 text-[11px] font-extrabold text-mist transition hover:border-rose-soft/35 hover:bg-rose-soft/8 hover:text-rose-deep"
          >
            <FilterX size={13} strokeWidth={2.25} aria-hidden />
            <span>پاک‌کردن فیلترها</span>
            <span className="grid size-4.5 place-items-center rounded-full bg-navy/10 text-[9px] font-black tabular-nums text-navy-deep">{faNum(count)}</span>
          </button>
        )}
      </div>

      <div className="relative ms-auto w-full max-w-[10.5rem] shrink-0 sm:w-44 sm:max-w-none">
        <Search size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-mist/70" aria-hidden />
        <input
          type="search"
          value={p.search}
          onChange={(e) => p.onSearch(e.target.value)}
          placeholder="جست‌وجو سرنخ…"
          aria-label="جست‌وجو در سرنخ‌های پایپ‌لاین"
          autoComplete="off"
          spellCheck={false}
          className="field h-8 w-full rounded-full! py-0! pr-9! pl-8! text-[12px]"
        />
        {trimmed && (
          <button
            type="button"
            onClick={() => p.onSearch("")}
            aria-label="پاک کردن جست‌وجو"
            className="icon-hover-trash absolute left-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full text-mist transition hover:bg-surface/80 hover:text-navy"
          >
            <X size={13} />
          </button>
        )}
      </div>
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={on}
      className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-extrabold transition ${on ? "border-vio bg-vio text-ink" : "border-navy/12 bg-panel text-navy/80 hover:border-navy/30"}`}>{children}</button>
  );
}

function Removable({ label, onRemove, what, icon }: { label: string; onRemove: () => void; what: string; icon?: React.ReactNode }) {
  return (
    <span className="flex h-8 min-w-0 max-w-[min(220px,100%)] items-center gap-1.5 rounded-lg bg-vio/10 ps-2 pe-1 text-[11px] font-extrabold text-vio">
      {icon}<span className="truncate">{label}</span>
      <button onClick={onRemove} aria-label={`برداشتن فیلتر ${what}`} className="grid size-5 shrink-0 place-items-center rounded-md transition hover:bg-vio/20"><X size={11} /></button>
    </span>
  );
}

/** فهرست جست‌وجوپذیر نیازها داخل خود پنجرهٔ فیلتر (بدون پنجرهٔ شناور دوم). */
function RequestPicker({ requests, requestId, onRequest, className = "" }: { requests: { value: string; label: string }[]; requestId: number | null; onRequest: (id: number | null) => void; className?: string }) {
  const [q, setQ] = useState("");
  const list = useMemo(() => { const k = squashKey(q); return k ? requests.filter((r) => squashKey(r.label).includes(k)) : requests; }, [requests, q]);
  return (
    <section aria-label="نیاز" className={`rounded-xl bg-surface/40 p-2.5 ${className}`}>
      <p className="mb-2 text-[10.5px] font-black text-mist">نیاز</p>
      <div className="relative mb-1.5">
        <Search size={13} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-mist/60" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجوی نیاز…" aria-label="جست‌وجوی نیاز" className="field rounded-full! py-1.5! pr-9! text-[11.5px]" />
      </div>
      <ul className="scroll-thin max-h-48 space-y-0.5 overflow-y-auto" role="listbox" aria-label="نیازها">
        {!q && <Row on={!requestId} onClick={() => onRequest(null)}>همهٔ نیازها</Row>}
        {list.map((r) => <Row key={r.value} on={String(requestId) === r.value} onClick={() => onRequest(Number(r.value))}>{r.label}</Row>)}
        {q && list.length === 0 && <li className="px-2 py-2 text-[11px] font-bold text-mist">نیازی پیدا نشد</li>}
      </ul>
    </section>
  );
}

function Row({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <li role="option" aria-selected={on}>
      <button onClick={onClick} className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[11.5px] font-extrabold transition ${on ? "bg-vio/10 text-vio" : "text-navy hover:bg-surface/80"}`}>
        <span className="min-w-0 flex-1 truncate">{children}</span>{on && <Check size={13} className="shrink-0" />}
      </button>
    </li>
  );
}
