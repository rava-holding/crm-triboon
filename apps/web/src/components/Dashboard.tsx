import { useMemo } from "react";
import { motion } from "framer-motion";
import {
  PhoneCall, Handshake, Coins, Radar, ArrowLeft, ChevronLeft,
  Trophy, AlertTriangle, StickyNote, RefreshCcw, GitMerge, Flame, SquarePen,
} from "lucide-react";
import {
  companyById, faNum, fmtDateFull, fmtShort, followUpTone, relDay, stageById,
} from "../lib/data";
import { useApp } from "../lib/store";
import { useCan, useMe } from "../lib/auth";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { CallStatsDto } from "@triboon/shared";
import { Avatar, Chip, CountUp, SectionLabel } from "./ui";

const ease = [0.22, 1, 0.36, 1] as const;
const reveal = {
  initial: { opacity: 0, y: 24 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: "-60px" },
  transition: { duration: 0.7, ease },
};

export default function Dashboard() {
  const { deals, requests, discovered, go, setActiveRequest, setOpenDeal, ownerById } = useApp();
  const me = useMe();
  const can = useCan();
  const callStats = useQuery({ queryKey: ["calls", "stats"], queryFn: () => api<CallStatsDto>("/calls/stats"), enabled: can("pipeline.work") });

  const hour = new Date().getHours();
  const greet = hour < 12 ? "صبح بخیر" : hour < 17 ? "ظهر بخیر" : "عصر بخیر";

  const stats = useMemo(() => {
    const active = deals.filter((d) => !["won", "lost"].includes(d.stage));
    const inTalk = deals.filter((d) => ["negotiating", "draft"].includes(d.stage));
    const won = deals.filter((d) => d.stage === "won");
    const todayCalls = deals.filter((d) => ["today", "overdue"].includes(followUpTone(d.nextFollowUp)) && !["won", "lost"].includes(d.stage));
    return {
      active, inTalk, won, todayCalls,
      talkValue: inTalk.reduce((s, d) => s + d.value, 0),
      wonValue: won.reduce((s, d) => s + (d.winInfo?.value ?? d.value), 0),
      commission: won.reduce((s, d) => s + ((d.winInfo?.value ?? 0) * (d.winInfo?.commissionPct ?? 0)) / 100, 0),
    };
  }, [deals]);

  const followUps = useMemo(
    () => deals
      .filter((d) => !["won", "lost"].includes(d.stage) && d.nextFollowUp)
      .sort((a, b) => (a.nextFollowUp!.getTime() - b.nextFollowUp!.getTime()))
      .slice(0, 5),
    [deals]
  );

  const funnel = useMemo(() => {
    const discoveredCount = Math.max(14, Object.values(discovered).reduce((s, x) => s + x.length, 0) + 11);
    const called = deals.filter((d) => d.callCount > 0).length;
    const talking = deals.filter((d) => ["negotiating", "draft"].includes(d.stage)).length;
    const won = stats.won.length;
    return [
      { label: "تأمین‌کننده کشف‌شده", n: discoveredCount, color: "var(--color-sky-soft)" },
      { label: "تماس برقرار شده", n: called, color: "var(--color-vio)" },
      { label: "در مذاکره فعال", n: talking, color: "#c8193f" },
      { label: "توافق نهایی", n: won, color: "#008a76" },
    ];
  }, [deals, discovered, stats.won.length]);

  const feed = useMemo(() => {
    const all = deals.flatMap((d) =>
      d.activities.slice(0, 2).map((a) => ({ ...a, deal: d, company: companyById(d.companyId).name }))
    );
    return all.sort((a, b) => b.date.getTime() - a.date.getTime()).slice(0, 7);
  }, [deals]);

  const actIcon = (t: string) =>
    t === "win" ? <Trophy size={13} className="text-growth" /> :
    t === "lose" ? <AlertTriangle size={13} className="text-rose-soft" /> :
    t === "call" ? <PhoneCall size={13} className="text-vio" /> :
    t === "note" ? <StickyNote size={13} className="text-gold-deep" /> :
    <GitMerge size={13} className="text-mist" />;

  return (
    <div className="space-y-6">
      {/* سربرگ عملیات */}
      <motion.section {...reveal} className="glass relative overflow-hidden rounded-3xl p-5 sm:p-7">
        <div className="pointer-events-none absolute -left-16 -top-24 size-64 rounded-full bg-mint/[0.07] blur-2xl" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px shimmer-line opacity-50" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <SectionLabel tone="mint">عملیات تهاتر · زنده</SectionLabel>
            <h2 className="mt-3 text-2xl font-black text-navy-deep sm:text-3xl">
              {greet}، {me.name.split(" ")[0]}
            </h2>
            <p className="mt-1.5 text-[12.5px] font-bold text-mist">{fmtDateFull(new Date())} — امروز {faNum(stats.todayCalls.length)} تماس در برنامه داری.</p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button onClick={() => go("request")} className="btn-triboon px-5 py-2.5 text-[12.5px]">
              ثبت نیاز جدید
            </button>
            <button onClick={() => go("discovery")} className="btn-ghost px-4 py-2.5 text-[12.5px]">
              <Radar size={14} className="text-mint" /> ادامه کشف
            </button>
          </div>
        </div>

        {/* نوار KPI */}
        <div className="relative mt-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <KpiCard
            icon={<PhoneCall size={15} />} tint="bg-mint/10 text-mint-deep"
            label="پیگیری‌های سررسیده" value={callStats.data?.dueCount ?? stats.todayCalls.length}
            foot={callStats.data
              ? `تماس امروز شما: ${faNum(callStats.data.callsToday.mine)} از ${faNum(callStats.data.target)} · نرخ پاسخ ۳۰ روز: ${callStats.data.answerRate30d == null ? "—" : `${faNum(Math.round(callStats.data.answerRate30d * 100))}٪`}`
              : "میانه روزانه در لاگ تماس: ۱۵"}
            bars={[5, 8, 6, 9, 7, 11, callStats.data?.callsToday.mine ?? stats.todayCalls.length]} barColor="#c8193f"
            onClick={() => go(can("pipeline.work") ? "calls" : "pipeline")}
          />
          <KpiCard
            icon={<Handshake size={15} />} tint="bg-vio/10 text-vio"
            label="کارت فعال در پایپ‌لاین" value={stats.active.length}
            foot={`${faNum(deals.filter((d) => d.stage === "draft").length)} مورد در پیش‌نویس توافق`}
            bars={[4, 6, 7, 5, 9, 8, stats.active.length]} barColor="var(--color-vio)"
            onClick={() => go("pipeline")}
          />
          <KpiCard
            icon={<Coins size={15} />} tint="bg-gold/15 text-gold-deep"
            label="ارزش در مذاکره" value={Math.round(stats.talkValue / 1_000_000)} suffix=" م‌ت"
            foot="جمع مذاکره + پیش‌نویس توافق" bars={[30, 45, 40, 60, 55, 78, Math.round(stats.talkValue / 10_000_000)]} barColor="#d97706"
          />
          <KpiCard
            icon={<Trophy size={15} />} tint="bg-growth/10 text-growth-deep"
            label="توافق این ماه" value={stats.won.length} suffix=" مورد"
            foot={`ارزش ${fmtShort(stats.wonValue)} · کمیسیون ${fmtShort(stats.commission)}`}
            bars={[1, 0, 2, 1, 3, 2, stats.won.length]} barColor="#008a76"
          />
        </div>
      </motion.section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
        {/* پیگیری‌های امروز */}
        <motion.section {...reveal} className="glass min-w-0 rounded-3xl p-5 xl:col-span-3">
          <header className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="grid size-8 place-items-center rounded-xl bg-mint/10 text-mint"><Flame size={15} /></span>
              <h3 className="text-[14.5px] font-black text-navy-deep">پیگیری‌های پیشِ رو</h3>
            </div>
            <button onClick={() => go("pipeline")} className="flex items-center gap-1 text-[11px] font-extrabold text-mint-deep transition hover:gap-2">
              پایپ‌لاین کامل <ArrowLeft size={13} />
            </button>
          </header>
          <div className="space-y-2">
            {followUps.map((d) => {
              const c = companyById(d.companyId);
              const tone = followUpTone(d.nextFollowUp);
              const st = stageById(d.stage);
              return (
                <motion.button
                  key={d.id}
                  onClick={() => { go("pipeline"); setOpenDeal(d.id); }}
                  whileHover={{ x: -4 }}
                  className="light-inset group flex w-full items-center gap-3 rounded-2xl p-3 text-start transition hover:border-mint/30 hover:bg-panel"
                >
                  <Avatar name={c.name} color={st.color} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-[12.5px] font-extrabold text-navy-deep">{c.name}</span>
                      <Chip tone={tone === "overdue" ? "rose" : tone === "today" ? "gold" : "sky"} className="shrink-0 whitespace-nowrap">{relDay(d.nextFollowUp)}</Chip>
                    </span>
                    <span className="mt-0.5 block truncate text-[10.5px] font-bold text-mist">
                      {c.goods} · {fmtShort(d.value)} · {ownerById(d.owner).name}
                    </span>
                  </span>
                  <span className="hidden items-center gap-1.5 sm:flex">
                    <span className="rounded-full px-2 py-1 text-[10px] font-black" style={{ background: st.soft, color: st.color }}>{st.title}</span>
                    <span className="grid size-8 place-items-center rounded-full bg-surface text-mist transition group-hover:bg-mint group-hover:text-white">
                      <PhoneCall size={14} />
                    </span>
                  </span>
                  <ChevronLeft size={15} className="text-mist/40 sm:hidden" />
                </motion.button>
              );
            })}
          </div>
        </motion.section>

        {/* قیف تبدیل */}
        <motion.section {...reveal} className="glass rounded-3xl p-5 xl:col-span-2">
          <header className="mb-4 flex items-center justify-between">
            <h3 className="text-[14.5px] font-black text-navy-deep">قیف تبدیل</h3>
            <Chip tone="mist">لاگ واقعی: ۳۰ تهاتر از ۶۳۸ سایت</Chip>
          </header>
          <div className="space-y-3">
            {funnel.map((f, i) => {
              const max = funnel[0].n || 1;
              return (
                <div key={f.label}>
                  <div className="mb-1 flex items-center justify-between text-[11px] font-extrabold">
                    <span className="text-navy">{f.label}</span>
                    <span className="tabular-nums" style={{ color: f.color }}>{faNum(f.n)}</span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-surface/80">
                    <motion.div
                      className="h-full rounded-full"
                      style={{ background: f.color }}
                      initial={{ width: 0 }}
                      whileInView={{ width: `${Math.max(6, (f.n / max) * 100)}%` }}
                      viewport={{ once: true }}
                      transition={{ duration: 1, delay: i * 0.12, ease }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="light-inset-muted mt-4 rounded-2xl p-3.5">
            <p className="text-[11px] font-bold leading-6 text-navy">
              نرخ تبدیل در این نمونه: <b className="text-growth-deep">۱ از {faNum(Math.max(2, Math.round(deals.length / Math.max(1, stats.won.length))))}</b> — در کل لاگ تماس فروردین تا مهر ۱۴۰۵ حدود ۱ از ۲۱ سایت به تهاتر رسیده است.
            </p>
          </div>
        </motion.section>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-7">
        {/* درخواست‌های اخیر */}
        <motion.section {...reveal} className="glass rounded-3xl p-5 xl:col-span-3">
          <header className="mb-4 flex items-center justify-between">
            <h3 className="text-[14.5px] font-black text-navy-deep">درخواست‌های نیاز</h3>
            <button onClick={() => go("request")} className="text-[11px] font-extrabold text-mint-deep transition hover:text-mint">+ درخواست جدید</button>
          </header>
          <div className="space-y-2">
            {requests.slice(0, 5).map((r) => {
              const hasDeals = deals.some((d) => d.requestId === r.id);
              const isDiscovered = !!discovered[r.id];
              const status = hasDeals
                ? { t: "در پایپ‌لاین", tone: "growth" }
                : isDiscovered
                ? { t: "آماده انتخاب", tone: "gold" }
                : { t: "آماده کشف", tone: "sky" };
              return (
                <button
                  key={r.id}
                  onClick={() => { setActiveRequest(r.id); go("discovery"); }}
                  className="light-inset flex w-full items-center gap-3 rounded-2xl p-3 text-start transition hover:border-mint/30 hover:bg-panel"
                >
                  <span className="ltr rounded-lg bg-vio/8 px-2 py-1 text-[9.5px] font-black text-vio">{r.code}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-extrabold text-navy-deep">{r.title}</span>
                    <span className="mt-0.5 block text-[10.5px] font-bold text-mist">
                      {fmtShort(r.neededValue)} · ددلاین {faNum(r.deadlineDays)} روزه
                      {r.priority === "urgent" && <span className="mr-1.5 font-black text-rose-soft">· فوری</span>}
                    </span>
                  </span>
                  <Chip tone={status.tone}>{status.t}</Chip>
                </button>
              );
            })}
          </div>
        </motion.section>

        {/* جریان محصول */}
        <motion.section {...reveal} className="glass rounded-3xl p-5 xl:col-span-2">
          <header className="mb-4 flex items-center justify-between">
            <h3 className="text-[14.5px] font-black text-navy-deep">جریان تهاتر — از نیاز تا توافق</h3>
          </header>
          <div className="space-y-1.5">
            {[
              { icon: <SquarePen size={13} />, label: "ثبت نیاز تهاتر", sub: "فرم درخواست", view: "request", tone: "#c8193f" },
              { icon: <Radar size={13} />, label: "کشف هوشمند تأمین‌کننده", sub: "۴ منبع مستقل", view: "discovery", tone: "var(--color-vio)" },
              { icon: <Handshake size={13} />, label: "اعتبارسنجی و امتیاز", sub: "تطبیق CRM", view: "discovery", tone: "var(--color-sky-soft)" },
              { icon: <PhoneCall size={13} />, label: "تماس و مذاکره", sub: "پایپ‌لاین ۷ وضعیتی", view: "pipeline", tone: "#d97706" },
              { icon: <Trophy size={13} />, label: "توافق یا شکست", sub: "ثبت نتیجه و کمیسیون", view: "pipeline", tone: "#008a76" },
              { icon: <Coins size={13} />, label: "گزارش و کمیسیون", sub: "فاز ۳", view: "reports", tone: "var(--color-mist)" },
            ].map((s, i) => (
              <button key={s.label} onClick={() => go(s.view as never)}
                className="group flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-start transition hover:bg-surface/60">
                <span className="grid size-7 shrink-0 place-items-center rounded-lg text-white shadow-sm" style={{ background: s.tone }}>{s.icon}</span>
                <span className="flex-1">
                  <span className="block text-[11.5px] font-extrabold text-navy-deep">{s.label}</span>
                  <span className="block text-[9.5px] font-bold text-mist">{s.sub}</span>
                </span>
                <span className="text-[9px] font-black text-mist/50 tabular-nums">{faNum(i + 1)}</span>
                <ArrowLeft size={12} className="text-mist/30 transition group-hover:-translate-x-0.5 group-hover:text-mint" />
              </button>
            ))}
          </div>
        </motion.section>

        {/* فعالیت اخیر */}
        <motion.section {...reveal} className="glass rounded-3xl p-5 xl:col-span-2">
          <header className="mb-4 flex items-center gap-2">
            <RefreshCcw size={15} className="text-mint" />
            <h3 className="text-[14.5px] font-black text-navy-deep">آخرین فعالیت‌ها</h3>
          </header>
          <ol className="relative space-y-3.5 before:absolute before:inset-y-1 before:right-[7px] before:w-px before:bg-navy/10">
            {feed.map((a) => (
              <li key={a.id} className="relative pr-6">
                <span className="absolute right-0 top-0.5 grid size-[15px] place-items-center rounded-full border border-navy/10 bg-panel">
                  {actIcon(a.type)}
                </span>
                <p className="text-[11.5px] font-bold leading-5 text-navy">
                  <b className="text-navy-deep">{a.company}</b> — {a.text}
                </p>
                <p className="mt-0.5 text-[9.5px] font-bold text-mist/70">{relDay(a.date)} · {ownerById(a.by).name}</p>
              </li>
            ))}
          </ol>
        </motion.section>
      </div>
    </div>
  );
}

function KpiCard({ icon, tint, label, value, suffix = "", foot, bars, barColor, onClick }: {
  icon: React.ReactNode; tint: string; label: string; value: number; suffix?: string;
  foot: string; bars: number[]; barColor: string; onClick?: () => void;
}) {
  const max = Math.max(...bars, 1);
  const Comp = onClick ? motion.button : motion.div;
  return (
    <Comp
      {...(onClick ? { whileHover: { y: -3 }, onClick } : {})}
      className={`light-inset rounded-2xl p-3.5 text-start transition hover:shadow-md sm:p-4 ${onClick ? "cursor-pointer hover:border-mint/25" : ""}`}
    >
      <div className="flex items-center justify-between">
        <span className={`grid size-7.5 place-items-center rounded-lg ${tint}`}>{icon}</span>
        <span className="flex h-7 items-end gap-[3px]">
          {bars.map((b, i) => (
            <motion.span
              key={i}
              className="w-[4px] rounded-full"
              style={{ background: barColor, opacity: 0.25 + (i / bars.length) * 0.75 }}
              initial={{ height: 2 }}
              whileInView={{ height: `${Math.max(12, (b / max) * 100)}%` }}
              viewport={{ once: true }}
              transition={{ duration: 0.6, delay: i * 0.05 }}
            />
          ))}
        </span>
      </div>
      <div className="mt-3 text-xl font-black text-navy-deep sm:text-2xl">
        <CountUp value={value} />
        <span className="text-[11px] font-extrabold text-mist">{suffix}</span>
      </div>
      <div className="mt-0.5 text-[10.5px] font-extrabold text-navy/80">{label}</div>
      <div className="mt-1 text-[9.5px] font-bold leading-4 text-mist/80">{foot}</div>
    </Comp>
  );
}
