import { motion } from "framer-motion";
import {
  PhoneCall, Handshake, Coins, Radar, ArrowLeft, ChevronLeft,
  Trophy, RefreshCcw, Flame, ShieldAlert,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { faNum, fmtDateFull, fmtFollowUp, fmtShort, followUpTone, fmtAgo, stageById, type CallStatsDto, type DashboardDto, type PerformanceReportDto, type RequestItemDto } from "@triboon/shared";
import { api } from "../lib/api";
import { useApp } from "../lib/store";
import { useCan, useMe } from "../lib/auth";
import { Avatar, Chip, colorFor, CountUp, SectionLabel } from "./ui";

const ease = [0.22, 1, 0.36, 1] as const;
const reveal = {
  initial: { opacity: 0, y: 24 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: "-60px" },
  transition: { duration: 0.7, ease },
};

export default function Dashboard() {
  const { go, setOpenLead } = useApp();
  const navigate = useNavigate();
  const me = useMe();
  const can = useCan();
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => api<DashboardDto>("/dashboard") });
  const disputes = useQuery({ queryKey: ["accounts", "disputes"], queryFn: () => api<{ count: number; openMessages: number }>("/accounts/disputes"), enabled: can("accounts.admin"), refetchInterval: 120_000 });
  const callStats = useQuery({ queryKey: ["calls", "stats"], queryFn: () => api<CallStatsDto>("/calls/stats"), enabled: can("pipeline.work") });
  const d = dash.data;

  const hour = new Date().getHours();
  const greet = hour < 12 ? "صبح بخیر" : hour < 17 ? "ظهر بخیر" : "عصر بخیر";
  const ops = can("pipeline.work");
  const seeAll = can("settings.view");

  if (!d) return <p className="py-10 text-center text-[12px] font-bold text-mist">{dash.isError ? "بارگذاری داشبورد انجام نشد" : "در حال بارگذاری…"}</p>;
  const k = d.kpis;

  return (
    <div className="space-y-6">
      <motion.section {...reveal} className="glass relative overflow-hidden rounded-3xl p-5 sm:p-7">
        <div className="pointer-events-none absolute -left-16 -top-24 size-64 rounded-full bg-mint/[0.07] blur-2xl" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px shimmer-line opacity-50" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <SectionLabel tone="mint">عملیات تهاتر · زنده</SectionLabel>
            <h2 className="mt-3 text-2xl font-black text-navy-deep sm:text-3xl">{greet}، {me.name.split(" ")[0]}</h2>
            <p className="mt-1.5 text-[12.5px] font-bold text-mist">{fmtDateFull(new Date())}{ops && ` — ${faNum(k.dueNow)} ${seeAll ? "پیگیری سررسیدهٔ تیم" : "پیگیری سررسیده"} ${seeAll ? "منتظر اقدام است." : "داری."}`}</p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            {can("requests.create") && <button onClick={() => go("request")} className="btn-triboon px-5 py-2.5 text-[12.5px]">ثبت نیاز جدید</button>}
            {ops && <button onClick={() => go("discovery")} className="btn-ghost px-4 py-2.5 text-[12.5px]"><Radar size={14} className="text-mint" /> کشف تأمین‌کننده</button>}
          </div>
        </div>

        <div className={`relative mt-6 grid grid-cols-2 gap-3 ${ops ? "xl:grid-cols-4" : ""}`}>
          {ops && <KpiCard icon={<PhoneCall size={15} />} tint="bg-mint/10 text-mint-deep" label={seeAll ? "پیگیری‌های سررسیدهٔ تیم" : "پیگیری‌های سررسیده"} value={k.dueNow}
            foot={callStats.data ? `تماس امروز شما: ${faNum(callStats.data.callsToday.mine)} از ${faNum(callStats.data.target)} · نرخ پاسخ تیم (۳۰ روز): ${callStats.data.answerRate30d == null ? "—" : `${faNum(Math.round(callStats.data.answerRate30d * 100))}٪`}` : "پیگیری‌هایی که موعدشان رسیده"}
            onClick={() => go("calls")} />}
          {ops && <KpiCard icon={<Handshake size={15} />} tint="bg-vio/10 text-vio" label={seeAll ? "سرنخ فعال تیم در پایپ‌لاین" : "سرنخ فعال من در پایپ‌لاین"} value={k.activeLeads}
            foot={`${faNum(k.inTalk)} مورد در مذاکره یا پیش‌نویس`} onClick={() => go("pipeline")} />}
          <KpiCard icon={<Coins size={15} />} tint="bg-gold/15 text-gold-deep" label="ارزش توافق این ماه" text={fmtShort(k.monthDealsValue)}
            foot={`${faNum(k.monthDeals)} توافق از هدف ${faNum(d.monthlyTarget)}`} onClick={can("deals.view") ? () => go("deals") : undefined} />
          <KpiCard icon={<Trophy size={15} />} tint="bg-growth/10 text-growth-deep" label="توافق این ماه" value={k.monthDeals} suffix=" مورد"
            foot={`هدف ماه: ${faNum(d.monthlyTarget)} توافق`} />
        </div>
      </motion.section>

      {disputes.data && (disputes.data.count > 0 || disputes.data.openMessages > 0) && (
        <button onClick={() => navigate("/accounts")} className="flex w-full items-center gap-3 rounded-3xl border border-rose-soft/30 bg-rose-soft/[0.07] px-5 py-3.5 text-start transition hover:bg-rose-soft/10">
          <span className="grid size-9 place-items-center rounded-xl bg-rose-soft/15 text-rose-soft"><ShieldAlert size={17} /></span>
          <span className="min-w-0 flex-1"><b className="block text-[13px] font-black text-navy-deep">طرف‌حساب‌ها اعتراض یا پیام ثبت کرده‌اند</b>
            <span className="text-[11px] font-bold text-mist">{faNum(disputes.data.count)} ردیف مورد اعتراض · {faNum(disputes.data.openMessages)} پیام بررسی‌نشده</span></span>
          <ChevronLeft size={16} className="text-mist" />
        </button>
      )}

      {ops && <TeamPulse />}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
        {ops && (
          <motion.section {...reveal} className="glass min-w-0 rounded-3xl p-5 xl:col-span-3">
            <header className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="grid size-8 place-items-center rounded-xl bg-mint/10 text-mint"><Flame size={15} /></span>
                <h3 className="text-[14.5px] font-black text-navy-deep">پیگیری‌های پیشِ رو</h3>
              </div>
              <button onClick={() => go("pipeline")} className="flex items-center gap-1 text-[11px] font-extrabold text-mint-deep transition hover:gap-2">پایپ‌لاین کامل <ArrowLeft size={13} /></button>
            </header>
            <div className="space-y-2">
              {d.followUps.length === 0 && <p className="py-6 text-center text-[11.5px] font-bold text-mist">پیگیری زمان‌بندی‌شده‌ای نیست</p>}
              {d.followUps.map((l) => {
                const at = l.nextFollowUpAt ? new Date(l.nextFollowUpAt) : null;
                const tone = followUpTone(at);
                const st = stageById(l.stage);
                return (
                  <motion.button key={l.id} onClick={() => setOpenLead(l.id)} whileHover={{ x: -4 }}
                    className="light-inset group flex w-full items-center gap-3 rounded-2xl p-3 text-start transition hover:border-mint/30 hover:bg-panel">
                    <Avatar name={l.supplierName} color={st.color} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-[12.5px] font-extrabold text-navy-deep" dir="ltr">{l.supplierName}</span>
                        <Chip tone={tone === "overdue" ? "rose" : tone === "today" ? "gold" : "sky"} className="shrink-0 whitespace-nowrap">{fmtFollowUp(at)}</Chip>
                      </span>
                      <span className="mt-0.5 block truncate text-[10.5px] font-bold text-mist">{l.requestTitle}{l.owner ? ` · ${l.owner}` : ""}</span>
                    </span>
                    <span className="hidden items-center gap-1.5 sm:flex">
                      <span className="rounded-full px-2 py-1 text-[10px] font-black" style={{ background: st.soft, color: st.color }}>{st.title}</span>
                      <span className="grid size-8 place-items-center rounded-full bg-surface text-mist transition group-hover:bg-mint group-hover:text-white"><PhoneCall size={14} /></span>
                    </span>
                    <ChevronLeft size={15} className="text-mist/40 sm:hidden" />
                  </motion.button>
                );
              })}
            </div>
          </motion.section>
        )}

        <motion.section {...reveal} className={`glass rounded-3xl p-5 ${ops ? "xl:col-span-2" : "xl:col-span-5"}`}>
          <header className="mb-4"><h3 className="text-[14.5px] font-black text-navy-deep">قیف تبدیل</h3></header>
          <div className="space-y-3">
            {d.funnel.map((f, i) => {
              const max = Math.max(...d.funnel.map((x) => x.n), 1);
              const colors = ["var(--color-sky-soft)", "var(--color-vio)", "#c8193f", "var(--color-growth)"];
              return (
                <div key={f.label}>
                  <div className="mb-1 flex items-center justify-between text-[11px] font-extrabold">
                    <span className="text-navy">{f.label}</span><span className="tabular-nums" style={{ color: colors[i] }}>{faNum(f.n)}</span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-surface/80">
                    <motion.div className="h-full rounded-full" style={{ background: colors[i] }} initial={{ width: 0 }}
                      whileInView={{ width: `${Math.max(4, (f.n / max) * 100)}%` }} viewport={{ once: true }} transition={{ duration: 1, delay: i * 0.12, ease }} />
                  </div>
                </div>
              );
            })}
          </div>
        </motion.section>
      </div>

      {ops && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
          <motion.section {...reveal} className="glass rounded-3xl p-5 xl:col-span-3">
            <header className="mb-4 flex items-center justify-between">
              <h3 className="text-[14.5px] font-black text-navy-deep">نیازهای اخیر</h3>
              <button onClick={() => go("request")} className="text-[11px] font-extrabold text-mint-deep transition hover:text-mint">+ نیاز جدید</button>
            </header>
            <div className="space-y-2">
              {d.requests.map((r) => (
                <button key={r.id} onClick={() => navigate(`/request/${r.id}`)}
                  className="light-inset flex w-full items-center gap-3 rounded-2xl p-3 text-start transition hover:border-mint/30 hover:bg-panel">
                  <span className="ltr rounded-lg bg-vio/8 px-2 py-1 text-[9.5px] font-black text-vio">{r.code}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-extrabold text-navy-deep">{r.title}</span>
                    <span className="mt-0.5 block text-[10.5px] font-bold text-mist">{[r.organization, r.quantity, r.estimatedValue ? fmtShort(r.estimatedValue) : null].filter(Boolean).join(" · ") || "—"}</span>
                  </span>
                  {r.leads.won > 0 ? <Chip tone="growth">{faNum(r.leads.won)} توافق</Chip> : r.leads.active > 0 ? <Chip tone="gold">{faNum(r.leads.active)} در جریان</Chip> : <Chip tone="sky">{r.leads.total ? "بسته‌شده" : "آماده کشف"}</Chip>}
                </button>
              ))}
            </div>
          </motion.section>

          <motion.section {...reveal} className="glass rounded-3xl p-5 xl:col-span-2">
            <header className="mb-4 flex items-center gap-2"><RefreshCcw size={15} className="text-mint" /><h3 className="text-[14.5px] font-black text-navy-deep">آخرین فعالیت‌ها</h3></header>
            {d.activity.length === 0 && <p className="py-4 text-center text-[11.5px] font-bold text-mist">هنوز فعالیتی ثبت نشده</p>}
            <ol className="relative space-y-3.5 before:absolute before:inset-y-1 before:right-[7px] before:w-px before:bg-navy/10">
              {d.activity.map((a, i) => (
                <li key={i} className="relative pr-6">
                  <span className="absolute right-0 top-0.5 grid size-[15px] place-items-center rounded-full border border-navy/10 bg-panel">
                    {a.kind === "deal" ? <Trophy size={13} className="text-growth" /> : <PhoneCall size={13} className="text-vio" />}
                  </span>
                  <p className="text-[11.5px] font-bold leading-5 text-navy" dir="auto">{a.text}</p>
                  <p className="mt-0.5 text-[9.5px] font-bold text-mist">{fmtAgo(a.at) ?? ""}{a.by ? ` · ${a.by}` : ""}</p>
                </li>
              ))}
            </ol>
          </motion.section>
        </div>
      )}
    </div>
  );
}

function KpiCard({ icon, tint, label, value, text, suffix = "", foot, onClick }: {
  icon: React.ReactNode; tint: string; label: string; value?: number; text?: string; suffix?: string;
  foot: string; onClick?: () => void;
}) {
  const Comp = onClick ? motion.button : motion.div;
  return (
    <Comp
      {...(onClick ? { whileHover: { y: -3 }, onClick } : {})}
      className={`light-inset rounded-2xl p-3.5 text-start transition hover:shadow-md sm:p-4 ${onClick ? "cursor-pointer hover:border-mint/25" : ""}`}
    >
      <span className={`grid size-7.5 place-items-center rounded-lg ${tint}`}>{icon}</span>
      <div className="mt-3 text-xl font-black text-navy-deep sm:text-2xl">
        {text ?? <><CountUp value={value ?? 0} /><span className="text-[11px] font-extrabold text-mist">{suffix}</span></>}
      </div>
      <div className="mt-0.5 text-[10.5px] font-extrabold text-navy/80">{label}</div>
      <div className="mt-1 text-[9.5px] font-bold leading-4 text-mist">{foot}</div>
    </Comp>
  );
}


/** نوار تیم: وضعیت امروز افراد، نیازهای بدون مسئول و راکد؛ برای کارشناس «نیازهای محول‌شده به من». */
function TeamPulse() {
  const can = useCan();
  const navigate = useNavigate();
  const manager = can("settings.view");
  const team = useQuery({ queryKey: ["performance", "today"], queryFn: () => api<PerformanceReportDto>("/reports/performance?range=day"), enabled: manager });
  const mine = useQuery({ queryKey: ["requests", "list", "me-active"], queryFn: () => api<RequestItemDto[]>("/requests?assignee=me&status=in_progress") });
  // کارشناس‌های فعال؛ مدیر سیستم فقط اگر امروز تماس داشته، و غیرفعال فقط اگر سرنخ عقب‌افتاده دارد (باید به نفر دیگری سپرده شود)
  const rows = (team.data?.users ?? []).filter((u) => (u.active && u.role !== "admin") || u.calls > 0 || (!u.active && u.overdue > 0)).sort((a, b) => b.calls - a.calls).slice(0, 6);
  const target = team.data?.targets.dailyCalls ?? 0;
  if (!manager && !(mine.data?.length)) return null;
  return (
    <motion.section {...reveal} className="glass rounded-3xl p-5">
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <h3 className="text-[14.5px] font-black text-navy-deep">{manager ? "تیم امروز" : "نیازهای محول‌شده به من"}</h3>
        {manager && team.data && (
          <>
            <button onClick={() => navigate("/request")} className="rounded-full bg-rose-soft/10 px-3 py-1 text-[11px] font-extrabold text-rose-deep hover:bg-rose-soft/15">{faNum(team.data.requests.unassigned)} نیاز بدون مسئول</button>
            <button onClick={() => navigate("/reports")} className="rounded-full bg-gold/15 px-3 py-1 text-[11px] font-extrabold text-gold-deep hover:bg-gold/25">{faNum(team.data.requests.stale)} نیاز راکد</button>
            <button onClick={() => navigate("/reports")} className="ms-auto text-[11px] font-extrabold text-mint-deep hover:underline">گزارش کامل تیم</button>
          </>
        )}
      </header>
      {manager ? (
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {team.data && rows.length === 0 && (
            <p className="col-span-full rounded-2xl bg-surface/50 px-4 py-5 text-center text-[11.5px] font-bold text-mist">
              هنوز کارشناس فعالی نیست.{can("users.manage") && <> <button onClick={() => navigate("/settings/users")} className="font-extrabold text-mint-deep underline">افزودن کاربر</button></>}
            </p>
          )}
          {rows.map((u) => (
            <div key={u.userId} className={`light-inset rounded-2xl p-3 ${u.active ? "" : "border-dashed"}`}>
              <div className="flex flex-wrap items-center gap-2"><Avatar name={u.name} color={colorFor(u.name)} size={26} /><span className="text-[12.5px] font-extrabold text-navy-deep">{u.name}</span>
                {!u.active && <Chip tone="mist" className="text-[10px]">غیرفعال</Chip>}
                {u.overdue > 0 && <Chip tone="rose" className="ms-auto">{faNum(u.overdue)} عقب‌افتاده</Chip>}</div>
              {!u.active && u.overdue > 0 && <p className="mt-1.5 text-[10.5px] font-bold text-mist">سرنخ‌هایش را از صفحهٔ هر نیاز به نفر فعال بسپارید.</p>}
              <div className="mt-2 flex items-baseline justify-between text-[11px] font-bold text-mist">
                <span><b className="text-[15px] font-black tabular-nums text-navy-deep">{faNum(u.calls)}</b>{target ? ` از ${faNum(target)}` : ""} تماس امروز</span>
                <span>{faNum(u.deals)} توافق</span>
              </div>
              {target > 0 && <div className="mt-1.5 h-1.5 rounded-full bg-surface"><div className="h-full rounded-full bg-mint" style={{ width: `${Math.min(100, (u.calls / target) * 100)}%` }} /></div>}
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          {mine.data?.slice(0, 5).map((r) => (
            <button key={r.id} onClick={() => navigate(`/request/${r.id}`)} className="light-inset flex w-full items-center gap-3 rounded-2xl p-3 text-start hover:border-mint/30">
              <span className="ltr rounded-lg bg-vio/8 px-2 py-1 text-[9.5px] font-black text-vio">{r.code}</span>
              <span className="min-w-0 flex-1 truncate text-[12.5px] font-extrabold text-navy-deep">{r.title}</span>
              <Chip tone="gold">{faNum(r.leads.active)} در جریان</Chip>
            </button>
          ))}
        </div>
      )}
    </motion.section>
  );
}
