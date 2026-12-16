import { Loader2 } from "lucide-react";

/** نوار فشردهٔ وضعیت بک‌لینک/رپورتاژ در ستون سئوی کارت کشف — یک خط، بد شکست متن */
export function DiscoveryOffpageActivity({
  mode,
  title = "بک‌لینک و رپورتاژ",
}: {
  mode: "discovery_scan" | "enrichment";
  title?: string;
}) {
  const sub = mode === "discovery_scan" ? "در حال تکمیل" : "در حال تحلیل";
  return (
    <div
      className="flex w-full min-w-0 items-center gap-1.5 rounded-md border border-sky/20 bg-sky/8 px-1.5 py-1 dark:bg-sky/10"
      role="status"
      aria-live="polite"
      title={`${title} · ${sub}`}
    >
      <Loader2 size={11} className="shrink-0 animate-spin text-sky-soft motion-reduce:animate-none" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-[10px] font-extrabold leading-none text-sky-soft">{title}</span>
      <span className="shrink-0 whitespace-nowrap text-[9px] font-bold leading-none text-sky-soft/85">{sub}</span>
    </div>
  );
}