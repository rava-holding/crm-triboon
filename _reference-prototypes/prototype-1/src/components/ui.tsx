import { AnimatePresence, motion } from "framer-motion";
import {
  Beef,
  Code2,
  Armchair,
  Mic,
  Package,
  Plane,
  Printer,
  Store,
  Truck,
  X,
  CheckCircle2,
  Info,
  AlertTriangle,
  Sparkles,
} from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { cn } from "@/utils/cn";
import { fa, initials } from "@/lib/format";

/* ------------------------------- Tone ------------------------------- */

export type Tone = "mint" | "growth" | "gold" | "vio" | "rose" | "sky" | "navy" | "mist";

export const TONE: Record<Tone, { fg: string; bg: string; bd: string; solid: string }> = {
  mint: { fg: "#c8193f", bg: "rgba(200,25,63,0.08)", bd: "rgba(200,25,63,0.24)", solid: "#c8193f" },
  growth: { fg: "#008a76", bg: "rgba(0,138,118,0.09)", bd: "rgba(0,138,118,0.26)", solid: "#008a76" },
  gold: { fg: "#d97706", bg: "rgba(245,158,11,0.12)", bd: "rgba(217,119,6,0.28)", solid: "#f59e0b" },
  vio: { fg: "#0b3d59", bg: "rgba(11,61,89,0.07)", bd: "rgba(11,61,89,0.22)", solid: "#0b3d59" },
  rose: { fg: "#e11d48", bg: "rgba(225,29,72,0.08)", bd: "rgba(225,29,72,0.24)", solid: "#e11d48" },
  sky: { fg: "#3d6b8c", bg: "rgba(61,107,140,0.1)", bd: "rgba(61,107,140,0.26)", solid: "#3d6b8c" },
  navy: { fg: "#004557", bg: "rgba(0,69,87,0.06)", bd: "rgba(0,69,87,0.18)", solid: "#004557" },
  mist: { fg: "#5b6472", bg: "rgba(91,100,114,0.08)", bd: "rgba(91,100,114,0.2)", solid: "#5b6472" },
};

/* ------------------------------ Buttons ------------------------------ */

export function Btn({
  children,
  variant = "primary",
  size = "md",
  className,
  ...rest
}: {
  children: ReactNode;
  variant?: "primary" | "ghost" | "soft" | "danger" | "success";
  size?: "sm" | "md" | "lg";
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const sizes = {
    sm: "h-8 px-3 text-[11px]",
    md: "h-10 px-4 text-xs",
    lg: "h-12 px-6 text-sm",
  } as const;
  const variants = {
    primary: "btn-triboon",
    ghost: "btn-ghost",
    soft: "inline-flex items-center justify-center gap-2 rounded-full font-bold transition active:scale-[0.98] bg-ink-2 text-navy border border-[rgba(0,45,74,0.08)] hover:bg-surface",
    danger:
      "inline-flex items-center justify-center gap-2 rounded-full font-bold transition active:scale-[0.98] text-white bg-[#e11d48] hover:bg-[#be123c] shadow-[0_10px_24px_-14px_rgba(225,29,72,0.7)]",
    success:
      "inline-flex items-center justify-center gap-2 rounded-full font-bold transition active:scale-[0.98] text-white bg-[#008a76] hover:bg-[#006b5c] shadow-[0_10px_24px_-14px_rgba(0,138,118,0.7)]",
  } as const;
  return (
    <button
      {...rest}
      className={cn("shrink-0 disabled:opacity-40 disabled:pointer-events-none", sizes[size], variants[variant], className)}
    >
      {children}
    </button>
  );
}

/* ------------------------------- Chips ------------------------------- */

export function GlowChip({
  tone = "navy",
  children,
  ping = false,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  ping?: boolean;
  className?: string;
}) {
  const t = TONE[tone];
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-extrabold", className)}
      style={{ color: t.fg, background: t.bg, borderColor: t.bd }}
    >
      <span className="relative inline-flex h-1.5 w-1.5 rounded-full" style={{ background: t.solid, color: t.solid }}>
        {ping && <span className="ping-dot absolute inset-0 rounded-full" />}
      </span>
      {children}
    </span>
  );
}

export function Pill({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-lg bg-surface/70 px-2 py-1 text-[10px] font-bold text-mist", className)}>
      {children}
    </span>
  );
}

/* ------------------------------- Cards ------------------------------- */

export function Card({
  children,
  className,
  strong,
  hover,
}: {
  children: ReactNode;
  className?: string;
  strong?: boolean;
  hover?: boolean;
}) {
  return (
    <div
      className={cn(
        strong ? "glass-strong" : "glass",
        hover && "card-hover",
        "rounded-2xl",
        className
      )}
    >
      {children}
    </div>
  );
}

export function SectionHeader({
  kicker,
  title,
  desc,
  tone = "mint",
  icon,
}: {
  kicker?: string;
  title: string;
  desc?: string;
  tone?: Tone;
  icon?: ReactNode;
}) {
  const t = TONE[tone];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <GlowChip tone={tone} ping>
          {kicker ?? "SECTION"}
        </GlowChip>
        <span className="h-px flex-1 bg-gradient-to-l from-transparent via-[rgba(0,45,74,0.14)] to-transparent" />
      </div>
      <div className="flex items-start gap-3">
        {icon && (
          <span
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border"
            style={{ color: t.fg, background: t.bg, borderColor: t.bd }}
          >
            {icon}
          </span>
        )}
        <div className="min-w-0">
          <h2 className="text-xl font-extrabold leading-tight text-slate-900 md:text-2xl">{title}</h2>
          {desc && <p className="mt-1 text-xs leading-6 text-mist md:text-[13px]">{desc}</p>}
        </div>
      </div>
    </div>
  );
}

/* ----------------------------- Score ring ---------------------------- */

export function ScoreRing({ score, size = 52, label }: { score: number; size?: number; label?: string }) {
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  const color = score >= 88 ? "#008a76" : score >= 72 ? "#f59e0b" : "#3d6b8c";
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(0,45,74,0.1)" strokeWidth={4} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={4}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c - (c * score) / 100 }}
          transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <span className="text-[13px] font-extrabold tabular-nums text-navy-deep">{fa(score)}</span>
      </div>
      {label && <span className="sr-only">{label}</span>}
    </div>
  );
}

/* ------------------------------ Avatar ------------------------------- */

export function Avatar({
  name,
  color = "#0b3d59",
  size = 30,
  ring,
}: {
  name: string;
  color?: string;
  size?: number;
  ring?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-full font-extrabold text-white",
        ring && "ring-2 ring-white"
      )}
      style={{ width: size, height: size, background: color, fontSize: size * 0.36 }}
      title={name}
    >
      {initials(name)}
    </span>
  );
}

/* ------------------------------ Progress ----------------------------- */

export function Bar({ value, tone = "mint", height = 6 }: { value: number; tone?: Tone; height?: number }) {
  return (
    <div className="w-full overflow-hidden rounded-full bg-surface" style={{ height }}>
      <motion.div
        className="h-full rounded-full"
        style={{ background: TONE[tone].solid }}
        initial={{ width: 0 }}
        animate={{ width: `${Math.min(100, value)}%` }}
        transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
      />
    </div>
  );
}

/* --------------------------- Sheet / Modal --------------------------- */

export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-6">
          <motion.div
            className="absolute inset-0 bg-[rgba(0,35,52,0.42)] backdrop-blur-[3px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            initial={{ y: "100%", opacity: 0.6, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: "100%", opacity: 0.4 }}
            transition={{ type: "spring", damping: 32, stiffness: 320 }}
            className={cn(
              "relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-[0_-10px_50px_rgba(0,35,52,0.25)] sm:rounded-3xl sm:shadow-[0_30px_80px_rgba(0,35,52,0.3)]",
              wide ? "sm:max-w-3xl" : "sm:max-w-lg"
            )}
          >
            <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-surface sm:hidden" />
            <div className="flex items-start gap-3 border-b border-[rgba(0,45,74,0.08)] px-5 py-4">
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-base font-extrabold text-slate-900">{title}</h3>
                {subtitle && <p className="mt-0.5 line-clamp-2 text-[11px] leading-5 text-mist">{subtitle}</p>}
              </div>
              <button
                onClick={onClose}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface/70 text-mist transition hover:bg-surface hover:text-navy"
                aria-label="بستن"
              >
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
            {footer && (
              <div className="border-t border-[rgba(0,45,74,0.08)] bg-ink-2/70 px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/* ------------------------------- Toasts ------------------------------ */

const TOAST_ICON: Record<Tone, ReactNode> = {
  mint: <Sparkles size={15} />,
  growth: <CheckCircle2 size={15} />,
  gold: <Info size={15} />,
  rose: <AlertTriangle size={15} />,
  sky: <Info size={15} />,
  vio: <Info size={15} />,
  navy: <Info size={15} />,
  mist: <Info size={15} />,
};

const BURST_COLORS = ["#008a76", "#f59e0b", "#c8193f", "#0b3d59", "#006b5c"];
const BURST = Array.from({ length: 16 }, (_, i) => {
  const angle = (i / 16) * Math.PI * 2 + (i % 3) * 0.35;
  const dist = 50 + (i % 4) * 18;
  return {
    x: Math.cos(angle) * dist,
    y: Math.sin(angle) * dist * 0.75,
    r: i * 47,
    size: 4 + (i % 3) * 2.5,
    color: BURST_COLORS[i % BURST_COLORS.length],
  };
});

function ConfettiBurst() {
  return (
    <span className="pointer-events-none absolute inset-0 overflow-visible" aria-hidden>
      {BURST.map((b, i) => (
        <motion.span
          key={i}
          className="absolute right-6 top-1/2 rounded-[3px]"
          style={{ width: b.size, height: b.size, background: b.color }}
          initial={{ x: 0, y: 0, opacity: 0.95, scale: 1, rotate: 0 }}
          animate={{ x: -b.x, y: b.y, opacity: 0, scale: 0.4, rotate: b.r }}
          transition={{ duration: 1, ease: [0.12, 0.86, 0.35, 1] }}
        />
      ))}
    </span>
  );
}

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: { id: string; title: string; detail?: string; tone: Tone; celebrate?: boolean }[];
  onDismiss: (id: string) => void;
}) {
  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-[calc(9.5rem+env(safe-area-inset-bottom))] z-[90] flex flex-col items-center gap-2 sm:inset-x-auto sm:bottom-6 sm:left-6 sm:items-start">
      <AnimatePresence>
        {toasts.map((t) => {
          const tone = TONE[t.tone];
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: 18, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94, y: 8 }}
              className="pointer-events-auto relative flex w-full max-w-sm items-start gap-3 rounded-2xl border bg-white/95 p-3.5 shadow-[0_18px_44px_-18px_rgba(0,35,52,0.4)] backdrop-blur-xl"
              style={{ borderColor: tone.bd }}
            >
              {t.celebrate && <ConfettiBurst />}
              <span
                className="grid h-8 w-8 shrink-0 place-items-center rounded-xl"
                style={{ background: tone.bg, color: tone.fg }}
              >
                {TOAST_ICON[t.tone]}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-extrabold text-slate-900">{t.title}</p>
                {t.detail && <p className="mt-0.5 text-[11px] leading-5 text-mist">{t.detail}</p>}
              </div>
              <button onClick={() => onDismiss(t.id)} className="text-mist/70 transition hover:text-navy">
                <X size={13} />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------ Fields ------------------------------- */

export function Label({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="mb-1.5 flex items-baseline justify-between gap-2">
      <label className="text-[11px] font-extrabold text-navy">{children}</label>
      {hint && <span className="text-[10px] text-mist">{hint}</span>}
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
  required,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  required?: boolean;
}) {
  return (
    <div>
      <Label hint={hint}>
        {label}
        {required && <span className="ms-1 text-mint">*</span>}
      </Label>
      {children}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  desc,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  desc?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex w-full items-center gap-3 rounded-2xl border border-[rgba(0,45,74,0.08)] bg-white p-3 text-right transition hover:border-[rgba(0,45,74,0.18)]"
    >
      <span
        className="relative h-5 w-9 shrink-0 rounded-full transition"
        style={{ background: checked ? "#c8193f" : "#d8e1e8" }}
      >
        <motion.span
          layout
          transition={{ type: "spring", damping: 26, stiffness: 420 }}
          className="absolute top-0.5 h-4 w-4 rounded-full bg-white shadow"
          style={{ right: checked ? 2 : 18 }}
        />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-extrabold text-navy">{label}</span>
        {desc && <span className="mt-0.5 block text-[10px] leading-4 text-mist">{desc}</span>}
      </span>
    </button>
  );
}

/* --------------------------- Category icon --------------------------- */

const ICONS = {
  mic: Mic,
  plane: Plane,
  beef: Beef,
  booth: Store,
  print: Printer,
  code: Code2,
  chair: Armchair,
  truck: Truck,
  package: Package,
} as const;

export function CategoryIcon({ icon, size = 18 }: { icon: string; size?: number }) {
  const C = ICONS[icon as keyof typeof ICONS] ?? Package;
  return <C size={size} strokeWidth={2} />;
}

/* ------------------------------ Reveal ------------------------------- */

export function Reveal({
  children,
  delay = 0,
  className,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}
