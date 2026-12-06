import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChevronLeft, Search, Sparkles } from "lucide-react";

export type CategoryFlat = { id: number; name: string; parentId: number | null; keywords?: string[] };

function popLeft(r: DOMRect, width: number) {
  const rtl = document.documentElement.dir === "rtl";
  return Math.max(8, Math.min(rtl ? r.right - width : r.left, window.innerWidth - width - 8));
}

export function categoryPathLabel(cats: CategoryFlat[], id: number | null | undefined): string {
  if (id == null) return "";
  const map = new Map(cats.map((c) => [c.id, c]));
  const parts: string[] = [];
  let cur = map.get(id);
  let guard = 0;
  while (cur && guard++ < 8) {
    parts.unshift(cur.name);
    cur = cur.parentId != null ? map.get(cur.parentId) : undefined;
  }
  return parts.join(" › ");
}

type Row = { id: number; depth: number; hasKids: boolean };

function buildVisibleRows(cats: CategoryFlat[], expanded: Set<number>, q: string): Row[] {
  const norm = q.trim().toLowerCase();
  const byParent = new Map<number | null, CategoryFlat[]>();
  for (const c of cats) {
    const k = c.parentId ?? null;
    if (!byParent.has(k)) byParent.set(k, []);
    byParent.get(k)!.push(c);
  }
  for (const list of byParent.values()) list.sort((a, b) => a.name.localeCompare(b.name, "fa"));

  const match = (c: CategoryFlat) => {
    if (!norm) return true;
    if (c.name.toLowerCase().includes(norm)) return true;
    if (c.keywords?.some((k) => k.toLowerCase().includes(norm))) return true;
    return false;
  };

  const subtreeMatch = (c: CategoryFlat): boolean => {
    if (match(c)) return true;
    const kids = byParent.get(c.id) ?? [];
    return kids.some(subtreeMatch);
  };

  const out: Row[] = [];
  const walk = (parentId: number | null, depth: number) => {
    const list = byParent.get(parentId) ?? [];
    for (const c of list) {
      if (norm && !subtreeMatch(c)) continue;
      const kids = byParent.get(c.id) ?? [];
      const hasKids = kids.length > 0;
      out.push({ id: c.id, depth, hasKids });
      if (hasKids && (norm || expanded.has(c.id))) walk(c.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export function CategoryTreePicker({
  categories,
  value,
  onChange,
  placeholder = "— بدون دسته —",
  disabled,
  ariaLabel = "دستهٔ نیاز",
  suggestedCategoryId,
  pendingNew,
  className = "",
}: {
  categories: CategoryFlat[];
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  suggestedCategoryId?: number | null;
  pendingNew?: { name: string; parentId: number | null } | null;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set(categories.filter((c) => c.parentId == null).map((c) => c.id)));
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const id = useId();
  const [pos, setPos] = useState<{ top: number; left: number; width: number; up: boolean; maxH: number } | null>(null);

  const rows = useMemo(() => buildVisibleRows(categories, expanded, q), [categories, expanded, q]);
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const displayLabel = (() => {
    if (pendingNew) {
      const parent = pendingNew.parentId != null ? categoryPathLabel(categories, pendingNew.parentId) : "";
      return parent ? `${parent} › ${pendingNew.name}` : pendingNew.name;
    }
    if (value) return categoryPathLabel(categories, Number(value)) || placeholder;
    return placeholder;
  })();

  const place = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const width = Math.max(r.width, 280);
    const roomBelow = window.innerHeight - r.bottom;
    const roomAbove = r.top;
    const up = roomBelow < 280 && roomAbove > roomBelow;
    const maxH = Math.min(320, up ? roomAbove - 16 : roomBelow - 16);
    setPos({
      top: up ? r.top - 6 : r.bottom + 6,
      left: popLeft(r, width),
      width,
      up,
      maxH: Math.max(160, maxH),
    });
  };

  useLayoutEffect(() => { if (open) place(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => searchRef.current?.focus({ preventScroll: true }), 40);
    return () => clearTimeout(t);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      const t = e.target;
      if (!(t instanceof Node)) return;
      if (btn.current?.contains(t) || panel.current?.contains(t)) return;
      setOpen(false);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);
  useEffect(() => {
    if (open) setActive(Math.max(0, rows.findIndex((r) => String(r.id) === value)));
  }, [open, rows, value]);
  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const openList = () => {
    if (disabled || pendingNew) return;
    setQ("");
    setOpen(true);
  };
  const pick = (id: number | "") => {
    onChange(id === "" ? "" : String(id));
    setOpen(false);
    btn.current?.focus();
  };

  const toggleExpand = (catId: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpanded((s) => {
      const n = new Set(s);
      if (n.has(catId)) n.delete(catId);
      else n.add(catId);
      return n;
    });
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (disabled || pendingNew) return;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); openList(); }
      return;
    }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(rows.length, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter") {
      e.preventDefault();
      if (active === 0) pick("");
      else if (rows[active - 1]) pick(rows[active - 1].id);
    } else if (e.key === "Tab") setOpen(false);
  };

  const noneRowActive = active === 0;

  return (
    <>
      <button
        ref={btn}
        type="button"
        disabled={disabled || !!pendingNew}
        data-testid="category-tree-picker-trigger"
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKey}
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={id}
        aria-label={ariaLabel}
        className={`field flex min-h-[2.75rem] items-center justify-between gap-2 text-start disabled:cursor-not-allowed disabled:opacity-60 ${open ? "border-mint/55! shadow-[0_0_0_4px_rgba(200,25,63,0.1)]" : ""} ${className}`}
      >
        <span className={`min-w-0 flex-1 truncate ${value || pendingNew ? "text-navy-deep" : "text-mist"}`}>{displayLabel}</span>
        {pendingNew && <span className="shrink-0 rounded-full bg-sky/15 px-2 py-0.5 text-[9.5px] font-extrabold text-sky-deep">جدید · ثبت با نیاز</span>}
        <ChevronDown size={15} className={`shrink-0 text-mist transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && pos && createPortal(
        <div
          ref={panel}
          style={{
            position: "fixed",
            left: pos.left,
            width: pos.width,
            zIndex: 200,
            ...(pos.up ? { bottom: window.innerHeight - pos.top, maxHeight: pos.maxH } : { top: pos.top, maxHeight: pos.maxH }),
          }}
          className="flex flex-col overflow-hidden rounded-2xl border border-navy/12 bg-panel shadow-[0_18px_50px_-12px_rgba(0,0,0,0.45)]"
          onKeyDown={onKey}
        >
          <div className="shrink-0 border-b border-navy/8 p-2">
            <div className="flex items-center gap-2 rounded-xl bg-surface/60 px-2.5 py-1.5">
              <Search size={14} className="shrink-0 text-mist" />
              <input
                ref={searchRef}
                data-testid="category-tree-search"
                value={q}
                onChange={(e) => { setQ(e.target.value); setActive(0); }}
                placeholder="جست‌وجوی نام یا کلیدواژه…"
                className="min-w-0 flex-1 bg-transparent text-[12px] font-bold text-navy outline-none placeholder:text-mist"
                aria-label="جست‌وجوی دسته"
              />
            </div>
          </div>
          <ul ref={listRef} id={id} role="listbox" className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5">
            <li
              role="option"
              aria-selected={!value}
              onPointerEnter={() => setActive(0)}
              onClick={() => pick("")}
              className={`flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-[12px] font-bold ${noneRowActive ? "bg-mint/10 text-navy-deep" : "text-mist hover:bg-surface/80"}`}
            >
              {placeholder}
              {!value && <Check size={14} className="ms-auto shrink-0 text-mint" />}
            </li>
            {rows.map((row, i) => {
              const c = catMap.get(row.id);
              if (!c) return null;
              const selected = value === String(c.id);
              const suggested = suggestedCategoryId != null && c.id === suggestedCategoryId;
              const idx = i + 1;
              const isActive = active === idx;
              const kids = categories.some((x) => x.parentId === c.id);
              const isExpanded = expanded.has(c.id);
              return (
                <li
                  key={c.id}
                  role="option"
                  aria-selected={selected}
                  onPointerEnter={() => setActive(idx)}
                  onClick={() => pick(c.id)}
                  style={{ paddingInlineStart: `${12 + row.depth * 16}px` }}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-xl py-2 pe-3 text-[12px] font-bold transition-colors ${isActive ? "bg-mint/10 text-navy-deep" : "text-navy hover:bg-surface/50"} ${suggested ? "ring-1 ring-mint/30" : ""}`}
                >
                  {kids ? (
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label={isExpanded ? "بستن زیردسته" : "باز کردن زیردسته"}
                      onClick={(e) => toggleExpand(c.id, e)}
                      className="grid size-6 shrink-0 place-items-center rounded-lg text-mist hover:bg-navy/8 hover:text-navy"
                    >
                      <ChevronLeft size={14} className={`transition-transform ${isExpanded ? "-rotate-90" : ""}`} />
                    </button>
                  ) : <span className="size-6 shrink-0" aria-hidden />}
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  {suggested && <Sparkles size={12} className="shrink-0 text-mint-deep" aria-label="پیشنهاد هوشمند" />}
                  {selected && <Check size={14} className="shrink-0 text-mint" />}
                </li>
              );
            })}
            {rows.length === 0 && <li className="px-3 py-4 text-center text-[11px] font-bold text-mist">دسته‌ای پیدا نشد</li>}
          </ul>
        </div>,
        document.body,
      )}
    </>
  );
}