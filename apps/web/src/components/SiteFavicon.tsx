import { useState } from "react";

type Props = { domain: string; size?: number; className?: string };

export function SiteFavicon(props: Props) {
  return <Icon key={props.domain} {...props} />;
}

/** حرف دامنه تا بارگذاری موفق یا در نبود آیکون، بدون جابه‌جایی محتوا. */
function Icon({ domain, size = 22, className = "" }: Props) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  return (
    <span
      className={`relative grid shrink-0 place-items-center overflow-hidden rounded-lg bg-vio/10 text-xs font-black text-vio ring-1 ring-navy/10 ${className}`}
      style={{ width: size, height: size }}
      aria-hidden
    >
      {state !== "ready" && (domain.replace(/^www\./i, "")[0] ?? "?").toUpperCase()}
      {state !== "failed" && (
        <img
          src={`/api/site-favicon?domain=${encodeURIComponent(domain)}`}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          onLoad={() => setState("ready")}
          onError={() => setState("failed")}
          className={`absolute inset-0 size-full bg-white object-contain dark:bg-slate-200 ${state === "ready" ? "" : "opacity-0"}`}
        />
      )}
    </span>
  );
}
