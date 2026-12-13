import { useMemo, useState } from "react";

/** لوگوی کوچک سایت از پروکسی API؛ lazy، با حرف اول دامنه به‌عنوان fallback. */
export function SiteFavicon({ domain, size = 22, className = "" }: { domain: string; size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  const letter = useMemo(() => (domain.replace(/^www\./i, "")[0] ?? "?").toUpperCase(), [domain]);
  const src = `/api/site-favicon?domain=${encodeURIComponent(domain)}`;

  if (failed) {
    return (
      <span
        className={`grid shrink-0 place-items-center rounded-lg bg-navy/8 text-[10px] font-black text-navy/70 ${className}`}
        style={{ width: size, height: size }}
        aria-hidden
      >
        {letter}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`shrink-0 rounded-lg bg-white object-contain ring-1 ring-navy/10 ${className}`}
      style={{ width: size, height: size }}
    />
  );
}