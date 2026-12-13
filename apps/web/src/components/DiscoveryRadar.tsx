import { useEffect, useState } from "react";
import { CheckCircle2, Radio } from "lucide-react";
import { faNum, type JobProgress } from "@triboon/shared";
import { SiteFavicon } from "./SiteFavicon";

/** A poll can include a whole committed batch. Reveal its actual rows in order. */
export function useFinalizedCount(id: string, count: number, reduce: boolean) {
  const [frame, setFrame] = useState({ id, count });
  const current = frame.id === id ? Math.min(frame.count, count) : 0;
  useEffect(() => {
    if (reduce || frame.id !== id || frame.count > count) {
      setFrame({ id, count: reduce || frame.id === id ? count : 0 });
      return;
    }
    if (current >= count) return;
    const timer = setTimeout(() => setFrame({ id, count: current + 1 }), count - current > 10 ? 60 : 280);
    return () => clearTimeout(timer);
  }, [id, count, current, reduce, frame.id, frame.count]);
  return reduce ? count : current;
}

const ticks = Array.from({ length: 60 }, (_, i) => (
  <path key={i} d={i % 5 ? "M100 6v2" : "M100 4v6"} transform={`rotate(${i * 6} 100 100)`} />
));

function dot(domain: string, i: number) {
  const hash = [...domain].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0);
  const a = (hash % 360 + i * 137.5) * Math.PI / 180;
  const r = 51 + hash % 25;
  return { cx: 100 + r * Math.cos(a), cy: 100 + r * Math.sin(a) };
}

export function DiscoveryRadar({ progress, count, requested, live, reduce }: {
  progress: JobProgress; count: number; requested?: number; live: boolean; reduce: boolean;
}) {
  const target = requested && requested > 0 ? requested : null;
  const fraction = target ? Math.min(count / target, 1) : 0;
  const confirmed = progress.finalized?.slice(0, count) ?? [];
  const last = confirmed.at(-1);
  const scanning = live && fraction < 1;
  const label = `${faNum(count)}${target ? ` از ${faNum(target)}` : ""} سایت نهایی`;
  return (
    <section aria-label="رادار کشف" className="relative isolate overflow-hidden rounded-2xl bg-[#042934] p-3 text-white shadow-sm">
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_50%_37%,#096463,transparent_72%)]" />
      <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-[#adcfda]">
        <h4 className="flex items-center gap-1.5 font-extrabold text-[#b8fff0]"><Radio size={15} /> رادار کشف</h4>
        <span>{scanning ? "در حال بررسی" : fraction === 1 ? "هدف تکمیل شد" : "پایان بررسی"}</span>
      </div>
      <div role="img" aria-label={label} className="relative mx-auto my-1 aspect-square w-full max-w-[190px]" dir="ltr">
        <svg viewBox="0 0 200 200" className="absolute inset-0 size-full" fill="none" stroke="#7eeed8" aria-hidden>
          <g opacity=".55">{ticks}</g>
          <g opacity=".24" strokeWidth=".85">
            {[45, 59, 73, 85].map((r) => <circle key={r} cx="100" cy="100" r={r} />)}
            <path d="M100 15v170M15 100h170M40 40l120 120M40 160 160 40" />
          </g>
          <circle cx="100" cy="100" r="85" stroke="#90eedb" strokeOpacity=".22" strokeWidth="4" />
          <circle cx="100" cy="100" r="85" stroke="#63ffce" strokeWidth="4" pathLength="1" strokeDasharray={`${fraction} 1`}
            transform="rotate(-90 100 100)" className="transition-[stroke-dasharray] duration-200 motion-reduce:transition-none" />
          {target && target <= 40 && Array.from({ length: target }, (_, i) =>
            <path key={i} d="M100 12v6" stroke="#06323e" strokeWidth="2" transform={`rotate(${360 * i / target} 100 100)`} />)}
          {progress.recent.slice(-14).map(({ domain }, i) => (
            <circle key={domain} {...dot(domain, i)} r="1.8" stroke="none" fill="#9ad7ff" opacity=".8" />
          ))}
        </svg>
        <div aria-hidden className={`absolute inset-[9%] rounded-full ${scanning && !reduce ? "radar-sweep" : ""}`}
          style={{ background: "conic-gradient(transparent 65%, #51ffc411 76%, #50fbd94d 98.9%, #aaffea 99.8%, transparent)" }} />
        <svg viewBox="0 0 200 200" className="absolute inset-0 size-full" aria-hidden>
          {confirmed.slice(-14).map(({ domain }, i) => (
            <g key={domain} fill="#87ffdb">
              <circle {...dot(domain, i)} r="6" opacity=".2" />
              <circle {...dot(domain, i)} r="2.8" />
            </g>
          ))}
        </svg>
        <div className="absolute inset-[29%] flex flex-col items-center justify-center rounded-full border border-[#6be6ce66] bg-[#052d37] shadow-[0_0_24px_#00f8b92e]" dir="rtl">
          {count > 0 && !reduce && <span key={count} className="discovery-radar-found-pulse absolute inset-0 rounded-full border-2 border-[#64ffd8]" aria-hidden />}
          <span className="text-[11px] font-semibold text-[#bcdee3]">نهایی</span>
          <strong className="text-[28px] leading-8 font-black tabular-nums text-[#9effe1]">{faNum(count)}</strong>
          {target && <span className="text-[11px] font-bold text-white">از {faNum(target)}</span>}
        </div>
      </div>
      <div role="status" aria-atomic="true" className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white/[0.08] px-2.5 py-1.5 text-xs">
        <span className="sr-only">{label}</span>
        {last ? <>
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white"><SiteFavicon domain={last.domain} size={26} /></span>
          <span className="min-w-0 flex-1"><bdi className="block truncate font-bold">{last.name || last.domain}</bdi>
            <bdi dir="ltr" className="block truncate text-end text-[11px] text-[#c5e1e4]">{last.domain}</bdi></span>
          <CheckCircle2 size={17} className="shrink-0 text-[#76fcd5]" />
        </> : <span className="text-center font-bold leading-5 text-[#c5e1e4]">{count ? label : live ? "در انتظار اولین سایت نهایی" : "سایتی نهایی نشد"}</span>}
      </div>
    </section>
  );
}
