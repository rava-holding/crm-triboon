import type { ReactNode } from "react";

/** لوگوی منبع‌های کشف (SVG درون‌خطی)؛ منبعی که لوگو ندارد null برمی‌گرداند. */
const LOGOS: Record<string, ReactNode> = {
  google: (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  ),
  torob: (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <path d="M77.6 30.9A36 36 0 1 1 56.3 18.5" fill="none" stroke="#E91F34" strokeWidth="13" strokeLinecap="round" />
      <path d="M24 78A36 36 0 0 1 24 30" fill="none" stroke="#BE1022" strokeWidth="13" strokeLinecap="round" opacity=".55" />
      <path d="M64 24C62 12 70 6 78 8c2 10-4 18-14 16z" fill="#4C9A2A" />
      <path d="M70 30c0-10 10-14 20-12 0 10-8 16-20 12z" fill="#6DBB22" />
    </svg>
  ),
  ai: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M11 2l2.3 6.4L19.7 11l-6.4 2.3L11 19.7l-2.3-6.4L2.3 11l6.4-2.6z" fill="#7C5CFF" />
      <path d="M19 14.5l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z" fill="#B39DFF" />
    </svg>
  ),
  emalls: (
    <svg viewBox="0 0 40 40" aria-hidden="true" fill="#FF5A52">
      <rect x="5" y="5" width="30" height="7.5" rx="3.75" />
      <rect x="5" y="16.25" width="23" height="7.5" rx="3.75" />
      <rect x="5" y="27.5" width="30" height="7.5" rx="3.75" />
    </svg>
  ),
};

export function SourceLogo({ source, size = 16 }: { source: string; size?: number }) {
  const logo = LOGOS[source.startsWith("ai:") ? "ai" : source];
  if (!logo) return null;
  return <span className="inline-grid shrink-0 place-items-center overflow-hidden rounded-full bg-white p-[2px]" style={{ width: size, height: size }}>{logo}</span>;
}
