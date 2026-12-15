import { cloneElement, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type InputHTMLAttributes, type ReactElement, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { X, CheckCircle2, AlertTriangle, Info, Sparkles, Moon, Sun, ChevronDown, Check, PanelRight, Maximize2, Plus, Search as SearchIcon, Loader2, Phone, CircleHelp } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { faNum, fmtAmountWords, isMobilePhone, parseToman, suggestAmounts, squashKey, telegramLink, whatsappLink } from "@triboon/shared";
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
  const color = score >= 80 ? "var(--color-growth)" : score >= 60 ? "var(--color-gold-deep)" : "var(--color-sky-soft)";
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
/** عکس‌های پروفایل کاربران؛ بر اساس نام کاربر پیدا می‌شود تا همهٔ جاهایی که فقط نام دارند هم عکس را نشان دهند. */
export function useAvatarMap() {
  const q = useQuery({ queryKey: ["avatars"], queryFn: () => api<{ id: string; name: string; at: number; photo: boolean; pick: number | null }[]>("/avatars"), staleTime: 5 * 60_000, retry: false });
  return new Map((q.data ?? []).map((a) => [a.name.trim(), a]));
}

/** حرف اول نام؛ حرف فارسی با اتصال‌دهندهٔ صفرعرض به شکل آغازین نوشته می‌شود («هـ» نه «ه» که شبیه «۰» است). */
export const initialOf = (name: string) => {
  const ch = name.trim().charAt(0);
  return /[\u0620-\u064A\u067E-\u06D3]/.test(ch) ? `${ch}\u200d` : ch.toUpperCase();
};

/** تعداد آواتارهای پیش‌فرض در public/avatars (ساخته با scripts/gen-avatars.mjs). */
export const DEFAULT_AVATARS = 48;
/** هش ساده و ثابت از نام: هر کاربر همیشه همان آواتار پیش‌فرض را می‌گیرد. */
export const defaultAvatarIndex = (name: string) => {
  let h = 2166136261;
  for (const ch of name.trim()) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
  return (h >>> 0) % DEFAULT_AVATARS;
};

/** tip=false وقتی آواتار داخل دکمه‌ای است که خودش تولتیپ دارد (وگرنه دو تولتیپ روی هم می‌افتند).
 *  کاربر بدون عکس، آواتار پیش‌فرض (سبک Notion، ثابت از روی نام) روی زمینهٔ رنگی ملایم می‌گیرد؛ اگر تصویر بالا نیامد، حرف اول. */
export function Avatar({ name, color, size = 30, tip = true }: { name: string; color: string; size?: number; tip?: boolean }) {
  const hit = useAvatarMap().get(name.trim());
  const [broken, setBroken] = useState(false);
  const [defBroken, setDefBroken] = useState(false);
  if (hit?.photo && !broken) {
    return (
      <img src={`/api/avatars/${hit.id}?v=${hit.at}`} alt={name} title={tip ? name : undefined} width={size} height={size} onError={() => setBroken(true)}
        className="inline-block shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
    );
  }
  if (!defBroken && name.trim()) {
    return (
      <img src={`/avatars/n-${String(hit?.pick ?? defaultAvatarIndex(name)).padStart(2, "0")}.svg`} alt={name} title={tip ? name : undefined} width={size} height={size} loading="lazy" onError={() => setDefBroken(true)}
        className="inline-block shrink-0 rounded-full object-cover" style={{ width: size, height: size, background: `color-mix(in srgb, ${color} 24%, white)` }} />
    );
  }
  return (
    <span
      className="inline-grid shrink-0 place-items-center rounded-full font-extrabold text-white"
      style={{ width: size, height: size, background: color, fontSize: size / 2.4 }}
      title={tip ? name : undefined}
    >
      {initialOf(name)}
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
  warning: { bg: "border-gold/40", icon: <AlertTriangle size={17} className="shrink-0 text-gold-deep" /> },
  danger: { bg: "border-rose-soft/35", icon: <AlertTriangle size={17} className="text-rose-soft" /> },
  info: { bg: "border-navy/15", icon: <Info size={17} className="text-vio" /> },
  brand: { bg: "border-mint/30", icon: <Sparkles size={17} className="text-mint" /> },
};

function ToastItem({ id, text, tone }: { id: string; text: string; tone: ToastTone }) {
  const { dismissToast } = useApp();
  useEffect(() => {
    const t = setTimeout(() => dismissToast(id), tone === "danger" || tone === "warning" ? 7000 : 3600);
    return () => clearTimeout(t);
  }, [id, dismissToast, tone]);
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
    <div aria-live="polite" aria-relevant="additions" className="pointer-events-none fixed bottom-20 left-4 right-4 z-[300] flex flex-col items-center gap-2 sm:bottom-6 sm:left-6 sm:right-auto sm:w-[360px] sm:items-stretch">
      <AnimatePresence>
        {toasts.map((t) => <ToastItem key={t.id} {...t} />)}
      </AnimatePresence>
    </div>
  );
}

/* ---------- مودال ---------- */
/* ---------- لایه‌های باز (مودال/کشو): Escape فقط بالاترین لایه را می‌بندد و فوکوس بعد از بستن برمی‌گردد ---------- */
const layers: number[] = [];
let layerSeq = 0;
function useLayer(open: boolean, onClose: () => void, box?: React.RefObject<HTMLElement | null>) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const id = ++layerSeq;
    layers.push(id);
    const prev = document.activeElement as HTMLElement | null;
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || layers.at(-1) !== id) return;
      e.preventDefault();
      close.current();
    };
    window.addEventListener("keydown", h);
    // اگر محتوای لایه خودش فیلدی را فوکوس نکرد، فوکوس به خود لایه برود تا Tab داخلش بچرخد
    const t = setTimeout(() => { const el = box?.current; if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true }); }, 60);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", h);
      const i = layers.indexOf(id);
      if (i >= 0) layers.splice(i, 1);
      if (prev?.isConnected) prev.focus({ preventScroll: true });
    };
  }, [open, box]);
}

export function Modal({
  open,
  onClose,
  children,
  wide = false,
  label,
  fixedChrome = false,
  panelClassName = "",
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  label?: string;
  fixedChrome?: boolean;
  panelClassName?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  useLayer(open, onClose, box);
  useEffect(() => {
    if (!open || !fixedChrome) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [open, fixedChrome]);
  const width = wide ? "sm:max-w-2xl" : "sm:max-w-lg";
  const shell = fixedChrome
    ? `relative flex max-h-[min(92dvh,100dvh)] w-full flex-col overflow-hidden rounded-t-3xl outline-none border border-navy/10 bg-panel shadow-2xl sm:rounded-3xl ${wide ? "sm:max-w-[42rem]" : "sm:max-w-lg"} ${panelClassName}`
    : `relative max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl outline-none border border-navy/10 bg-panel p-5 shadow-2xl sm:rounded-3xl sm:p-6 ${width} ${panelClassName}`;
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[90] flex items-end justify-center bg-slate-950/45 backdrop-blur-[3px] sm:items-center sm:p-4 sm:pb-[max(1rem,env(safe-area-inset-bottom))]"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            ref={box} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}
            initial={{ opacity: 0, y: 60, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 40, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 340, damping: 32 }}
            className={shell}
          >
            {!fixedChrome && (
              <button type="button" onClick={onClose} aria-label="بستن" className="absolute left-4 top-4 grid size-8 place-items-center rounded-full bg-surface text-mist transition hover:bg-navy/10 hover:text-navy">
                <X size={16} />
              </button>
            )}
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** دکمهٔ جمع‌وجور برای باز کردن یک پنجره؛ بدون آیکون رنگی و بدون سایه. `compact` فقط عنوان است و توضیح در تولتیپ می‌ماند. */
export function QuietCard({ icon, title, meta, onClick, compact = false }: { icon: ReactNode; title: string; meta: string; onClick: () => void; compact?: boolean }) {
  if (compact) {
    return (
      <HoverTip text={meta}>
        <button type="button" onClick={onClick} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-navy/10 bg-surface/70 px-2 py-0.5 text-start transition hover:border-navy/25 hover:bg-surface">
          <span className="shrink-0 text-mist">{icon}</span>
          <span className="text-[11px] font-extrabold text-navy-deep">{title}</span>
        </button>
      </HoverTip>
    );
  }
  return (
    <button type="button" onClick={onClick} className="flex h-full w-full min-w-0 items-center gap-2.5 rounded-2xl border border-navy/8 bg-panel px-3 py-2 text-start transition hover:border-navy/20 hover:bg-surface">
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-surface text-mist">{icon}</span>
      <span className="min-w-0">
        <span className="block truncate text-[12px] font-extrabold text-navy-deep">{title}</span>
        <span className="block truncate text-[10.5px] font-bold text-mist">{meta}</span>
      </span>
    </button>
  );
}

/* ---------- حالت نمایش جزئیات: کشوی کناری یا مودال (ماندگار در مرورگر) ---------- */
export type DetailMode = "drawer" | "modal";
const MODE_KEY = "tb_detail_mode";
const modeListeners = new Set<() => void>();
const readMode = (): DetailMode => {
  try { return localStorage.getItem(MODE_KEY) === "drawer" ? "drawer" : "modal"; } catch { return "modal"; }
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
export function Drawer({ open, onClose, children, wide = false, profile = false }: { open: boolean; onClose: () => void; children: ReactNode; wide?: boolean; /** ~640px supplier intelligence */ profile?: boolean }) {
  const mode = useDetailMode();
  const panel = useRef<HTMLDivElement>(null);
  useLayer(open, onClose, profile ? panel : undefined);
  useEffect(() => {
    if (!profile || !open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [open, profile]);
  const profileProps = profile ? {
    ref: panel, role: "dialog", "aria-modal": true, "aria-label": "جزئیات تأمین‌کننده", tabIndex: -1,
  } : {};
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
              {...profileProps}
              initial={{ opacity: 0, y: 40, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 30, scale: 0.97 }}
              transition={{ type: "spring", stiffness: 340, damping: 32 }}
              className={`flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-ink shadow-2xl sm:rounded-3xl sm:border sm:border-navy/10 ${profile ? "h-[min(90dvh,50rem)] outline-none sm:max-w-3xl" : wide ? "sm:max-w-[min(1120px,95vw)]" : "sm:max-w-2xl"}`}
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
            {...profileProps}
            initial={{ x: "100%", y: 0 }}
            animate={{ x: 0, y: 0 }}
            exit={{ x: "100%", y: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 34 }}
            className={`fixed inset-y-0 start-0 z-[86] flex w-full flex-col overflow-hidden bg-ink shadow-2xl sm:border-e sm:border-navy/10 max-sm:inset-x-0 max-sm:top-10 max-sm:rounded-t-3xl max-sm:pb-[env(safe-area-inset-bottom)] ${profile ? "max-w-[min(680px,100vw)] outline-none" : "max-w-[min(480px,100vw)]"}`}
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

export function EmptyHint({ icon, text, onClick, className = "" }: { icon: ReactNode; text: string; onClick?: () => void; className?: string }) {
  const inner = (
    <>
      <span className="text-mist/50">{icon}</span>
      <p className="text-[11.5px] font-bold text-mist">{text}</p>
    </>
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick}
        className={`grid w-full place-items-center gap-2 rounded-2xl border-2 border-dashed border-navy/12 px-4 py-8 text-center transition hover:border-mint/35 hover:bg-mint/[0.04] focus-visible:outline-2 focus-visible:outline-mint ${className}`}>
        {inner}
      </button>
    );
  }
  return (
    <div className={`grid place-items-center gap-2 rounded-2xl border-2 border-dashed border-navy/12 px-4 py-8 text-center ${className}`}>
      {inner}
    </div>
  );
}

/** برچسب فیلد: `required` ستارهٔ قرمز می‌گذارد، «اختیاری» کنار برچسب می‌آید و `hint` راهنمای کوتاه زیر فیلد است (کنار برچسب نمی‌شکند و ردیف‌ها را ناهم‌تراز نمی‌کند). */
export function Field({ label, error, hint, tip, required, optional, children }: { label: string; error?: string; hint?: string; tip?: string; required?: boolean; optional?: boolean; children: ReactNode }) {
  const isOptional = !required && (optional || hint === "اختیاری");
  const helper = hint && hint !== "اختیاری" ? hint : null;
  // کلیک روی متن برچسب نباید اولین دکمهٔ داخل فیلد را بزند (مثلاً اولین گزینهٔ ChipChoice)
  const swallowLabelClick = (e: React.MouseEvent<HTMLLabelElement>) => {
    const t = e.target as HTMLElement;
    if (!t.closest("input, select, textarea, button, a, [role=radio], [role=option]") && e.currentTarget.querySelector("button")) e.preventDefault();
  };
  return (
    <label className="block" onClick={swallowLabelClick}>
      <span className="mb-1.5 block text-[12px] font-extrabold text-navy">
        {tip ? <span title={tip} className="cursor-help underline decoration-dotted decoration-mist/60 underline-offset-4">{label}</span> : label}
        {required && <span className="ms-1 text-rose-soft" aria-hidden="true" title="الزامی">*</span>}
        {isOptional && <span className="ms-1 text-[10.5px] font-bold text-mist">(اختیاری)</span>}
      </span>
      {children}
      {helper && <span className="mt-1.5 block text-[10.5px] font-bold leading-5 text-mist">{helper}</span>}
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

/** فیلد مبلغ: واحد داخل کادر است نه در برچسب. با onPick، حین تایپ مبلغ‌های پیشنهادی (عدد × ۱۰^k) مثل دیوار نشان داده می‌شود. */
export function MoneyInput({ className = "", suffix = "تومان", onPick, ...rest }: InputHTMLAttributes<HTMLInputElement> & { suffix?: string; onPick?: (digits: string) => void }) {
  const typed = onPick ? parseToman(String(rest.value ?? "")) : 0;
  const options = onPick ? suggestAmounts(typed) : [];
  return (
    <div>
      <div className="relative">
        <input inputMode="numeric" dir="ltr" {...rest} className={`field pr-16 text-left ${className}`} />
        <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-[11.5px] font-extrabold text-mist">{suffix}</span>
      </div>
      {onPick && options.length > 0 && (
        <div className="mt-2" aria-label="مبلغ‌های پیشنهادی">
          <p className="mb-1.5 text-[10.5px] font-extrabold text-mist">مبلغ را انتخاب کنید</p>
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {options.map((v) => (
              <button key={v} type="button" onClick={() => onPick(String(v))}
                className="shrink-0 whitespace-nowrap rounded-full border border-navy/10 bg-surface/70 px-3 py-1 text-[11px] font-extrabold text-navy hover:bg-mint/10 hover:text-mint-deep">
                {fmtAmountWords(v)}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** نوار دکمه‌های پایین فرم؛ `fixed` برای فوتر `Modal` با `fixedChrome`، وگرنه چسبان به انتهای اسکرول. */
export function FormActions({ children, fixed = false, className }: { children: ReactNode; fixed?: boolean; className?: string }) {
  if (fixed) {
    return <div className={["flex flex-col gap-2 sm:flex-row sm:items-stretch [&_.btn-triboon]:min-h-11", className].filter(Boolean).join(" ")}>{children}</div>;
  }
  return (
    <div className="sticky -bottom-5 z-10 -mx-5 -mb-5 flex gap-2.5 border-t border-navy/10 bg-panel/95 px-5 py-3 backdrop-blur sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6">
      {children}
    </div>
  );
}

/** پله‌های اولویت: رنگ پس‌زمینه از توکن‌های prio-*؛ روی کهربایی همیشه متن تیره، روی بقیه متنِ هم‌جهتِ سطح (ink) برای کنتراست در هر دو تم. */
export const PRIORITY_BG: Record<string, string> = { low: "bg-prio-low", medium: "bg-prio-medium", high: "bg-prio-high", urgent: "bg-prio-urgent" };
export const PRIORITY_FG: Record<string, string> = { low: "text-ink", medium: "text-ink", high: "text-slate-900", urgent: "text-white" };
/** نمایش فشردهٔ اولویت در فهرست‌ها (Chip) */
export const PRIORITY_TONE: Record<string, string> = { low: "sky", medium: "growth", high: "gold", urgent: "rose" };
/** انتخاب تک‌گزینه‌ای به‌شکل نوار قطعه‌ای؛ نشانگر انتخاب با انیمیشن بین گزینه‌ها می‌لغزد. با allowClear کلیک دوباره انتخاب را برمی‌دارد. */
export function ChipChoice({ value, onChange, options, ariaLabel, allowClear, tone }: {
  value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; ariaLabel: string; allowClear?: boolean; tone?: "priority";
}) {
  const n = options.length;
  const idx = options.findIndex((o) => o.value === value);
  const rtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
  return (
    <div className="relative flex gap-0.5 rounded-full border border-navy/12 bg-surface/40 p-0.5" role="radiogroup" aria-label={ariaLabel}>
      <span aria-hidden="true"
        className={`pointer-events-none absolute inset-y-0.5 start-0.5 rounded-full shadow-sm transition-[transform,background-color,opacity] duration-300 ease-(--ease-spring-soft) motion-reduce:transition-none ${idx < 0 ? "opacity-0" : "opacity-100"} ${tone === "priority" ? PRIORITY_BG[value] ?? "bg-growth" : "bg-mint"}`}
        style={{ width: `calc((100% - 4px - ${(n - 1) * 2}px) / ${n})`, transform: `translateX(${(rtl ? -1 : 1) * Math.max(idx, 0) * 100}%) translateX(${(rtl ? -1 : 1) * Math.max(idx, 0) * 2}px)` }} />
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => onChange(on && allowClear ? "" : o.value)}
            className={`relative z-10 flex-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[11.5px] font-extrabold transition-colors duration-200 ${on ? (tone === "priority" ? PRIORITY_FG[o.value] : "text-white") : "text-navy/75 hover:text-navy"}`}>
            {o.label}
          </button>
        );
      })}
    </div>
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
/** avatar: نام فرد؛ اگر باشد آواتار او کنار گزینه نشان داده می‌شود. */
/** چپِ لیست شناور زیر یک دکمه: در راست‌به‌چپ لبهٔ راست لیست با لبهٔ راست دکمه هم‌تراز می‌شود تا روی نوار کناری نیفتد؛ همیشه داخل صفحه می‌ماند. */
function popLeft(r: DOMRect, width: number) {
  const rtl = document.documentElement.dir === "rtl";
  return Math.max(8, Math.min(rtl ? r.right - width : r.left, window.innerWidth - width - 8));
}

export type SelectOption = { value: string; label: string; description?: string; avatar?: string };

export function Select({ value, onChange, options, placeholder = "انتخاب کنید", disabled, ariaLabel, pill = false, className = "", iconTrigger, openOnHover = false }: {
  value: string;
  onChange: (v: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  /** حالت کپسولی و کوچک برای فیلترها */
  pill?: boolean;
  className?: string;
  /** به‌جای فیلد، فقط یک دکمهٔ گردِ آیکونی نشان می‌دهد که لیست را باز می‌کند (title همان گزینهٔ انتخاب‌شده است). */
  iconTrigger?: React.ReactNode;
  /** با رفتن ماوس روی فیلد لیست باز و با خروج ماوس بسته می‌شود (فقط ماوس؛ پیش‌فرض روشن). */
  openOnHover?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const hoverTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hoverIn = (e: React.PointerEvent) => {
    if (!openOnHover || e.pointerType !== "mouse" || disabled) return;
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => { if (!open) openList(); }, 120);
  };
  const hoverOut = (e: React.PointerEvent) => {
    if (!openOnHover || e.pointerType !== "mouse") return;
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setOpen(false), 220);
  };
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
    const width = Math.max(r.width, 160);
    setPos({ top: up ? r.top - 6 : r.bottom + 6, left: popLeft(r, width), width, up });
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
        ref={btn} type="button" disabled={disabled} onClick={(e) => (open && (!openOnHover || e.detail === 0) ? setOpen(false) : openList())} onPointerEnter={hoverIn} onPointerLeave={hoverOut} onKeyDown={onKey}
        role="combobox" aria-expanded={open} aria-haspopup="listbox" aria-controls={id} aria-label={ariaLabel ?? (current?.label || placeholder)}
        className={iconTrigger
          ? `grid size-8 shrink-0 place-items-center rounded-full bg-surface text-mist transition hover:bg-vio hover:text-ink disabled:cursor-not-allowed disabled:opacity-60 ${open ? "ring-2 ring-mint/55" : ""} ${className}`
          : `field flex items-center justify-between gap-2 text-start disabled:cursor-not-allowed disabled:opacity-60 ${
          pill ? "w-auto max-w-[190px] rounded-full! py-2! ps-3.5! pe-3! text-[11.5px]" : ""} ${open ? "border-mint/55! shadow-[0_0_0_4px_rgba(200,25,63,0.1)]" : ""} ${className}`}
      >
        {iconTrigger ?? (<>
          <span className={`min-w-0 truncate ${current ? "" : "text-mist"}`}>{current?.label ?? placeholder}</span>
          <ChevronDown size={pill ? 13 : 15} className={`shrink-0 text-mist transition-transform ${open ? "rotate-180" : ""}`} />
        </>)}
      </button>
      {open && pos && createPortal(
        <ul
          ref={list} id={id} role="listbox" onPointerEnter={hoverIn} onPointerLeave={hoverOut}
          style={{ position: "fixed", left: pos.left, width: pos.width, ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }), zIndex: 200 }}
          className="scroll-thin max-h-80 overflow-y-auto rounded-2xl border border-navy/12 bg-panel p-1.5 shadow-[0_18px_50px_-12px_rgba(0,0,0,0.45)]"
        >
          {options.map((o, i) => (
            <li
              key={o.value} role="option" aria-selected={o.value === value}
              onPointerEnter={() => setActive(i)} onClick={() => pick(o.value)}
              className={`flex cursor-pointer items-start justify-between gap-2 rounded-xl px-3 py-2 text-[12.5px] font-bold transition-colors ${
                i === active ? "bg-mint/10 text-navy-deep" : "text-navy"} ${o.value === value ? "text-mint" : ""}`}
            >
              {o.avatar && <Avatar name={o.avatar} color={colorFor(o.avatar)} size={22} />}
              <span className="min-w-0 flex-1">
                <span className={o.description ? "block" : "block truncate"}>{o.label}</span>
                {o.description && <span className="mt-0.5 block text-[10.5px] font-medium leading-5 text-mist">{o.description}</span>}
              </span>
              {o.value === value && <Check size={14} className="shrink-0" />}
            </li>
          ))}
        </ul>,
        document.body,
      )}
    </>
  );
}

/** پنل شناور زیر یک دکمه (مثل پنل فیلتر ClickUp). با بیرون‌کلیک، Esc یا اسکرول بسته می‌شود؛ لیست‌های Select داخلش (role=listbox) بیرون حساب نمی‌شوند. */
/** موقعیت پنل شناور نسبت به anchor با flip عمودی و جلوگیری از خروج از viewport */
function placeFloating(anchor: HTMLElement, panelH: number, width: number, gap = 8) {
  const r = anchor.getBoundingClientRect();
  const w = Math.min(width, window.innerWidth - 16);
  const below = window.innerHeight - r.bottom - gap;
  const above = r.top - gap;
  const up = below < panelH && above > below;
  const left = popLeft(r, w);
  const top = up ? Math.max(8, r.top - gap) : r.bottom + gap;
  return { top, left, w, up, transform: up ? "translateY(-100%)" as const : undefined };
}

export function Popover({ open, onClose, anchor, children, width = 400, label, surfaceClassName = "" }: {
  open: boolean; onClose: () => void; anchor: React.RefObject<HTMLElement | null>; children: ReactNode; width?: number; label?: string;
  surfaceClassName?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; w: number; up?: boolean } | null>(null);
  const place = () => {
    const el = anchor.current;
    if (!el) return;
    const p = placeFloating(el, box.current?.offsetHeight ?? 240, width);
    setPos({ top: p.top, left: p.left, w: p.w, up: p.up });
  };
  useLayoutEffect(() => { if (open) place(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const t = e.target;
      if (!(t instanceof Node)) return;
      if (box.current?.contains(t) || anchor.current?.contains(t)) return;
      if (t instanceof Element && t.closest("[role=listbox]")) return;
      onClose();
    };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    const scroll = (e: Event) => { if (!(e.target instanceof Node && box.current?.contains(e.target)) && !(e.target instanceof Element && e.target.closest("[role=listbox]"))) place(); };
    window.addEventListener("pointerdown", outside);
    window.addEventListener("keydown", esc);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", scroll, true);
    return () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", esc);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", scroll, true);
    };
  }, [open]);
  if (!open || !pos) return null;
  return createPortal(
    <div ref={box} role="dialog" aria-label={label} style={{ position: "fixed", top: pos.top, left: pos.left, width: pos.w, zIndex: 150, ...(pos.up ? { transform: "translateY(-100%)" } : {}) }}
      className={`popover max-h-[min(70vh,22rem)] overflow-y-auto scroll-thin rounded-2xl border bg-panel p-3 shadow-[0_18px_50px_-12px_rgba(0,0,0,0.5)] ${surfaceClassName || "border-navy/12"}`}>
      {children}
    </div>,
    document.body,
  );
}

/** راهنمای قابل کلیک/لمس: Tooltip کوتاه + Popover برای جزئیات (Design System) */
const helpPopoverModeFrame: Record<string, string> = {
  fast: "border-mint/35 bg-mint/[0.07]",
  standard: "border-sky/35 bg-sky/[0.07]",
  professional: "border-gold/40 bg-gold/[0.08]",
  smart: "border-growth/40 bg-growth/[0.08]",
};

const helpPopoverModeBorder: Record<string, string> = {
  fast: "border-mint/45 ring-2 ring-mint/15",
  standard: "border-sky/45 ring-2 ring-sky/15",
  professional: "border-gold/50 ring-2 ring-gold/20",
  smart: "border-growth/50 ring-2 ring-growth/20",
};

export function HelpPopover({
  shortHint,
  title,
  detail,
  modeHelp,
  label = "راهنما",
  className = "",
  modeKey,
  technicalDetail,
}: {
  shortHint: string;
  title?: string;
  detail?: string;
  modeHelp?: { what: string; research: string; costTime: string; when: string };
  label?: string;
  className?: string;
  /** برای انتخابگر حالت کشف — کادر پاپ‌اور به همان حالت رنگ می‌گیرد */
  modeKey?: "fast" | "standard" | "professional" | "smart";
  technicalDetail?: string;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const frame = modeKey ? helpPopoverModeFrame[modeKey] : "border-navy/12 bg-panel";
  return (
    <>
      <HoverTip text={shortHint}>
        <button ref={btn} type="button" aria-label={label} aria-expanded={open}
          onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}
          className={`grid size-6 shrink-0 place-items-center rounded-md text-gold transition hover:text-gold-deep dark:text-gold dark:hover:text-gold ${className}`}>
          <CircleHelp size={14} strokeWidth={2.25} className="text-gold dark:text-gold" />
        </button>
      </HoverTip>
      <Popover open={open} onClose={() => setOpen(false)} anchor={btn} width={modeKey ? 360 : 320} label={title ?? label}
        surfaceClassName={modeKey ? helpPopoverModeBorder[modeKey] : ""}>
        <div className={`-m-3 mb-0 rounded-t-2xl border-b p-3 ${frame}`}>
          {title && <p className="text-[12px] font-black text-navy-deep">{title}</p>}
          {modeKey && <p className="mt-1 text-[10px] font-extrabold text-mist">این توضیح مخصوص دکمهٔ «؟» همین ستون است — نه حالت‌های دیگر.</p>}
        </div>
        <div className="space-y-2.5 pt-3">
          {modeHelp ? (
            <>
              <section>
                <h4 className="text-[10px] font-black text-mist">کاربرد</h4>
                <p className="mt-0.5 text-[11px] font-bold leading-6 text-navy">{modeHelp.what}</p>
              </section>
              <section>
                <h4 className="text-[10px] font-black text-mist">عمق تحقیق</h4>
                <p className="mt-0.5 text-[11px] font-bold leading-6 text-navy">{modeHelp.research}</p>
              </section>
              <section className="rounded-xl border border-gold/25 bg-gold/[0.06] px-2.5 py-2 dark:bg-gold/[0.09]">
                <h4 className="text-[10px] font-black text-gold-deep dark:text-gold">هزینه و زمان</h4>
                <p className="mt-0.5 text-[11px] font-bold leading-6 text-navy">{modeHelp.costTime}</p>
              </section>
              <section>
                <h4 className="text-[10px] font-black text-mist">کی مناسب است؟</h4>
                <p className="mt-0.5 text-[11px] font-bold leading-6 text-navy">{modeHelp.when}</p>
              </section>
            </>
          ) : detail ? (
            <p className="text-[11px] font-bold leading-6 text-navy">{detail}</p>
          ) : null}
          {technicalDetail ? (
            <details className="mt-2.5 rounded-xl border border-navy/10 bg-surface/40 px-2.5 py-2">
              <summary className="cursor-pointer text-[10px] font-extrabold text-mist">جزئیات فنی تحلیل</summary>
              <p className="mt-1.5 text-[10px] font-bold leading-5 text-navy/85">{technicalDetail}</p>
            </details>
          ) : null}
        </div>
      </Popover>
    </>
  );
}

/** انتخاب‌گر قابل‌جست‌وجو؛ اگر گزینه‌ای با این نام نبود، با onCreate می‌شود همان لحظه ساخت (مثلاً محصول یا شرکت تازه). */
export function Combobox({ value, onChange, options, onCreate, createNoun = "مورد", emptyLabel, placeholder = "انتخاب کنید", ariaLabel, disabled, iconTrigger, openOnHover = false }: {
  value: string; onChange: (v: string, label?: string) => void; options: SelectOption[];
  onCreate?: (name: string) => Promise<SelectOption>;
  createNoun?: string; emptyLabel?: string; placeholder?: string; ariaLabel?: string; disabled?: boolean;
  /** به‌جای فیلد، فقط یک دکمهٔ گرد آیکونی نشان می‌دهد که همین لیست جست‌وجوپذیر را باز می‌کند. */
  iconTrigger?: ReactNode;
  /** پیش‌فرض: فقط کلیک. با true، هاور ماوس هم لیست را باز می‌کند (نه لمس). */
  openOnHover?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const hoverTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hoverIn = (e: React.PointerEvent) => {
    if (!openOnHover || e.pointerType !== "mouse" || disabled) return;
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setOpen(true), 120);
  };
  const hoverOut = (e: React.PointerEvent) => {
    if (!openOnHover || e.pointerType !== "mouse") return;
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => { if (!input.current?.value) setOpen(false); }, 220);
  };
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; up: boolean } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const current = options.find((o) => o.value === value);

  const key = squashKey(q);
  const filtered = key ? options.filter((o) => squashKey(o.label).includes(key)) : options;
  const exact = key ? options.some((o) => squashKey(o.label) === key) : true;
  const canCreate = !!onCreate && q.trim().length >= 2 && !exact;
  const rows: { value: string; label: string; create?: boolean }[] = [
    ...(emptyLabel && !key ? [{ value: "", label: emptyLabel }] : []),
    ...filtered.slice(0, 80),
    ...(canCreate ? [{ value: "__create__", label: q.trim(), create: true }] : []),
  ];

  const place = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const room = window.innerHeight - r.bottom;
    const up = room < 320 && r.top > room;
    { const width = Math.max(r.width, 260); setPos({ top: up ? r.top - 6 : r.bottom + 6, left: popLeft(r, width), width, up }); }
  };
  useLayoutEffect(() => { if (open) { place(); setTimeout(() => input.current?.focus(), 0); } }, [open]);
  useEffect(() => { setActive(0); }, [q, open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.target instanceof Node && (btn.current?.contains(e.target) || box.current?.contains(e.target))) return;
      setOpen(false);
    };
    const onScroll = (e: Event) => { if (!(e.target instanceof Node && box.current?.contains(e.target))) setOpen(false); };
    window.addEventListener("pointerdown", close);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, true);
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("resize", place); window.removeEventListener("scroll", onScroll, true); };
  }, [open]);

  const finish = () => { setOpen(false); setQ(""); setErr(null); btn.current?.focus(); };
  const pickRow = async (r: (typeof rows)[number]) => {
    if (!r.create) { onChange(r.value, r.label); finish(); return; }
    if (!onCreate) return;
    setBusy(true); setErr(null);
    try { const o = await onCreate(r.label); onChange(o.value, o.label); finish(); }
    catch (e) { setErr(e instanceof Error ? e.message : "افزودن انجام نشد"); }
    finally { setBusy(false); }
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(rows.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); if (rows[active] && !busy) void pickRow(rows[active]); }
    else if (e.key === "Tab") setOpen(false);
  };

  return (
    <>
      <button ref={btn} type="button" disabled={disabled} onClick={(e) => setOpen((o) => (openOnHover && e.detail !== 0 ? true : !o))} onPointerEnter={hoverIn} onPointerLeave={hoverOut}
        role="combobox" aria-expanded={open} aria-haspopup="listbox" aria-controls={id} aria-label={ariaLabel}
        className={iconTrigger
          ? `grid size-9 shrink-0 place-items-center rounded-full bg-surface text-mist transition hover:bg-vio hover:text-ink disabled:opacity-60 ${open ? "ring-2 ring-mint/55" : ""}`
          : `field flex items-center justify-between gap-2 text-start disabled:cursor-not-allowed disabled:opacity-60 ${open ? "border-mint/55! shadow-[0_0_0_4px_rgba(200,25,63,0.1)]" : ""}`}>
        {iconTrigger ?? (<>
          <span className={`min-w-0 truncate ${current ? "" : "text-mist"}`}>{current?.label ?? (emptyLabel && value === "" ? emptyLabel : placeholder)}</span>
          <ChevronDown size={15} className={`shrink-0 text-mist transition-transform ${open ? "rotate-180" : ""}`} />
        </>)}
      </button>
      {open && pos && createPortal(
        <div ref={box} onKeyDown={onKey} onPointerEnter={hoverIn} onPointerLeave={hoverOut}
          style={{ position: "fixed", left: pos.left, width: pos.width, ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }), zIndex: 200 }}
          className="overflow-hidden rounded-2xl border border-navy/12 bg-panel shadow-[0_18px_50px_-12px_rgba(0,0,0,0.45)]">
          <div className="relative border-b border-navy/8 p-2">
            <SearchIcon size={14} className="pointer-events-none absolute right-5 top-1/2 -translate-y-1/2 text-mist/60" />
            <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجو…" aria-label="جست‌وجو در گزینه‌ها"
              className="field rounded-xl! py-2! pr-9! text-[12.5px]" autoComplete="off" />
          </div>
          <ul id={id} role="listbox" className="scroll-thin max-h-60 overflow-y-auto p-1.5">
            {rows.length === 0 && <li className="px-3 py-3 text-center text-[11.5px] font-bold text-mist">موردی پیدا نشد</li>}
            {rows.map((r, i) => (
              <li key={r.value + i} role="option" aria-selected={r.value === value} onPointerEnter={() => setActive(i)} onClick={() => !busy && void pickRow(r)}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-[12.5px] font-bold transition-colors ${i === active ? "bg-mint/10 text-navy-deep" : "text-navy"} ${r.value === value && !r.create ? "text-mint" : ""} ${r.create ? "text-mint-deep" : ""}`}>
                {r.create ? (
                  <span className="flex min-w-0 items-center gap-1.5">{busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}<span className="truncate">افزودن {createNoun} «{r.label}»</span></span>
                ) : <span className="min-w-0 truncate">{r.label}</span>}
                {r.value === value && !r.create && <Check size={14} className="shrink-0" />}
              </li>
            ))}
          </ul>
          {err && <p className="border-t border-rose-soft/20 bg-rose-soft/10 px-3 py-2 text-[11px] font-bold text-rose-deep">{err}</p>}
        </div>,
        document.body,
      )}
    </>
  );
}

/** رنگ ثابت برای هر نام (آواتار کارشناس‌ها) */
const OWNER_COLORS = ["#c8193f", "#0b3d59", "#b45309", "#007d6b", "#6d4ab5", "#3d6b8c"];
export const colorFor = (name: string) => {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return OWNER_COLORS[h % OWNER_COLORS.length];
};

/* ---------- دکمه‌های تماس: تلفن، واتساپ، تلگرام ---------- */
const WaGlyph = ({ size = 15 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12.04 2a9.9 9.9 0 0 0-8.46 15.03L2 22l5.1-1.34A9.9 9.9 0 1 0 12.04 2Zm0 1.8a8.1 8.1 0 1 1-4.13 15.08l-.3-.17-3 .79.8-2.92-.2-.31A8.1 8.1 0 0 1 12.04 3.8Zm-3.2 3.9c-.16 0-.42.06-.64.3-.22.25-.84.82-.84 2s.86 2.32.98 2.48c.12.16 1.67 2.65 4.1 3.6 2.04.8 2.46.64 2.9.6.44-.04 1.42-.58 1.62-1.14.2-.56.2-1.04.14-1.14-.06-.1-.22-.16-.46-.28-.24-.12-1.42-.7-1.64-.78-.22-.08-.38-.12-.54.12-.16.24-.62.78-.76.94-.14.16-.28.18-.52.06-.24-.12-1.02-.38-1.94-1.2-.72-.64-1.2-1.42-1.34-1.66-.14-.24-.02-.37.1-.49.1-.1.24-.28.36-.42.12-.14.16-.24.24-.4.08-.16.04-.3-.02-.42-.06-.12-.54-1.34-.76-1.82-.18-.43-.37-.44-.54-.45h-.46Z" />
  </svg>
);
const TgGlyph = ({ size = 15 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M21.9 4.1a1.2 1.2 0 0 0-1.2-.2L2.6 10.9c-.9.35-.88 1.65.03 1.97l4.4 1.6 1.7 5.3c.2.65 1 .87 1.5.4l2.4-2.3 4.4 3.3c.6.45 1.45.12 1.6-.62l3.1-14.7c.06-.3-.02-.6-.2-.8ZM9.2 13.8l8.9-5.5-6.8 6.7-.3 3-1.8-4.2Z" />
  </svg>
);

/** تماس تلفنی + واتساپ + تلگرام برای یک شمارهٔ نرمال‌شده؛ واتساپ و تلگرام در اپ یا مرورگر باز می‌شوند. */
export function PhoneActions({ phone, display, size = "md", className = "", onDial }: { phone: string; display?: string | null; size?: "sm" | "md"; className?: string; onDial?: () => void }) {
  const btn = size === "sm" ? "size-7" : "size-9";
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`} onClick={stop}>
      <a href={`tel:+98${phone.slice(1)}`} dir="ltr" title="تماس تلفنی" onClick={() => onDial?.()}
        className={`inline-flex items-center gap-1.5 rounded-full font-extrabold ${size === "sm" ? "min-h-7 px-1 text-[12px] text-vio hover:underline" : "btn-triboon px-4 py-2 text-[12.5px]"}`}>
        <Phone size={size === "sm" ? 13 : 14} /> {display ?? phone}
      </a>
      {isMobilePhone(phone) && <a href={whatsappLink(phone)} target="_blank" rel="noopener noreferrer" title="باز کردن در واتساپ" aria-label="واتساپ"
        className={`${btn} grid place-items-center rounded-full bg-[#25D366]/12 text-[#128c7e] transition hover:bg-[#25D366] hover:text-white`}><WaGlyph size={size === "sm" ? 14 : 17} /></a>}
      {isMobilePhone(phone) && <a href={telegramLink(phone)} target="_blank" rel="noopener noreferrer" title="باز کردن در تلگرام" aria-label="تلگرام"
        className={`${btn} grid place-items-center rounded-full bg-[#229ED9]/12 text-[#1b8bbf] transition hover:bg-[#229ED9] hover:text-white`}><TgGlyph size={size === "sm" ? 14 : 17} /></a>}
    </span>
  );
}

/** انتخاب چندتایی با چیپ؛ برای فهرست‌های کوتاه مثل شرکت‌های گروه که همه باید یک‌جا دیده شوند. */
export function MultiChips({ value, onChange, options, ariaLabel }: { value: string[]; onChange: (v: string[]) => void; options: SelectOption[]; ariaLabel?: string }) {
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={ariaLabel}>
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button key={o.value} type="button" onClick={() => toggle(o.value)} aria-pressed={on}
            className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12px] font-extrabold transition ${on ? "border-mint bg-mint text-white" : "border-navy/12 bg-panel text-navy/80 hover:border-mint/50"}`}>
            {on && <Check size={12} />}{o.label}
          </button>
        );
      })}
      {value.length > 1 && <button type="button" onClick={() => onChange([])} className="px-2 text-[11px] font-extrabold text-mist hover:text-rose-soft">پاک‌کردن</button>}
    </div>
  );
}

/**
 * راهنمای شناور با هاور و فوکوس کیبورد؛ جای title بومی مرورگر (دیر و کوچک است). فقط برای توضیح، نه کار اصلی دکمه.
 * در یک portal با موقعیت ثابت رسم می‌شود تا زیر پنجره‌های شناور (Modal/Drawer با overflow) نرود و بریده نشود؛
 * اگر پایین جا نبود به بالای دکمه می‌رود و از لبه‌های صفحه بیرون نمی‌زند. `align` فقط برای سازگاری با کدهای قبلی است.
 */
export function HoverTip({ text, children, side, arrow, delay = 0 }: { text: string; children: ReactElement<{ "aria-describedby"?: string }>; align?: "center" | "start" | "end"; /** top: همیشه بالای عنصر؛ پیش‌فرض خودکار */ side?: "top"; /** پیکان کوچک از کادر به سمت عنصر */ arrow?: boolean; /** تأخیر نمایش به میلی‌ثانیه */ delay?: number }) {
  const id = useId();
  const host = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; up: boolean; ax: number } | null>(null);
  const long = text.length > 48 || text.includes("\n");
  const clearTimer = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };
  const openNow = () => {
    const el = host.current;
    if (!el || el.querySelector("[aria-expanded=true]")) return; // دکمه‌ای که پنل خودش را باز کرده نیازی به توضیح ندارد
    const r = el.getBoundingClientRect();
    const maxW = Math.min(288, window.innerWidth - 24);
    const half = long ? maxW / 2 : Math.min(text.length * 3.4 + 14, maxW / 2);
    const lines = text.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil((line.length * 5.8) / (maxW - 24))), 0);
    const height = lines * 22 + 16;
    const gap = arrow ? 12 : 8; // با پیکان کمی فاصلهٔ بیشتر تا نوک پیکان به عنصر برسد
    const up = side === "top" ? r.top - height - gap > 8 : r.bottom + height + 14 > window.innerHeight;
    const cx = r.left + r.width / 2;
    const x = Math.min(Math.max(cx, half + 8), window.innerWidth - half - 8);
    setTip({ x, y: up ? r.top - gap : r.bottom + gap, up, ax: cx - x });
  };
  const show = () => {
    clearTimer();
    if (delay > 0) timer.current = window.setTimeout(openNow, delay);
    else openNow();
  };
  const hide = () => {
    clearTimer();
    setTip(null);
  };
  useEffect(() => clearTimer, []);
  useEffect(() => {
    if (!tip) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") hide(); };
    window.addEventListener("scroll", hide, true);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("scroll", hide, true); window.removeEventListener("keydown", key); };
  }, [tip]);
  return (
    <span ref={host} className="relative inline-flex" onPointerEnter={show} onPointerLeave={hide} onFocus={show} onBlur={hide} onClickCapture={hide}>
      {cloneElement(children, { "aria-describedby": id })}
      {tip && createPortal(
        <span role="tooltip" id={id} style={{ left: tip.x, top: tip.y, transform: `translate(-50%, ${tip.up ? "-100%" : "0"})` }}
          className={`popover pointer-events-none fixed z-[200] whitespace-pre-line ${long ? "" : "w-max"} max-w-[min(20rem,calc(100vw-24px))] rounded-xl px-3 py-2 text-start text-[11px] font-bold leading-6 text-navy shadow-[0_12px_40px_-10px_rgba(0,0,0,0.45)]`}>
          {text}
          {arrow && (
            <span aria-hidden="true" style={{ left: `calc(50% + ${tip.ax}px)` }}
              className={`absolute size-2.5 -translate-x-1/2 rotate-45 bg-inherit ${tip.up ? "-bottom-[5px] border-b border-e" : "-top-[5px] border-t border-s"} border-[inherit]`} />
          )}
        </span>,
        document.body,
      )}
    </span>
  );
}

/**
 * تولتیپ سراسری: هر عنصری که `title` دارد به‌جای تولتیپ بومی مرورگر (حدود نیم ثانیه تأخیر، ظاهر سیستم‌عامل)
 * فوراً با همان ظاهر پنجره‌های شناور نشان داده می‌شود. هنگام نمایش، title موقتاً برداشته می‌شود تا دوبار دیده نشود
 * و بعد برمی‌گردد تا نام دسترس‌پذیر دکمه‌های فقط‌آیکن از بین نرود.
 */
export function GlobalTips() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; up: boolean } | null>(null);
  useEffect(() => {
    let host: HTMLElement | null = null;
    let saved = "";
    const restore = () => {
      if (host && saved && !host.hasAttribute("title")) host.setAttribute("title", saved);
      host = null; saved = "";
      setTip(null);
    };
    const show = (el: HTMLElement) => {
      const text = el.getAttribute("title")?.trim();
      if (!text) return;
      restore();
      host = el; saved = text;
      el.removeAttribute("title");
      if (!el.hasAttribute("aria-label") && !el.textContent?.trim()) el.setAttribute("aria-label", text);
      const r = el.getBoundingClientRect();
      const up = r.bottom + 48 > window.innerHeight;
      setTip({ text, x: Math.min(Math.max(r.left + r.width / 2, 120), window.innerWidth - 120), y: up ? r.top - 8 : r.bottom + 8, up });
    };
    const target = (e: Event) => (e.target instanceof Element ? (e.target.closest("[title]") as HTMLElement | null) : null);
    const over = (e: Event) => { const el = target(e); if (el && el !== host) show(el); };
    const out = (e: Event) => { if (host && !(e.target instanceof Node && host.contains(e.target) && (e as MouseEvent).relatedTarget instanceof Node && host.contains((e as MouseEvent).relatedTarget as Node))) restore(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") restore(); };
    document.addEventListener("mouseover", over);
    document.addEventListener("focusin", over);
    document.addEventListener("mouseout", out);
    document.addEventListener("focusout", restore);
    document.addEventListener("scroll", restore, true);
    document.addEventListener("keydown", key);
    return () => {
      restore();
      document.removeEventListener("mouseover", over); document.removeEventListener("focusin", over);
      document.removeEventListener("mouseout", out); document.removeEventListener("focusout", restore);
      document.removeEventListener("scroll", restore, true); document.removeEventListener("keydown", key);
    };
  }, []);
  if (!tip) return null;
  return createPortal(
    <div role="tooltip" style={{ left: tip.x, top: tip.y, transform: `translate(-50%, ${tip.up ? "-100%" : "0"})` }}
      className="popover pointer-events-none fixed z-[200] max-w-[240px] rounded-lg px-2.5 py-1.5 text-center text-[11px] font-bold leading-5 text-navy-deep">
      {tip.text}
    </div>,
    document.body,
  );
}

/** اسکلت بارگذاری فهرست‌ها: جای متن «در حال بارگذاری…»؛ ساختار صفحه از اول دیده می‌شود و پرش چیدمان نداریم. */
export function ListSkeleton({ rows = 5, className = "" }: { rows?: number; className?: string }) {
  return (
    <div role="status" aria-label="در حال بارگذاری" className={`space-y-2 ${className}`}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex animate-pulse items-center gap-3 rounded-2xl border border-navy/6 bg-surface/30 p-3.5">
          <span className="size-8 shrink-0 rounded-full bg-surface" />
          <span className="min-w-0 flex-1 space-y-2">
            <span className="block h-2.5 rounded-full bg-surface" style={{ width: `${55 + ((i * 17) % 35)}%` }} />
            <span className="block h-2 w-2/5 rounded-full bg-surface/70" />
          </span>
          <span className="hidden h-6 w-20 rounded-full bg-surface sm:block" />
        </div>
      ))}
      <span className="sr-only">در حال بارگذاری…</span>
    </div>
  );
}
