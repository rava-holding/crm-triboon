import {
  Activity as ActivityIcon,
  AlertTriangle,
  GitMerge,
  ListChecks,
  Mail,
  RefreshCcw,
  StickyNote,
  ArrowLeft,
  ChevronLeft,
  Flame,
  PhoneCall,
  ClipboardList,
  Gauge,
  Radar,
  Sparkles,
  Timer,
  TrendingUp,
  Trophy,
  Users,
} from "lucide-react";
import { useMemo } from "react";
import { compact, fa, followUpTone, relDay, timeOf, toman } from "@/lib/format";
import { STAGES, type Activity } from "@/lib/data";
import { useApp } from "@/store";
import { Avatar, Bar, Btn, Card, GlowChip, Pill, Reveal, SectionHeader } from "@/components/ui";
import type { Route } from "@/components/Shell";

function activityIcon(a: Activity) {
  if (a.kind === "stage" && a.outcome === "positive") return <Trophy size={11} className="text-growth" />;
  if (a.kind === "stage" && a.outcome === "negative") return <AlertTriangle size={11} className="text-rose-soft" />;
  const map = {
    call: <PhoneCall size={11} className="text-mint" />,
    note: <StickyNote size={11} className="text-gold-deep" />,
    stage: <GitMerge size={11} className="text-vio" />,
    task: <ListChecks size={11} className="text-gold-deep" />,
    system: <RefreshCcw size={11} className="text-mist" />,
    email: <Mail size={11} className="text-growth" />,
  } as const;
  return map[a.kind];
}

export function DashboardScreen({
  onNavigate,
  onNewRequest,
}: {
  onNavigate: (r: Route) => void;
  onNewRequest: () => void;
}) {
  const { leads, requests, suppliers, supplier, setActiveRequest, setOpenLeadId } = useApp();

  const active = leads.filter((l) => l.stage !== "won" && l.stage !== "lost");
  const won = leads.filter((l) => l.stage === "won");
  const lost = leads.filter((l) => l.stage === "lost");
  const wonValue = won.reduce((s, l) => s + (l.outcome?.value ?? l.value), 0);
  const conversion = won.length + lost.length ? (won.length / (won.length + lost.length)) * 100 : 0;

  const maxStage = Math.max(1, ...STAGES.map((s) => leads.filter((l) => l.stage === s.key).length));

  const today = useMemo(() => {
    return active
      .filter((l) => l.nextAction)
      .sort((a, b) => new Date(a.nextActionAt ?? 0).getTime() - new Date(b.nextActionAt ?? 0).getTime())
      .slice(0, 5);
  }, [active]);

  const feed = useMemo(() => {
    return leads
      .flatMap((l) => l.activities.map((a) => ({ a, l })))
      .sort((x, y) => new Date(y.a.at).getTime() - new Date(x.a.at).getTime())
      .slice(0, 6);
  }, [leads]);

  return (
    <div className="space-y-5">
      {/* ---------- هدر خوش‌آمد ---------- */}
      <Reveal>
        <Card className="relative overflow-hidden p-5 md:p-7">
          <div className="bg-grid absolute inset-0 opacity-60" />
          <div
            className="absolute -left-24 -top-24 h-64 w-64 rounded-full blur-3xl"
            style={{ background: "rgba(200,25,63,0.09)" }}
          />
          <div
            className="absolute -bottom-28 left-1/3 h-56 w-56 rounded-full blur-3xl"
            style={{ background: "rgba(230,238,243,0.9)" }}
          />
          <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end">
            <div className="min-w-0 flex-1">
              <GlowChip tone="mint" ping>
                پنل داخلی تریبون
              </GlowChip>
              <h1 className="mt-3 text-xl font-extrabold leading-tight text-slate-900 md:text-3xl">
                صبح بخیر، امید — <span className="text-gradient-exchange">۲ نیاز جدید</span> در صف کشف
                است
              </h1>
              <p className="mt-2 max-w-xl text-[11.5px] leading-6 text-mist md:text-[13px]">
                امروز {fa(today.length)} پیگیری سرسپرده و {fa(active.length)} پروندهٔ باز داری. هدف MVP:
                از ثبت نیاز تا فهرست اولویت‌دار تأمین‌کننده، کمتر از یک روز کاری.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Btn onClick={onNewRequest}>
                  <Sparkles size={15} /> ثبت نیاز تهاتر
                </Btn>
                <Btn variant="ghost" onClick={() => onNavigate("discovery")}>
                  <Radar size={15} /> کشف هوشمند
                </Btn>
              </div>
            </div>

            <div className="grid shrink-0 grid-cols-3 gap-2.5 lg:w-[330px]">
              <Mini icon={<Timer size={14} />} label="زمان تا فهرست" value={`${fa("۰٫۸")} روز`} tone="growth" />
              <Mini icon={<Gauge size={14} />} label="نرخ تبدیل" value={`${fa(Math.round(conversion))}٪`} tone="mint" />
              <Mini icon={<Trophy size={14} />} label="توافق‌ها" value={fa(won.length)} tone="gold" />
            </div>
          </div>
        </Card>
      </Reveal>

      {/* ---------- KPI ---------- */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            icon: <ClipboardList size={16} />,
            label: "نیازهای فعال تهاتر",
            value: fa(requests.filter((r) => r.status !== "closed").length),
            sub: `${fa(requests.length)} نیاز ثبت‌شده`,
            tone: "#c8193f",
          },
          {
            icon: <Users size={16} />,
            label: "تأمین‌کنندهٔ کشف‌شده",
            value: fa(suppliers.length),
            sub: `${fa(suppliers.filter((s) => s.signals.crm).length)} مورد با سابقهٔ CRM`,
            tone: "#0b3d59",
          },
          {
            icon: <TrendingUp size={16} />,
            label: "ارزش توافقات بسته‌شده",
            value: compact(wonValue),
            sub: "تومان — دورهٔ جاری",
            tone: "#008a76",
          },
          {
            icon: <ActivityIcon size={16} />,
            label: "تماس‌های ثبت‌شده",
            value: fa(leads.reduce((s, l) => s + l.attempts, 0)),
            sub: "در پنل (جایگزین شیت اکسل)",
            tone: "#d97706",
          },
        ].map((k, i) => (
          <Reveal key={k.label} delay={i * 0.04}>
            <Card hover className="p-3.5 md:p-4">
              <span
                className="grid h-9 w-9 place-items-center rounded-xl"
                style={{ background: `${k.tone}14`, color: k.tone }}
              >
                {k.icon}
              </span>
              <p className="mt-3 text-[10px] text-mist">{k.label}</p>
              <p className="mt-1 text-xl font-extrabold tabular-nums text-navy-deep md:text-2xl">
                {k.value}
              </p>
              <p className="mt-1 text-[9.5px] text-mist">{k.sub}</p>
            </Card>
          </Reveal>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.15fr]">
        {/* ---------- پیگیری‌های پیشِ رو ---------- */}
        <Reveal delay={0.15}>
          <Card className="p-4 md:p-5">
            <header className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-[rgba(200,25,63,0.1)] text-mint">
                  <Flame size={15} />
                </span>
                <h3 className="text-[14.5px] font-black text-navy-deep">پیگیری‌های پیشِ رو</h3>
              </div>
              <button
                onClick={() => onNavigate("pipeline")}
                className="flex items-center gap-1 text-[11px] font-extrabold text-mint-deep transition hover:gap-2"
              >
                پایپ‌لاین کامل <ArrowLeft size={13} />
              </button>
            </header>
            <div className="space-y-2">
              {today.map((l) => {
                const sup = supplier(l.supplierId);
                const meta = STAGES.find((s) => s.key === l.stage)!;
                const tone = followUpTone(l.nextActionAt);
                const chip =
                  tone === "overdue"
                    ? { bg: "rgba(225,29,72,0.1)", fg: "#be123c" }
                    : tone === "today"
                      ? { bg: "rgba(245,158,11,0.15)", fg: "#d97706" }
                      : { bg: "rgba(61,107,140,0.12)", fg: "#3d6b8c" };
                return (
                  <button
                    key={l.id}
                    onClick={() => {
                      setActiveRequest(l.requestId);
                      setOpenLeadId(l.id);
                      onNavigate("pipeline");
                    }}
                    className="light-inset group flex w-full items-center gap-3 rounded-2xl p-3 text-right transition hover:border-[rgba(200,25,63,0.3)] hover:bg-white"
                  >
                    <Avatar name={sup?.name ?? "?"} color={meta.color} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[12.5px] font-extrabold text-navy-deep">{sup?.name}</span>
                        <span
                          className="shrink-0 rounded-full px-2 py-0.5 text-[9.5px] font-extrabold"
                          style={{ background: chip.bg, color: chip.fg }}
                        >
                          {relDay(l.nextActionAt)}
                        </span>
                      </span>
                      <span className="mt-0.5 block truncate text-[10.5px] font-bold text-mist">
                        {l.nextAction} · {compact(l.value)} ت · {l.owner}
                      </span>
                    </span>
                    <span className="hidden items-center gap-1.5 sm:flex">
                      <span
                        className="rounded-full px-2 py-1 text-[10px] font-black"
                        style={{ background: meta.bg, color: meta.color }}
                      >
                        {meta.short}
                      </span>
                      <span className="grid h-8 w-8 place-items-center rounded-full bg-surface text-mist transition group-hover:bg-mint group-hover:text-white">
                        <PhoneCall size={14} />
                      </span>
                    </span>
                    <ChevronLeft size={15} className="text-mist/40 sm:hidden" />
                  </button>
                );
              })}
              {today.length === 0 && (
                <p className="rounded-2xl border border-dashed border-[rgba(0,45,74,0.14)] p-5 text-center text-[11px] text-mist">
                  پیگیری‌ای ثبت نشده است.
                </p>
              )}
            </div>
          </Card>
        </Reveal>

        <div className="space-y-4">
          {/* ---------- قیف پایپ‌لاین ---------- */}
          <Reveal delay={0.1}>
            <Card className="p-4 md:p-5">
              <SectionHeader
                kicker="Funnel"
                title="قیف تماس تا توافق"
                desc="توزیع پرونده‌ها روی هفت وضعیت پایپ‌لاین — مرجع تصمیم روی داده."
                tone="vio"
                icon={<TrendingUp size={17} />}
              />
              <div className="mt-5 space-y-2.5">
                {STAGES.map((s) => {
                  const items = leads.filter((l) => l.stage === s.key);
                  const pct = (items.length / maxStage) * 100;
                  return (
                    <button
                      key={s.key}
                      onClick={() => onNavigate("pipeline")}
                      className="group flex w-full items-center gap-3 text-right"
                    >
                      <span className="w-[74px] shrink-0 text-[10.5px] font-extrabold md:w-[86px]" style={{ color: s.color }}>
                        {s.label}
                      </span>
                      <span className="min-w-0 flex-1">
                        <Bar value={pct} tone="mint" height={9} />
                      </span>
                      <span className="w-6 shrink-0 text-left text-[11px] font-extrabold tabular-nums text-navy-deep">
                        {fa(items.length)}
                      </span>
                      <span className="hidden w-[86px] shrink-0 text-left text-[9.5px] font-bold text-mist sm:block">
                        {compact(items.reduce((s2, l) => s2 + l.value, 0))} ت
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-2 rounded-2xl bg-surface/50 p-3">
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-white text-[#008a76]">
                  <Trophy size={15} />
                </span>
                <p className="min-w-0 flex-1 text-[10.5px] leading-5 text-navy">
                  <b>{fa(won.length)} توافق موفق</b> و {fa(lost.length)} پروندهٔ بسته‌شده با دلیل — نرخ
                  تبدیل فعلی {fa(Math.round(conversion))}٪ در برابر خط مبنا ۹٪ (۱ از ۱۱).
                </p>
                <Btn size="sm" variant="ghost" onClick={() => onNavigate("pipeline")}>
                  مشاهدهٔ پایپ‌لاین <ArrowLeft size={13} />
                </Btn>
              </div>
            </Card>
          </Reveal>

          {/* ---------- آخرین فعالیت‌ها ---------- */}
          <Reveal delay={0.2}>
            <Card className="p-4 md:p-5">
              <header className="mb-4 flex items-center gap-2">
                <RefreshCcw size={15} className="text-mint" />
                <h3 className="text-[14.5px] font-black text-navy-deep">آخرین فعالیت‌ها</h3>
              </header>
              <ol className="relative space-y-3.5 before:absolute before:inset-y-1 before:right-[7px] before:w-px before:bg-[rgba(0,45,74,0.1)]">
                {feed.map(({ a, l }) => (
                  <li key={a.id} className="relative pr-6">
                    <span className="absolute right-0 top-0.5 grid h-[15px] w-[15px] place-items-center rounded-full border border-[rgba(0,45,74,0.1)] bg-white">
                      {activityIcon(a)}
                    </span>
                    <p className="text-[11.5px] font-bold leading-5 text-navy">
                      <b className="text-navy-deep">{supplier(l.supplierId)?.name}</b> — {a.title}
                    </p>
                    <p className="mt-0.5 text-[9.5px] font-bold text-mist/70">
                      {relDay(a.at)} · {timeOf(a.at)} · {a.by}
                    </p>
                  </li>
                ))}
              </ol>
            </Card>
          </Reveal>
        </div>
      </div>

      {/* ---------- نیازها ---------- */}
      <Reveal delay={0.25}>
        <Card className="p-4 md:p-5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              <h3 className="text-[14px] font-extrabold text-slate-900">نیازهای در جریان</h3>
              <p className="mt-1 text-[10.5px] text-mist">
                مجموع ارزش تخمینی: {toman(requests.reduce((s, r) => s + r.valueEstimate, 0))}
              </p>
            </div>
            <Btn size="sm" variant="ghost" onClick={() => onNavigate("requests")}>
              همهٔ نیازها <ArrowLeft size={13} />
            </Btn>
          </div>

          <div className="mt-4 grid gap-2.5 md:grid-cols-2">
            {requests.slice(0, 4).map((r) => {
              const rl = leads.filter((l) => l.requestId === r.id);
              const closed = rl.filter((l) => l.stage === "won" || l.stage === "lost").length;
              const pct = rl.length ? (closed / rl.length) * 100 : 0;
              return (
                <button
                  key={r.id}
                  onClick={() => {
                    setActiveRequest(r.id);
                    onNavigate("discovery");
                  }}
                  className="light-inset flex flex-col gap-2.5 rounded-2xl p-3.5 text-right transition hover:border-[rgba(200,25,63,0.25)]"
                >
                  <div className="flex items-start gap-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-extrabold text-navy">
                        {r.title}
                      </span>
                      <span className="mt-1 block text-[9.5px] text-mist ltr">
                        {r.code} · {r.owner}
                      </span>
                    </span>
                    <Pill>{r.category}</Pill>
                  </div>
                  <div className="flex items-center gap-2 text-[9.5px] text-mist">
                    <span>{toman(r.valueEstimate)}</span>
                    <span className="ms-auto">{fa(rl.length)} پرونده</span>
                  </div>
                  <Bar value={pct} tone="growth" />
                </button>
              );
            })}
          </div>
        </Card>
      </Reveal>
    </div>
  );
}

function Mini({
  icon,
  label,
  value,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  tone: string;
}) {
  return (
    <div className="rounded-2xl border border-[rgba(0,45,74,0.08)] bg-white/70 p-3 backdrop-blur">
      <span className="grid h-7 w-7 place-items-center rounded-lg" style={{ background: `${tone}14`, color: tone }}>
        {icon}
      </span>
      <p className="mt-2 text-[9.5px] text-mist">{label}</p>
      <p className="text-[13px] font-extrabold text-navy-deep">{value}</p>
    </div>
  );
}
