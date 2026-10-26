import React from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  Beef,
  DoorOpen,
  FilePlus2,
  Handshake,
  Mic,
  NotebookPen,
  Package,
  Palmtree,
  PhoneCall,
  Radar,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { cn } from "../utils/cn";
import { useApp } from "../store";
import {
  CATEGORIES,
  dashboardKpis,
  funnel,
  REQUEST_STATUS,
  todayTasks,
  type BarterRequest,
} from "../lib/data";
import { faNum, tomanShort } from "../lib/format";
import { Chip, CountUp, Kicker, Reveal } from "../components/ui";
import { TriboonMark } from "../components/brand";

/* ─── آیکون دسته‌بندی ─── */
export const CategoryIcon: React.FC<{ category: string; size?: number; className?: string }> = ({
  category,
  size = 17,
  className,
}) => {
  const map: Record<string, React.ElementType> = {
    [CATEGORIES[0]]: Mic,
    [CATEGORIES[1]]: Palmtree,
    [CATEGORIES[2]]: Beef,
    [CATEGORIES[3]]: DoorOpen,
    [CATEGORIES[4]]: NotebookPen,
  };
  const Icon = map[category] ?? Package;
  return <Icon size={size} className={className} />;
};

/* ─── چرخهٔ تهاتر ۶ مرحله ─── */
const FLOW_STEPS = [
  { label: "ثبت نیاز تهاتر", icon: FilePlus2, hex: "#0b3d59" },
  { label: "کشف هوشمند", icon: Radar, hex: "#3d6b8c" },
  { label: "اعتبارسنجی و امتیاز", icon: ShieldCheck, hex: "#006b5c" },
  { label: "تماس و مذاکره", icon: PhoneCall, hex: "#d97706" },
  { label: "ثبت توافق", icon: Handshake, hex: "#c8193f" },
  { label: "گزارش و کمیسیون", icon: Wallet, hex: "#008a76" },
];

const FlowStrip: React.FC = () => {
  const { go } = useApp();
  return (
    <Reveal delay={0.05}>
      <div className="glass relative overflow-hidden rounded-3xl p-4 md:p-5">
        <div className="mb-3 flex items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-2">
            <Kicker>BARTER LOOP</Kicker>
            <span className="hidden h-px w-16 bg-gradient-to-l from-mint/30 to-transparent md:block" />
          </div>
          <span className="text-[11px] font-bold text-mist">جریان کامل محصول — انتها به انتها</span>
        </div>
        <div className="no-scrollbar relative flex items-stretch gap-2 overflow-x-auto pb-1 md:grid md:grid-cols-6 md:gap-2.5">
          <div className="pointer-events-none absolute inset-x-10 top-1/2 hidden h-px bg-gradient-to-l from-[#0b3d59]/25 via-[#c8193f]/25 to-[#008a76]/25 md:block" />
          {FLOW_STEPS.map((s, i) => {
            const Icon = s.icon;
            return (
              <button
                key={s.label}
                onClick={() => go(i === 0 ? "wizard" : i <= 2 ? "discovery" : "pipeline")}
                className="group relative flex min-w-[128px] flex-col items-center gap-2 rounded-2xl border border-navy/8 bg-ink-2/70 px-3 py-3.5 text-center transition-all duration-300 hover:-translate-y-0.5 hover:border-mint/30 hover:bg-white md:min-w-0"
              >
                <span
                  className="grid size-9 place-items-center rounded-xl text-white transition-transform duration-300 group-hover:scale-110"
                  style={{ background: s.hex, boxShadow: `0 8px 16px -6px ${s.hex}66` }}
                >
                  <Icon size={16} />
                </span>
                <span className="text-[11px] font-extrabold leading-4 text-navy">{s.label}</span>
                <span className="text-[9px] font-bold text-mist/70 fa-tnum">مرحلهٔ {faNum(i + 1)}</span>
              </button>
            );
          })}
        </div>
      </div>
    </Reveal>
  );
};

/* ─── خوش‌آمد + اوربیت ─── */
const Greeting: React.FC = () => {
  const { go } = useApp();
  return (
    <Reveal>
      <div className="relative overflow-hidden rounded-[28px] bg-navy-deep p-6 text-white md:p-8">
        <div
          className="absolute inset-0 opacity-70"
          style={{
            background:
              "radial-gradient(700px 260px at 85% -30%, rgba(200,25,63,.4), transparent 60%), radial-gradient(500px 240px at 0% 120%, rgba(61,107,140,.35), transparent 60%)",
          }}
        />
        {/* اوربیت برند */}
        <div className="pointer-events-none absolute -left-16 -top-20 hidden size-[300px] place-items-center md:grid">
          <div className="absolute inset-6 rounded-full border border-dashed border-white/15" />
          <div className="absolute inset-14 animate-spin-slower rounded-full border border-white/10">
            <span className="absolute -top-1.5 right-1/2 size-3 rounded-full bg-gold shadow-[0_0_14px_2px_rgba(245,158,11,.7)]" />
          </div>
          <div className="absolute inset-0 animate-spin-rev rounded-full">
            <span className="absolute -right-1 top-1/2 size-2 rounded-full bg-mint shadow-[0_0_12px_2px_rgba(200,25,63,.8)]" />
          </div>
          <TriboonMark size={64} className="animate-float-y" />
        </div>

        <div className="relative max-w-xl">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Kicker className="text-gold">TRIBOON · BARTER OPS</Kicker>
            <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[10px] font-bold text-white/85">
              شنبه، ۵ مهر ۱۴۰۵
            </span>
          </div>
          <h2 className="text-2xl font-extrabold leading-snug md:text-[32px]">
            سلام نگار،
            <span className="text-gold"> {faNum(4)} کار </span>
            برای امروز در صف توست
          </h2>
          <p className="mt-2 max-w-md text-[13px] font-medium leading-6 text-white/70">
            کشف هوشمند «میکروفون کاندنسر» آمادهٔ بازبینی است؛ فهرست اولویت‌دار را تأیید کنید تا مستقیم به پایپ‌لاین وارد شود.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => go("wizard")}
              className="btn-triboon px-5 py-3 text-[13px]"
            >
              <FilePlus2 size={16} />
              ثبت درخواست نیاز
            </button>
            <button
              onClick={() => go("discovery", { requestId: "BR-1405-084", scan: true })}
              className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/5 px-5 py-3 text-[13px] font-bold text-white transition hover:bg-white/15"
            >
              <Radar size={15} />
              بازبینی کشف میکروفون
            </button>
          </div>
        </div>
      </div>
    </Reveal>
  );
};

/* ─── KPI ─── */
const KpiGrid: React.FC = () => (
  <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
    {dashboardKpis.map((k, i) => (
      <Reveal key={k.key} delay={0.06 * i}>
        <div className="glass group rounded-3xl p-4 transition-transform duration-300 hover:-translate-y-1 md:p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11.5px] font-bold text-mist">{k.label}</span>
            <span className="rounded-full bg-growth/10 px-2 py-0.5 text-[10px] font-extrabold text-growth-deep">
              <TrendingUp size={11} className="mb-0.5 ml-1 inline" />
              فعال
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="text-[26px] font-extrabold leading-none text-navy-deep md:text-[30px]">
              <CountUp to={k.value} decimals={k.float ? 2 : 0} />
            </span>
            <span className="text-[11px] font-extrabold text-mist">{k.suffix}</span>
          </div>
          <p className="mt-2 text-[10.5px] font-medium text-mist/90">{k.sub}</p>
        </div>
      </Reveal>
    ))}
  </div>
);

/* ─── قیف تهاتر ─── */
const FunnelCard: React.FC = () => {
  const max = funnel[0].count;
  return (
    <Reveal delay={0.1} className="h-full">
      <div className="glass h-full rounded-3xl p-5 md:p-6">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <Kicker>CONVERSION FUNNEL</Kicker>
            <h3 className="mt-1 text-[15px] font-extrabold text-navy-deep">قیف تهاتر این ماه</h3>
          </div>
          <span className="rounded-full bg-surface px-3 py-1 text-[10.5px] font-bold text-navy fa-tnum">
            نرخ نهایی {faNum(Math.round((funnel[3].count / max) * 100))}٪
          </span>
        </div>
        <div className="space-y-3.5">
          {funnel.map((f, i) => (
            <div key={f.label}>
              <div className="mb-1.5 flex items-center justify-between text-[11.5px]">
                <span className="font-extrabold text-navy">{f.label}</span>
                <span className="font-extrabold text-navy-deep fa-tnum">
                  {faNum(f.count)} <span className="text-[9.5px] font-bold text-mist">مورد</span>
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface">
                <motion.div
                  className="h-full rounded-full"
                  style={{ background: f.hex }}
                  initial={{ width: 0 }}
                  whileInView={{ width: `${(f.count / max) * 100}%` }}
                  viewport={{ once: true }}
                  transition={{ duration: 1.1, delay: 0.15 + i * 0.12, ease: [0.22, 1, 0.36, 1] }}
                />
              </div>
            </div>
          ))}
        </div>
        <div className="mt-5 rounded-2xl border border-gold/25 bg-gold/[0.07] px-4 py-3">
          <p className="text-[11.5px] font-bold leading-5 text-navy">
            <span className="text-gold-deep">نکتهٔ تحلیل: </span>
            از هر {faNum(7)} تأمین‌کنندهٔ تازه‌کشف‌شده، حدود {faNum(1)} مورد به مذاکره می‌رسد — {faNum(2.2)} برابر قیف مرجع دستی.
          </p>
        </div>
      </div>
    </Reveal>
  );
};

/* ─── کارهای امروز ─── */
const TodayCard: React.FC = () => {
  const [done, setDone] = React.useState<number[]>([]);
  return (
    <Reveal delay={0.15} className="h-full">
      <div className="glass h-full rounded-3xl p-5 md:p-6">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <Kicker>TODAY</Kicker>
            <h3 className="mt-1 text-[15px] font-extrabold text-navy-deep">کارهای امروز</h3>
          </div>
          <span className="text-[10.5px] font-bold text-mist fa-tnum">
            {faNum(done.length)} از {faNum(todayTasks.length)}
          </span>
        </div>
        <div className="space-y-2">
          {todayTasks.map((t, i) => {
            const checked = done.includes(i);
            return (
              <button
                key={i}
                onClick={() =>
                  setDone((d) => (d.includes(i) ? d.filter((x) => x !== i) : [...d, i]))
                }
                className={cn(
                  "group flex w-full items-center gap-3 rounded-2xl border p-3 text-right transition-all duration-300",
                  checked
                    ? "border-growth/25 bg-growth/[0.06]"
                    : "border-navy/8 bg-ink-2/60 hover:border-navy/20 hover:bg-white"
                )}
              >
                <span
                  className={cn(
                    "grid size-5 shrink-0 place-items-center rounded-md border-2 transition-all",
                    checked ? "border-growth bg-growth text-white" : "border-navy/25 bg-white"
                  )}
                >
                  {checked && (
                    <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                      <path d="M2 6l3 3 5-6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      "block truncate text-[12px] font-extrabold",
                      checked ? "text-mist line-through" : "text-navy"
                    )}
                  >
                    {t.title}
                  </span>
                  <span className="mt-0.5 flex items-center gap-2">
                    <Chip hex={t.hex} soft={`${t.hex}14`} className="!px-2 !py-0.5 !text-[9.5px]">
                      {t.tag}
                    </Chip>
                  </span>
                </span>
                <span className="shrink-0 rounded-lg bg-white px-2 py-1 text-[10.5px] font-extrabold text-navy shadow-sm fa-tnum">
                  {t.time}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </Reveal>
  );
};

/* ─── درخواست‌های اخیر ─── */
const RequestRow: React.FC<{ r: BarterRequest }> = ({ r }) => {
  const { go } = useApp();
  const st = REQUEST_STATUS[r.status];
  return (
    <div className="group flex items-center gap-3 rounded-2xl border border-transparent p-2.5 transition-all duration-300 hover:border-navy/10 hover:bg-white hover:shadow-sm md:gap-4 md:p-3">
      <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-navy/8 bg-ink-2 text-navy transition-colors group-hover:border-mint/25 group-hover:text-mint">
        <CategoryIcon category={r.category} size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-[13px] font-extrabold text-navy-deep">{r.title}</span>
          <span className="ltr hidden shrink-0 rounded-md bg-surface px-1.5 py-0.5 text-[9px] font-extrabold text-navy/70 sm:block">
            {r.id}
          </span>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px] font-bold text-mist">
          <span className="fa-tnum">
            {faNum(r.qty.toLocaleString("en-US"))} {r.unit}
          </span>
          <span className="size-1 rounded-full bg-mist/40" />
          <span>در ازای {tomanShort(r.offerValue)}</span>
          <span className="hidden size-1 rounded-full bg-mist/40 sm:block" />
          <span className="hidden sm:block">{r.created}</span>
        </div>
      </div>
      <Chip hex={st.hex} soft={st.soft} ping={r.status === "discovery"}>
        {st.label}
      </Chip>
      <button
        onClick={() =>
          go(r.status === "discovery" ? "discovery" : "pipeline", { requestId: r.id })
        }
        className="grid size-9 shrink-0 place-items-center rounded-full border border-navy/10 bg-white text-navy transition-all duration-300 hover:border-mint hover:bg-mint hover:text-white"
        aria-label={r.status === "discovery" ? "ادامهٔ کشف" : "مشاهده در پایپ‌لاین"}
      >
        <ArrowLeft size={15} />
      </button>
    </div>
  );
};

const RecentRequests: React.FC = () => {
  const { requests, go } = useApp();
  return (
    <Reveal delay={0.2}>
      <div className="glass rounded-3xl p-5 md:p-6">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <Kicker>BARTER REQUESTS</Kicker>
            <h3 className="mt-1 text-[15px] font-extrabold text-navy-deep">درخواست‌های اخیر تهاتر</h3>
          </div>
          <button
            onClick={() => go("wizard")}
            className="btn-ghost px-4 py-2 text-[11.5px]"
          >
            <FilePlus2 size={14} className="text-mint" />
            درخواست جدید
          </button>
        </div>
        <div className="divide-y divide-navy/5">
          {requests.slice(0, 5).map((r) => (
            <RequestRow key={r.id} r={r} />
          ))}
        </div>
      </div>
    </Reveal>
  );
};

/* ─── صفحه ─── */
export const Dashboard: React.FC = () => (
  <div className="space-y-4 md:space-y-6">
    <Greeting />
    <FlowStrip />
    <KpiGrid />
    <div className="grid gap-4 md:gap-6 xl:grid-cols-12">
      <div className="xl:col-span-7">
        <FunnelCard />
      </div>
      <div className="xl:col-span-5">
        <TodayCard />
      </div>
    </div>
    <RecentRequests />
  </div>
);
