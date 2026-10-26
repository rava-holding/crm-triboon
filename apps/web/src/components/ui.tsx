import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { X, CheckCircle2, AlertTriangle, Info, Sparkles, Moon, Sun, ChevronDown, Check, PanelRight, Maximize2 } from "lucide-react";
import { faNum } from "@triboon/shared";
import { useApp, type ToastTone } from "../lib/store";

/* ---------- برند ---------- */
export function TriboonMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-label="نشان تریبون">
      <circle cx="20" cy="20" r="20" fill="#c8193f" />
      <path d="M11.5 17.2a9.3 9.3 0 0 1 15.6-4.4" stroke="#fff" strokeWidth="2.7" strokeLinecap="round" />
      <path d="M28.4 8.6v4.6h-4.6" stroke="#fff" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M28.5 22.8a9.3 9.3 0 0 1-15.6 4.4" stroke="#fff" strokeWidth="2.7" strokeLinecap="round" />
      <path d="M11.6 31.4v-4.6h4.6" stroke="#fff" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function TriboonLockup({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <TriboonMark size={compact ? 30 : 36} />
      <div className="leading-none">
        <div className={`font-black text-navy-deep ${compact ? "text-lg" : "text-xl"}`}>تریبون</div>
        {!compact && <div className="mt-1 text-[10px] font-bold tracking-wide text-mist">پنل تهاتر هوشمند</div>}
      </div>
    </div>
  );
}

/* ---------- شمارنده ---------- */
export function useCountUp(target: number, duration = 900) {
  const [val, setVal] = useState(0);
  const ref = useRef<number>(0);
  useEffect(() => {
    const from = ref.current;
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const v = Math.round(from + (target - from) * eased);
      setVal(v);
      if (p < 1) raf = requestAnimationFrame(tick);
      else ref.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return val;
}

export function CountUp({ value, format }: { value: number; format?: (n: number) => string }) {
  const v = useCountUp(value);
  return <span className="tabular-nums">{format ? format(v) : faNum(v.toLocaleString("en-US"))}</span>;
}

/* ---------- حلقه امتیاز ---------- */
export function ScoreRing({ score, size = 56, stroke = 5 }: { score: number; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const color = score >= 80 ? "#008a76" : score >= 60 ? "#d97706" : "var(--color-sky-soft)";
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-surface)" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={color} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c - (c * score) / 100 }}
          transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <span className="font-black tabular-nums" style={{ color, fontSize: size / 3.4 }}>{faNum(score)}</span>
      </div>
    </div>
  );
}

/* ---------- آواتار ---------- */
export function Avatar({ name, color, size = 30 }: { name: string; color: string; size?: number }) {
  return (
    <span
      className="inline-grid shrink-0 place-items-center rounded-full font-extrabold text-white"
      style={{ width: size, height: size, background: color, fontSize: size / 2.4 }}
      title={name}
    >
      {name.trim().charAt(0)}
    </span>
  );
}

/* ---------- برچسب ---------- */
export function Chip({ children, tone = "navy", className = "" }: { children: ReactNode; tone?: string; className?: string }) {
  const tones: Record<string, string> = {
    navy: "bg-vio/8 text-vio border-vio/15",
    mint: "bg-mint/8 text-mint-deep border-mint/20",
    growth: "bg-growth/10 text-growth-deep border-growth/25",
    gold: "bg-gold/12 text-gold-deep border-gold/30",
    rose: "bg-rose-soft/8 text-rose-deep border-rose-soft/25",
    sky: "bg-sky-soft/10 text-sky-soft border-sky-soft/25",
    mist: "bg-surface/70 text-mist border-navy/10",
  };
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-bold leading-4 ${tones[tone] ?? tones.navy} ${className}`}>
      {children}
    </span>
  );
}

/* ---------- توست ---------- */
const toastStyles: Record<ToastTone, { bg: string; icon: ReactNode }> = {
  success: { bg: "border-growth/30", icon: <CheckCircle2 size={17} className="text-growth" /> },
  danger: { bg: "border-rose-soft/35", icon: <AlertTriangle size={17} className="text-rose-soft" /> },
  info: { bg: "border-navy/15", icon: <Info size={17} className="text-vio" /> },
  brand: { bg: "border-mint/30", icon: <Sparkles size={17} className="text-mint" /> },
};

function ToastItem({ id, text, tone }: { id: string; text: string; tone: ToastTone }) {
  const { dismissToast } = useApp();
  useEffect(() => {
    const t = setTimeout(() => dismissToast(id), 3600);
    return () => clearTimeout(t);
  }, [id, dismissToast]);
  const s = toastStyles[tone];
  return (
    <motion.button
      layout
      initial={{ opacity: 0, y: 24, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 10, scale: 0.95 }}
      transition={{ type: "spring", stiffness: 380, damping: 30 }}
      onClick={() => dismissToast(id)}
      className={`glass-strong pointer-events-auto flex w-full items-center gap-2.5 rounded-2xl px-4 py-3 text-start shadow-lg ${s.bg}`}
    >
      {s.icon}
      <span className="text-[12.5px] font-bold text-navy-deep">{text}</span>
    </motion.button>
  );
}

export function Toasts() {
  const { toasts } = useApp();
  return (
    <div className="pointer-events-none fixed bottom-20 left-4 right-4 z-[80] flex flex-col items-center gap-2 sm:bottom-6 sm:left-6 sm:right-auto sm:w-[360px] sm:items-stretch">
      <AnimatePresence>
        {toasts.map((t) => <ToastItem key={t.id} {...t} />)}
      </AnimatePresence>
    </div>
  );
}

/* ---------- مودال ---------- */
export function Modal({ open, onClose, children, wide = false }: { open: boolean; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    if (open) window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[90] flex items-end justify-center bg-slate-950/45 backdrop-blur-[3px] sm:items-center sm:p-6"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            initial={{ opacity: 0, y: 60, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 40, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 340, damping: 32 }}
            className={`glass-strong relative max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl p-5 sm:rounded-3xl sm:p-6 ${wide ? "sm:max-w-2xl" : "sm:max-w-lg"}`}
          >
            <button onClick={onClose} aria-label="بستن" className="absolute left-4 top-4 grid size-8 place-items-center rounded-full bg-surface text-mist transition hover:bg-navy/10 hover:text-navy">
              <X size={16} />
            </button>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ---------- حالت نمایش جزئیات: کشوی کناری یا مودال (ماندگار در مرورگر) ---------- */
export type DetailMode = "drawer" | "modal";
const MODE_KEY = "tb_detail_mode";
const modeListeners = new Set<() => void>();
const readMode = (): DetailMode => {
  try { return localStorage.getItem(MODE_KEY) === "modal" ? "modal" : "drawer"; } catch { return "drawer"; }
};
let modeCache = readMode();
export function setDetailMode(m: DetailMode) {
  modeCache = m;
  try { localStorage.setItem(MODE_KEY, m); } catch { /* ذخیره‌سازی در دسترس نیست */ }
  modeListeners.forEach((l) => l());
}
export function useDetailMode() {
  return useSyncExternalStore(
    (cb) => { modeListeners.add(cb); return () => { modeListeners.delete(cb); }; },
    () => modeCache,
  );
}

/** دکمهٔ تعویض نمایش جزئیات؛ داخل هدر محتوای Drawer قرار می‌گیرد. */
export function DetailModeToggle() {
  const mode = useDetailMode();
  const toModal = mode === "drawer";
  return (
    <button onClick={() => setDetailMode(toModal ? "modal" : "drawer")} aria-label={toModal ? "نمایش به‌صورت مودال" : "نمایش در کشوی کناری"}
      title={toModal ? "نمایش به‌صورت مودال" : "نمایش در کشوی کناری"}
      className="hidden size-8 place-items-center rounded-full bg-surface text-mist transition hover:text-navy sm:grid">
      {toModal ? <Maximize2 size={14} /> : <PanelRight size={14} />}
    </button>
  );
}

/* ---------- کشو (Drawer) — بسته به ترجیح کاربر مودال هم می‌شود ---------- */
export function Drawer({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const mode = useDetailMode();
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    if (open) window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (mode === "modal") {
    return (
      <AnimatePresence>
        {open && (
          <motion.div
            className="fixed inset-0 z-[86] flex items-end justify-center bg-slate-950/45 backdrop-blur-[3px] sm:items-center sm:p-6"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onMouseDown={(e) => e.target === e.currentTarget && onClose()}
          >
            <motion.div
              initial={{ opacity: 0, y: 40, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 30, scale: 0.97 }}
              transition={{ type: "spring", stiffness: 340, damping: 32 }}
              className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-ink shadow-2xl sm:max-w-2xl sm:rounded-3xl sm:border sm:border-navy/10"
            >
              {children}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    );
  }
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="fixed inset-0 z-[85] bg-slate-950/45 backdrop-blur-[3px]"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.aside
            initial={{ x: "-100%", y: 0 }}
            animate={{ x: 0, y: 0 }}
            exit={{ x: "-100%", y: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 34 }}
            className="fixed inset-y-0 left-0 z-[86] flex w-full flex-col overflow-hidden bg-ink shadow-2xl sm:max-w-[460px] sm:border-e sm:border-navy/10 max-sm:inset-x-0 max-sm:top-10 max-sm:rounded-t-3xl"
          >
            {children}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

/* ---------- متفرقه ---------- */
export function SectionLabel({ children, tone = "mint" }: { children: ReactNode; tone?: "mint" | "growth" | "gold" | "vio" | "rose" }) {
  const map = {
    mint: "border-mint/25 bg-mint/8 text-mint-deep",
    growth: "border-growth/25 bg-growth/10 text-growth-deep",
    gold: "border-gold/30 bg-gold/10 text-gold-deep",
    vio: "border-vio/20 bg-vio/8 text-vio",
    rose: "border-rose-soft/25 bg-rose-soft/8 text-rose-deep",
  };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[10.5px] font-extrabold ${map[tone]}`}>
      <span className="relative flex size-1.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-60" />
        <span className="relative inline-flex size-1.5 rounded-full bg-current" />
      </span>
      {children}
    </span>
  );
}

export function EmptyHint({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <div className="grid place-items-center gap-2 rounded-2xl border-2 border-dashed border-navy/12 px-4 py-8 text-center">
      <span className="text-mist/50">{icon}</span>
      <p className="text-[11.5px] font-bold text-mist/70">{text}</p>
    </div>
  );
}

export function Field({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-baseline justify-between text-[12px] font-extrabold text-navy">
        {label}
        {hint && <span className="text-[10px] font-bold text-mist/70">{hint}</span>}
      </span>
      {children}
      <AnimatePresence>
        {error && (
          <motion.span initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}
            className="mt-1 block overflow-hidden text-[10.5px] font-bold text-rose-soft">
            {error}
          </motion.span>
        )}
      </AnimatePresence>
    </label>
  );
}

/* ---------- تم روشن / تیره ---------- */
type Theme = "light" | "dark";

function applyTheme(t: Theme) {
  const root = document.documentElement;
  root.classList.add("theme-anim");
  root.classList.toggle("dark", t === "dark");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#0a121a" : "#c8193f");
  window.setTimeout(() => root.classList.remove("theme-anim"), 300);
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() =>
    document.documentElement.classList.contains("dark") ? "dark" : "light"
  );

  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    applyTheme(next);
    try { localStorage.setItem("triboon-theme", next); } catch { /* حالت خصوصی مرورگر */ }
  };

  return (
    <button
      onClick={toggle}
      aria-label={theme === "dark" ? "حالت روشن" : "حالت تیره"}
      title={theme === "dark" ? "حالت روشن" : "حالت تیره"}
      className="relative grid size-9.5 place-items-center rounded-full border border-navy/10 bg-panel/80 text-navy transition hover:border-mint/40 hover:text-mint-deep"
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={theme}
          initial={{ opacity: 0, rotate: -70, scale: 0.6 }}
          animate={{ opacity: 1, rotate: 0, scale: 1 }}
          exit={{ opacity: 0, rotate: 70, scale: 0.6 }}
          transition={{ duration: 0.18 }}
          className="grid place-items-center"
        >
          {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}


/* ---------- انتخاب‌گر سفارشی (جایگزین <select> بومی) ---------- */
export type SelectOption = { value: string; label: string };

export function Select({ value, onChange, options, placeholder = "انتخاب کنید", disabled, ariaLabel, pill = false, className = "" }: {
  value: string;
  onChange: (v: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  /** حالت کپسولی و کوچک برای فیلترها */
  pill?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; up: boolean } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const current = options.find((o) => o.value === value);

  const place = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const room = window.innerHeight - r.bottom;
    const up = room < 260 && r.top > room;
    setPos({ top: up ? r.top - 6 : r.bottom + 6, left: r.left, width: Math.max(r.width, 160), up });
  };

  useLayoutEffect(() => { if (open) place(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.target instanceof Node && (btn.current?.contains(e.target) || list.current?.contains(e.target))) return;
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
    if (open) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const openList = () => { setActive(Math.max(0, options.findIndex((o) => o.value === value))); setOpen(true); };
  const pick = (v: string) => { onChange(v); setOpen(false); btn.current?.focus(); };

  const onKey = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); openList(); }
      return;
    }
    // اسکیپ فقط لیست را ببندد، نه مودال/کشوی بالادستی
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(options.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === "Home") { e.preventDefault(); setActive(0); }
    else if (e.key === "End") { e.preventDefault(); setActive(options.length - 1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (options[active]) pick(options[active].value); }
    else if (e.key === "Tab") setOpen(false);
  };

  return (
    <>
      <button
        ref={btn} type="button" disabled={disabled} onClick={() => (open ? setOpen(false) : openList())} onKeyDown={onKey}
        role="combobox" aria-expanded={open} aria-haspopup="listbox" aria-controls={id} aria-label={ariaLabel}
        className={`field flex items-center justify-between gap-2 text-start disabled:cursor-not-allowed disabled:opacity-60 ${
          pill ? "w-auto max-w-[190px] rounded-full! py-2! ps-3.5! pe-3! text-[11.5px]" : ""} ${open ? "border-mint/55! shadow-[0_0_0_4px_rgba(200,25,63,0.1)]" : ""} ${className}`}
      >
        <span className={`min-w-0 truncate ${current ? "" : "text-mist/70"}`}>{current?.label ?? placeholder}</span>
        <ChevronDown size={pill ? 13 : 15} className={`shrink-0 text-mist transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && pos && createPortal(
        <ul
          ref={list} id={id} role="listbox"
          style={{ position: "fixed", left: pos.left, width: pos.width, ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }), zIndex: 200 }}
          className="scroll-thin max-h-64 overflow-y-auto rounded-2xl border border-navy/12 bg-panel p-1.5 shadow-[0_18px_50px_-12px_rgba(0,0,0,0.45)]"
        >
          {options.map((o, i) => (
            <li
              key={o.value} role="option" aria-selected={o.value === value}
              onPointerEnter={() => setActive(i)} onClick={() => pick(o.value)}
              className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-[12.5px] font-bold transition-colors ${
                i === active ? "bg-mint/10 text-navy-deep" : "text-navy"} ${o.value === value ? "text-mint" : ""}`}
            >
              <span className="min-w-0 truncate">{o.label}</span>
              {o.value === value && <Check size={14} className="shrink-0" />}
            </li>
          ))}
        </ul>,
        document.body,
      )}
    </>
  );
}

/** رنگ ثابت برای هر نام (آواتار کارشناس‌ها) */
const OWNER_COLORS = ["#c8193f", "#0b3d59", "#d97706", "#008a76", "#6d4ab5", "#3d6b8c"];
export const colorFor = (name: string) => {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return OWNER_COLORS[h % OWNER_COLORS.length];
};
