import { useQuery } from "@tanstack/react-query";
import { BarChart3 } from "lucide-react";
import { faNum } from "@triboon/shared";
import { api } from "../lib/api";
import { shortModel } from "../lib/scoring";
import { fmtUsd } from "./DiscoveryPlan";
import { EmptyHint, ListSkeleton } from "./ui";

interface Row {
  source: string; suggested: number; approved: number; rejected: number; saved: number; pending: number; won: number;
  approveRate: number | null; avgScore: number | null; runs: number; found: number; avgMs: number | null; errors: number; costUsd: number;
}

const NAMES: Record<string, string> = { torob: "ترب", emalls: "ایمالز", google: "گوگل", serpapi: "گوگل", web: "جست‌وجوی هوشمند", custom: "سفارشی" };
const label = (src: string) => NAMES[src] ?? (src.startsWith("ai:") ? `هوش مصنوعی · ${shortModel(src.slice(3))}` : src.startsWith("agent:") ? `ایجنت ${src.slice(6)}` : src);
const secs = (ms: number | null) => (ms == null ? "—" : `${faNum((ms / 1000).toFixed(1)).replace(".", "٫")} ثانیه`);

/** بازخورد کشف: هر منبع یا مدل چه پیشنهاد داده و کارشناسان با آن‌ها چه کرده‌اند؛ برای تنظیم منبع‌ها و وزن‌ها. */
export function DiscoveryStats() {
  const q = useQuery({ queryKey: ["discovery", "stats"], queryFn: () => api<{ days: number; rows: Row[] }>("/discovery/stats"), staleTime: 60_000 });
  return (
    <section className="glass space-y-3 rounded-3xl p-5">
      <header className="flex items-center gap-2">
        <BarChart3 size={15} className="text-vio" />
        <h3 className="text-[14px] font-black text-navy-deep">عملکرد منبع‌ها</h3>
        <span className="text-[10.5px] font-bold text-mist">{q.data ? `${faNum(q.data.days)} روز گذشته` : ""}</span>
      </header>
      <p className="text-[10.5px] font-bold leading-5 text-mist">کدام منبع یا مدل کاندیدهایی آورده که کارشناسان تأیید کرده‌اند یا به توافق رسیده؛ با سرعت، خطا و هزینه. هر چه نرخ تأیید بالاتر، آن منبع به نیاز شما نزدیک‌تر است.</p>
      {q.isPending ? <ListSkeleton rows={3} /> : !q.data?.rows.length ? <EmptyHint icon={<BarChart3 size={18} />} text="هنوز کشفی انجام نشده تا آماری باشد" /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-start text-[11.5px] font-bold">
            <thead className="text-[10px] text-mist">
              <tr className="text-start">
                {["منبع", "پیشنهاد", "نرخ تأیید", "معامله", "میانگین امتیاز", "سرعت", "خطا", "هزینه"].map((h) => <th key={h} className="px-2 py-1.5 text-start font-extrabold">{h}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-navy/8">
              {q.data.rows.map((r) => (
                <tr key={r.source} className="text-navy">
                  <td className="px-2 py-2 font-extrabold text-navy-deep">{label(r.source)}</td>
                  <td className="px-2 py-2">{faNum(r.suggested)}</td>
                  <td className="px-2 py-2">{r.approveRate == null ? "—" : `${faNum(r.approveRate)}٪`} <span className="text-[10px] text-mist">({faNum(r.approved)} از {faNum(r.approved + r.rejected)})</span></td>
                  <td className="px-2 py-2">{faNum(r.won)}</td>
                  <td className="px-2 py-2">{r.avgScore == null ? "—" : faNum(r.avgScore)}</td>
                  <td className="px-2 py-2">{secs(r.avgMs)}</td>
                  <td className={`px-2 py-2 ${r.errors ? "text-rose-deep" : ""}`}>{faNum(r.errors)}{r.runs ? <span className="text-[10px] text-mist"> از {faNum(r.runs)}</span> : null}</td>
                  <td className="px-2 py-2" dir="ltr">{r.costUsd > 0 ? fmtUsd(r.costUsd) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
