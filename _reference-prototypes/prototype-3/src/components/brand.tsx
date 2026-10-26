import React from "react";
import { cn } from "../utils/cn";

/* ─── نشان تریبون: دو حلقهٔ درهم — استعارهٔ «تهاتر» دو سو ─── */

export const TriboonMark: React.FC<{ size?: number; className?: string }> = ({
  size = 40,
  className,
}) => (
  <span
    className={cn("grid shrink-0 place-items-center rounded-2xl", className)}
    style={{
      width: size,
      height: size,
      background: "linear-gradient(145deg, #d42a50 0%, #c8193f 55%, #a01130 130%)",
      boxShadow: "0 10px 22px -8px rgba(200,25,63,.55), inset 0 1px 0 rgba(255,255,255,.25)",
    }}
    aria-hidden
  >
    <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 64 64" fill="none">
      <circle cx="25" cy="39" r="13" stroke="#fff" strokeWidth="6.5" />
      <circle cx="39" cy="25" r="13" stroke="#fff" strokeWidth="6.5" opacity=".9" />
    </svg>
  </span>
);

export const TriboonWordmark: React.FC<{ compact?: boolean; className?: string }> = ({
  compact = false,
  className,
}) => (
  <span className={cn("flex items-center gap-2.5", className)}>
    <TriboonMark size={compact ? 34 : 40} />
    <span className="flex flex-col leading-none">
      <span className="text-[20px] font-extrabold tracking-tight text-navy-deep">
        تریبون
        <span className="text-mint">.</span>
      </span>
      {!compact && (
        <span className="mt-1 text-[10px] font-bold text-mist">پلتفرم هوشمند مدیریت تهاتر</span>
      )}
    </span>
  </span>
);
