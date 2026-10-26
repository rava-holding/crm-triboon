import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useInView } from "framer-motion";
import { Check, X } from "lucide-react";
import { cn } from "../utils/cn";
import { faNum } from "../lib/format";
import { useApp, type ToastTone } from "../store";
import type { StageId } from "../lib/data";
import { STAGE_FLOW } from "../lib/data";

/* ═══ موشن رویی ═══ */

export const Reveal: React.FC<{
  children: React.ReactNode;
  delay?: number;
  y?: number;
  className?: string;
  once?: boolean;
}> = ({ children, delay = 0, y = 24, className, once = true }) => (
  <motion.div
    className={className}
    initial={{ opacity: 0, y }}
    whileInView={{ opacity: 1, y: 0 }}
    viewport={{ once, margin: "-32px" }}
    transition={{ duration: 0.7, delay, ease: [0.22, 1, 0.36, 1] }}
  >
    {children}
  </motion.div>
);

/* ═══ شمارنده ═══ */

export const CountUp: React.FC<{
  to: number;
  duration?: number;
  decimals?: number;
  className?: string;
}> = ({ to, duration = 1300, decimals = 0, className }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "-20px" });
  const [val, setVal] = useState(0);

  useEffect(() => {
    if (!inView) return;
    let raf = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setVal(to * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, to, duration]);

  return (
    <span ref={ref} className={cn("fa-tnum", className)}>
      {faNum(val.toFixed(decimals).replace(/\.0+$/, ""))}
    </span>
  );
};

/* ═══ حلقهٔ امتیاز ═══ */

export const scoreTier = (s: number) =>
  s >= 85 ? "#008a76" : s >= 70 ? "#d97706" : "#e11d48";

export const ScoreRing: React.FC<{ score: number; size?: number; className?: string }> = ({
  score,
  size = 56,
  className,
}) => {
  const stroke = 5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const hex = scoreTier(score);
  return (
    <span
      className={cn("relative grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e6eef3" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={hex}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          whileInView={{ strokeDashoffset: c * (1 - score / 100) }}
          viewport={{ once: true }}
          transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1], delay: 0.15 }}
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center">
        <span className="text-[15px] font-extrabold text-navy-deep fa-tnum leading-none">
          {faNum(score)}
        </span>
      </span>
    </span>
  );
};

/* ═══ چیپ رنگی ═══ */

export const Chip: React.FC<{
  hex: string;
  soft: string;
  children: React.ReactNode;
  ping?: boolean;
  icon?: React.ReactNode;
  className?: string;
}> = ({ hex, soft, children, ping, icon, className }) => (
  <span
    className={cn(
      "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold",
      className
    )}
    style={{ color: hex, background: soft, border: `1px solid ${hex}26` }}
  >
    {ping ? (
      <span className="relative flex size-1.5">
        <span
          className="absolute inline-flex size-full animate-ping rounded-full opacity-60"
          style={{ background: hex }}
        />
        <span className="relative inline-flex size-1.5 rounded-full" style={{ background: hex }} />
      </span>
    ) : (
      icon
    )}
    {children}
  </span>
);

/* ═══ تیکر لاتین ═══ */

export const Kicker: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className,
}) => (
  <span className={cn("kicker ltr text-mint", className)}>{children}</span>
);

/* ═══ آواتار با حروف اول ═══ */

const AVATAR_BGS = ["#0b3d59", "#004557", "#3d6b8c", "#006b5c", "#a01130", "#71717a99"];

export const AvatarInitial: React.FC<{ name: string; size?: number; className?: string }> = ({
  name,
  size = 44,
  className,
}) => {
  const words = name.split(" ");
  const initial = (words[0]?.[0] ?? "ن") + (words[1] ? "‌" : "");
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const bg = AVATAR_BGS[h % (AVATAR_BGS.length - 1)];
  return (
    <span
      className={cn("grid shrink-0 place-items-center rounded-2xl text-white", className)}
      style={{
        width: size,
        height: size,
        background: `linear-gradient(150deg, ${bg}, ${bg}cc)`,
        boxShadow: "inset 0 1px 0 rgba(255,255,255,.2), 0 6px 14px -6px rgba(0,45,74,.35)",
        fontSize: size * 0.35,
        fontWeight: 800,
      }}
    >
      {initial}
    </span>
  );
};

/* ═══ نقطه‌های مرحلهٔ پایپ‌لاین ═══ */

export const StageDots: React.FC<{ stage: StageId; className?: string }> = ({ stage, className }) => {
  if (stage === "lost") return <span className="text-[10px] font-bold text-rose-soft">خروج از چرخه</span>;
  const idx = STAGE_FLOW.indexOf(stage);
  return (
    <span className={cn("flex items-center gap-1", className)} aria-hidden>
      {STAGE_FLOW.map((s, i) => (
        <span
          key={s}
          className="size-1.5 rounded-full transition-colors"
          style={{ background: i <= idx ? "#c8193f" : "#e2e8f0" }}
        />
      ))}
    </span>
  );
};

/* ═══ نوار اعتماد ═══ */

export const Meter: React.FC<{ value: number; hex: string; className?: string }> = ({
  value,
  hex,
  className,
}) => (
  <span className={cn("block h-1.5 w-full overflow-hidden rounded-full bg-surface", className)}>
    <motion.span
      className="block h-full rounded-full"
      style={{ background: hex }}
      initial={{ width: 0 }}
      whileInView={{ width: `${value}%` }}
      viewport={{ once: true }}
      transition={{ duration: 1, ease: [0.22, 1, 0.36, 1], delay: 0.2 }}
    />
  </span>
);

/* ═══ هاست توست ═══ */

const TOAST_HEX: Record<ToastTone, string> = {
  growth: "#008a76",
  mint: "#c8193f",
  gold: "#d97706",
  rose: "#e11d48",
  vio: "#0b3d59",
};

/* ذرات جشن — فقط برای توست‌های موفقیت */
const BURST_HEX = ["#008a76", "#f59e0b", "#c8193f", "#0b3d59", "#006b5c"];
const BURST = Array.from({ length: 14 }, (_, i) => {
  const angle = (i / 14) * Math.PI * 2 + (i % 3) * 0.35;
  const dist = 46 + (i % 4) * 18;
  return {
    x: Math.cos(angle) * dist,
    y: Math.sin(angle) * dist * 0.75,
    r: i * 47,
    size: 4 + (i % 3) * 2.5,
    hex: BURST_HEX[i % BURST_HEX.length],
  };
});

const ConfettiBurst: React.FC = () => (
  <span className="pointer-events-none absolute inset-0 overflow-visible" aria-hidden>
    {BURST.map((b, i) => (
      <motion.span
        key={i}
        className="absolute left-1/2 top-1/2 rounded-[3px]"
        style={{ width: b.size, height: b.size, background: b.hex }}
        initial={{ x: 0, y: 0, opacity: 0.95, scale: 1, rotate: 0 }}
        animate={{ x: b.x, y: b.y, opacity: 0, scale: 0.4, rotate: b.r }}
        transition={{ duration: 1, ease: [0.12, 0.86, 0.35, 1] }}
      />
    ))}
  </span>
);

export const ToastHost: React.FC = () => {
  const { toasts, dismissToast } = useApp();
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(84px+env(safe-area-inset-bottom))] z-[90] flex flex-col items-center gap-2 px-4 md:bottom-8">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="glass-strong pointer-events-auto relative flex w-full max-w-md items-start gap-3 rounded-2xl px-4 py-3"
          >
            {t.tone === "growth" && <ConfettiBurst />}
            <span
              className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-white"
              style={{ background: TOAST_HEX[t.tone] }}
            >
              <Check size={13} strokeWidth={3} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-bold text-navy-deep">{t.text}</span>
              {t.sub && <span className="mt-0.5 block text-[11.5px] font-medium text-mist">{t.sub}</span>}
            </span>
            <button
              onClick={() => dismissToast(t.id)}
              className="grid size-6 shrink-0 place-items-center rounded-md text-mist transition hover:bg-surface hover:text-navy"
              aria-label="بستن"
            >
              <X size={13} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};

/* ═══ برچسب فیلد ═══ */

export const FieldLabel: React.FC<{
  children: React.ReactNode;
  hint?: string;
  required?: boolean;
  className?: string;
}> = ({ children, hint, required, className }) => (
  <span className={cn("mb-2 flex items-baseline gap-2", className)}>
    <span className="text-[13px] font-extrabold text-navy-deep">
      {children}
      {required && <span className="text-mint"> *</span>}
    </span>
    {hint && <span className="text-[10.5px] font-medium text-mist">{hint}</span>}
  </span>
);
