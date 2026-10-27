import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Download, Table2, BarChart3 } from "lucide-react";
import {
  addDaysIso, faNum, fmtShort, formatJalali, isoToJalali, jalaliToIso, periodLabel, tehranIsoDate, STAGES,
  type PerformanceReportDto, type PerformanceRow,
} from "@triboon/shared";
import { api } from "../lib/api";
import { useCan } from "../lib/auth";
import { JalaliDateInput } from "../components/JalaliDateInput";
import { Avatar, Chip, colorFor, EmptyHint } from "../components/ui";

type Range = "day" | "week" | "month" | "all" | "custom";
const RANGES: [Range, string][] = [["day", "روز"], ["week", "هفته"], ["month", "ماه"], ["all", "جامع"], ["custom", "سفارشی"]];
const pct = (v: number | null) => (v === null ? "—" : `${faNum(Math.round(v * 100))}٪`);
const jd = (iso: string) => faNum(formatJalali(isoToJalali(iso)));

/** جابه‌جایی روز مرجع به بازهٔ قبل/بعد؛ ماه دقیقاً به اول ماه شمسی قبل/بعد می‌رود. */
const shift = (at: string, range: Range, dir: 1 | -1) => {
  if (range !== "month") return addDaysIso(at, dir * (range === "day" ? 1 : 7));
  const { jy, jm } = isoToJalali(at);
  const m = jm + dir;
  return jalaliToIso({ jy: m < 1 ? jy - 1 : m > 12 ? jy + 1 : jy, jm: m < 1 ? 12 : m > 12 ? 1 : m, jd: 1 });
};

export default function PerformanceTab() {
  const can = useCan();
  const today = tehranIsoDate(new Date());
  const [range, setRange] = useState<Range>("week");
  const [at, setAt] = useState(today);
  const [from, setFrom] = useState(addDaysIso(today, -6));
  const [to, setTo] = useState(today);
  const [table, setTable] = useState(false);
  const [sort, setSort] = useState<keyof PerformanceRow>("calls");

  const qs = `range=${range}&at=${at}${range === "custom" ? `&from=${from}&to=${to}` : ""}`;
  const q = useQuery({ queryKey: ["performance", qs], queryFn: () => api<PerformanceReportDto>(`/reports/performance?${qs}`) });
  const r = q.data;

  const title = useMemo(() => {
    if (!r) return "";
    if (range === "all") return "از ابتدا تا امروز";
    if (range === "day") return jd(r.from);
    if (range === "month") return periodLabel(`${isoToJalali(r.from).jy}-${String(isoToJalali(r.from).jm).padStart(2, "0")}`);
    return `${jd(r.from)} تا ${jd(addDaysIso(r.to, -1))}`;
  }, [r, range]);
  // روزهای بدون داده هم باید در نمودار بیایند، وگرنه هفته‌ای با یک روز فعالیت فقط یک ستون دارد
  const series = useMemo(() => {
    if (!r) return [];
    if (r.granularity !== "day") return r.series;
    const byKey = new Map(r.series.map((x) => [x.key, x]));
    const out: typeof r.series = [];
    for (let d = r.from, n = 0; d < r.to && n < 62; d = addDaysIso(d, 1), n++) out.push(byKey.get(d) ?? { key: d, calls: 0, answered: 0, deals: 0, dealsValue: 0 });
    return out.length ? out : r.series;
  }, [r]);
  // کاربر غیرفعال فقط وقتی در این بازه کاری داشته یا سرنخی هنوز به نامش است در جدول می‌آید
  const rows = useMemo(() => [...(r?.users ?? [])]
    .filter((u) => u.active || u.calls + u.leadsAssigned + u.stageMoves + u.deals + u.activeLeads + u.overdue + u.assignedRequests > 0)
    .sort((a, b) => Number(b[sort] ?? -1) - Number(a[sort] ?? -1)), [r, sort]);

  return (
    <div className="space-y-5">
      <section className="glass flex flex-wrap items-center gap-3 rounded-3xl p-4">
        <div className="flex gap-1.5">
          {RANGES.map(([id, label]) => (
            <button key={id} onClick={() => setRange(id)} className={`rounded-full px-3.5 py-2 text-[12px] font-extrabold transition ${range === id ? "bg-mint/10 text-mint-deep" : "text-navy/75 hover:bg-surface/70"}`}>{label}</button>
          ))}
        </div>
        {(range === "day" || range === "week" || range === "month") && (
          <div className="flex items-center gap-1.5">
            <button onClick={() => setAt(shift(at, range, -1))} aria-label="قبلی" className="btn-ghost p-2"><ChevronRight size={15} /></button>
            <span className="min-w-[150px] text-center text-[12.5px] font-black text-navy-deep">{title}</span>
            <button onClick={() => setAt(shift(at, range, 1))} disabled={at >= today} aria-label="بعدی" className="btn-ghost p-2 disabled:opacity-40"><ChevronLeft size={15} /></button>
          </div>
        )}
        {range === "custom" && (
          <div className="flex items-center gap-2"><div className="w-36"><JalaliDateInput value={from} onChange={setFrom} /></div><span className="text-[11px] font-bold text-mist">تا</span><div className="w-36"><JalaliDateInput value={to} onChange={setTo} /></div></div>
        )}
        {range === "all" && <span className="text-[12px] font-bold text-mist">{title}</span>}
        <div className="ms-auto flex gap-2">
          <button onClick={() => setTable((t) => !t)} className="btn-ghost px-3.5 py-2 text-[12px]">{table ? <BarChart3 size={14} /> : <Table2 size={14} />} {table ? "نمودار" : "جدول"}</button>
          {can("commissions.manage") && <a href={`/api/reports/performance/export?${qs}`} className="btn-ghost px-3.5 py-2 text-[12px]"><Download size={14} /> Excel</a>}
        </div>
      </section>

      {q.isPending && <p className="py-8 text-center text-[12px] font-bold text-mist">در حال بارگذاری…</p>}
      {r && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Kpi label="تماس" value={faNum(r.totals.calls)} foot={`${faNum(r.totals.suppliers)} تأمین‌کنندهٔ یکتا`} />
            <Kpi label="نرخ پاسخ" value={pct(r.totals.answerRate)} foot={`${faNum(r.totals.answered)} تماس پاسخ‌داده`} />
            <Kpi label="توافق" value={faNum(r.totals.deals)} foot={fmtShort(r.totals.dealsValue)} />
            <Kpi label="سرنخ فعال" value={faNum(r.totals.activeLeads)} foot={`${faNum(r.totals.stageMoves)} جابه‌جایی مرحله`} />
            <Kpi label="پیگیری عقب‌افتاده" value={faNum(r.totals.overdue)} foot="هم‌اکنون" warn={r.totals.overdue > 0} />
          </div>

          {!table && (
            <div className="grid gap-4 xl:grid-cols-2">
              <ChartCard title="تماس‌ها" caption="ستون روشن: همهٔ تماس‌ها — ستون پررنگ: پاسخ‌داده" series={series.map((s) => ({ key: s.key, a: s.calls, b: s.answered, label: `${faNum(s.calls)} تماس، ${faNum(s.answered)} پاسخ‌داده` }))} granularity={r.granularity} color="var(--color-mint)" />
              <ChartCard title="ارزش توافق‌ها" caption="تومان" series={series.map((s) => ({ key: s.key, a: s.dealsValue, b: 0, label: `${faNum(s.deals)} توافق · ${fmtShort(s.dealsValue)}` }))} granularity={r.granularity} color="var(--color-growth)" />
            </div>
          )}

          <section className="glass overflow-x-auto rounded-3xl p-4">
            <h3 className="mb-3 text-[14px] font-black text-navy-deep">{can("settings.view") || can("commissions.manage") ? "عملکرد افراد" : "عملکرد من"}</h3>
            {rows.length === 0 && <EmptyHint icon={<BarChart3 size={20} />} text="دادهای برای این بازه نیست" />}
            <table className="w-full min-w-[760px] text-start text-[12px]">
              <thead>
                <tr className="text-[10.5px] font-black text-mist">
                  <th className="pb-2 text-start font-black">کارشناس</th>
                  {([["calls", "تماس"], ["answerRate", "نرخ پاسخ"], ["suppliers", "تأمین‌کننده"], ["leadsAssigned", "سرنخ اساین‌شده"], ["stageMoves", "جابه‌جایی"], ["deals", "توافق"], ["dealsValue", "ارزش توافق"], ["activeLeads", "سرنخ فعال"], ["overdue", "عقب‌افتاده"], ["assignedRequests", "نیاز در دست"]] as [keyof PerformanceRow, string][]).map(([k, label]) => (
                    <th key={k} className="pb-2 text-start font-black"><button onClick={() => setSort(k)} className={`hover:text-navy ${sort === k ? "text-mint-deep" : ""}`}>{label}{sort === k ? " ↓" : ""}</button></th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-navy/8">
                {rows.map((u) => (
                  <tr key={u.userId} className="font-bold text-navy">
                    <td className="py-2.5"><span className="flex items-center gap-2"><Avatar name={u.name} color={colorFor(u.name)} size={24} /><span className="font-extrabold text-navy-deep">{u.name}</span>{!u.active && <Chip tone="mist" className="text-[10px]">غیرفعال</Chip>}</span></td>
                    <td className="tabular-nums">{faNum(u.calls)}{r.range === "day" && r.targets.dailyCalls > 0 && <span className="ms-1 text-[10px] text-mist">/ {faNum(r.targets.dailyCalls)}</span>}</td>
                    <td className="tabular-nums">{pct(u.answerRate)}</td>
                    <td className="tabular-nums">{faNum(u.suppliers)}</td>
                    <td className="tabular-nums">{faNum(u.leadsAssigned)}</td>
                    <td className="tabular-nums">{faNum(u.stageMoves)}</td>
                    <td className="tabular-nums">{faNum(u.deals)}</td>
                    <td className="tabular-nums text-growth-deep">{fmtShort(u.dealsValue)}</td>
                    <td className="tabular-nums">{faNum(u.activeLeads)}</td>
                    <td className={`tabular-nums ${u.overdue ? "text-rose-soft" : ""}`}>{faNum(u.overdue)}</td>
                    <td className="tabular-nums">{faNum(u.assignedRequests)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <div className="grid gap-4 xl:grid-cols-2">
            <section className="glass rounded-3xl p-5">
              <h3 className="mb-3 text-[14px] font-black text-navy-deep">قیف سرنخ‌ها (هم‌اکنون)</h3>
              {(() => { const max = Math.max(...r.funnel.map((f) => f.n), 1); return r.funnel.map((f) => {
                const st = STAGES.find((s) => s.id === f.stage)!;
                return (
                  <div key={f.stage} className="mb-2">
                    <div className="mb-1 flex justify-between text-[11px] font-extrabold text-navy"><span>{st.title}</span><span className="tabular-nums">{faNum(f.n)}</span></div>
                    <div className="h-2 rounded-full bg-surface"><div className="h-full rounded-full" style={{ width: `${Math.max(f.n ? 3 : 0, (f.n / max) * 100)}%`, background: st.color }} /></div>
                  </div>
                );
              }); })()}
            </section>
            <section className="glass rounded-3xl p-5">
              <h3 className="mb-3 text-[14px] font-black text-navy-deep">وضعیت نیازها</h3>
              <div className="flex flex-wrap gap-2">
                <Chip tone="sky">باز {faNum(r.requests.open)}</Chip>
                <Chip tone="gold">در جریان {faNum(r.requests.inProgress)}</Chip>
                <Chip tone="growth">انجام‌شده {faNum(r.requests.done)}</Chip>
                <Chip tone="mist">لغوشده {faNum(r.requests.cancelled)}</Chip>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <div className="light-inset rounded-2xl p-3"><div className="text-[18px] font-black tabular-nums text-rose-soft">{faNum(r.requests.unassigned)}</div><div className="text-[10.5px] font-extrabold text-navy/80">بدون مسئول</div></div>
                <div className="light-inset rounded-2xl p-3"><div className="text-[18px] font-black tabular-nums text-gold-deep">{faNum(r.requests.stale)}</div><div className="text-[10.5px] font-extrabold text-navy/80">راکد (بیش از ۷ روز بی‌فعالیت)</div></div>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function Kpi({ label, value, foot, warn }: { label: string; value: string; foot: string; warn?: boolean }) {
  return (
    <div className={`light-inset rounded-2xl p-3.5 ${warn ? "border-rose-soft/30" : ""}`}>
      <div className="text-[10.5px] font-extrabold text-mist">{label}</div>
      <div className={`mt-1 text-[22px] font-black tabular-nums ${warn ? "text-rose-soft" : "text-navy-deep"}`}>{value}</div>
      <div className="mt-0.5 text-[10px] font-bold text-mist">{foot}</div>
    </div>
  );
}

/** نمودار ستونی SVG: ستون کم‌رنگ = کل، ستون پررنگ‌تر = زیرمجموعه؛ با راهنما، شبکهٔ کم‌رنگ و تولتیپ. */
function ChartCard({ title, caption, series, granularity, color }: {
  title: string; caption: string; granularity: "day" | "month"; color: string;
  series: { key: string; a: number; b: number; label: string }[];
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 560, H = 190, padL = 8, padB = 22, padT = 10;
  const max = Math.max(...series.map((s) => s.a), 1);
  const bw = series.length ? Math.min(28, (W - padL) / series.length - 4) : 0;
  const x = (i: number) => padL + (i + 0.5) * ((W - padL) / Math.max(series.length, 1));
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / max);
  const labelOf = (k: string) => (granularity === "month" ? periodLabel(k) : faNum(formatJalali(isoToJalali(k)).slice(5)));
  return (
    <section className="glass rounded-3xl p-5">
      <header className="mb-2 flex items-baseline justify-between"><h3 className="text-[14px] font-black text-navy-deep">{title}</h3><span className="text-[10px] font-bold text-mist">{caption}</span></header>
      {series.length === 0 ? <EmptyHint icon={<BarChart3 size={20} />} text="دادهای نیست" /> : (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={title}>
            {[0.25, 0.5, 0.75, 1].map((f) => <line key={f} x1={padL} x2={W} y1={y(max * f)} y2={y(max * f)} stroke="currentColor" className="text-navy/10" strokeWidth={1} />)}
            <line x1={padL} x2={W} y1={H - padB} y2={H - padB} stroke="currentColor" className="text-navy/25" strokeWidth={1} />
            {series.map((s, i) => (
              <g key={s.key} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <rect x={x(i) - (bw + 4) / 2} y={padT} width={bw + 4} height={H - padT - padB} fill="transparent" />
                <rect x={x(i) - bw / 2} y={y(s.a)} width={bw} height={Math.max(0, H - padB - y(s.a))} rx={4} fill={color} opacity={s.b ? 0.28 : hover === i ? 1 : 0.85} />
                {s.b > 0 && <rect x={x(i) - bw / 2} y={y(s.b)} width={bw} height={Math.max(0, H - padB - y(s.b))} rx={4} fill={color} opacity={hover === i ? 1 : 0.9} />}
                {(series.length <= 12 || i % Math.ceil(series.length / 8) === 0) && <text x={x(i)} y={H - 6} textAnchor="middle" className="fill-mist" fontSize={9.5}>{labelOf(s.key)}</text>}
              </g>
            ))}
          </svg>
          {hover !== null && (
            <div className="pointer-events-none absolute top-1 start-1 rounded-xl border border-navy/12 bg-panel px-3 py-1.5 text-[11px] font-extrabold text-navy-deep shadow-lg">
              {labelOf(series[hover].key)} — {series[hover].label}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
