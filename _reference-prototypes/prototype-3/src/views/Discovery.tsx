import React, { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowUpDown,
  Award,
  Building2,
  CalendarClock,
  Check,
  ChevronDown,
  Globe,
  Info,
  ListFilter,
  MapPin,
  Network,
  Phone,
  Radar,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Timer,
  Users,
} from "lucide-react";
import { cn } from "../utils/cn";
import { useApp } from "../store";
import { CRM_LABEL, RISK_LABEL, suppliers, type Supplier } from "../lib/data";
import { faNum } from "../lib/format";
import { AvatarInitial, Chip, Meter, Reveal, ScoreRing, scoreTier } from "../components/ui";
import { CategoryIcon } from "./Dashboard";

/* ═══ مرحلهٔ اسکن هوشمند ═══ */

const SCAN_STEPS = [
  "اتصال به منابع جست‌وجو و لیست‌های صنفی",
  "تحلیل متن نیاز و پروفایل پیشنهاد تهاتر",
  "غنی‌سازی: وب‌گاه، شبکهٔ اجتماعی و رفرنس CRM",
  "اعتبارسنجی شمارهٔ تماس و مدارک ثبتی",
  "امتیازدهی و اولویت‌بندی نهایی",
];

const ScanStage: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const [progress, setProgress] = useState(0);
  const [step, setStep] = useState(0);

  useEffect(() => {
    const total = 3400;
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / total);
      setProgress(Math.floor(p * 100));
      setStep(Math.min(SCAN_STEPS.length - 1, Math.floor(p * SCAN_STEPS.length)));
      if (p < 1) raf = requestAnimationFrame(tick);
      else window.setTimeout(onDone, 420);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [onDone]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 0.98 }}
      className="glass mx-auto max-w-2xl rounded-[28px] p-6 md:p-10"
    >
      <div className="flex flex-col items-center text-center">
        {/* رادار */}
        <div className="relative grid size-52 place-items-center md:size-60">
          <div className="absolute inset-0 rounded-full border border-navy/8" />
          <div className="absolute inset-4 rounded-full border border-navy/8" />
          <div className="absolute inset-9 rounded-full border border-navy/10 bg-white/60" />
          {/* جاروی رادار */}
          <div className="absolute inset-0 animate-radar rounded-full">
            <div
              className="absolute inset-0 rounded-full"
              style={{
                background:
                  "conic-gradient(from 0deg, rgba(200,25,63,.55), rgba(200,25,63,.14) 22%, transparent 36%)",
                maskImage: "radial-gradient(circle, #000 30%, #000 100%)",
              }}
            />
          </div>
          <div className="absolute inset-12 rounded-full border border-dashed border-mint/25" />
          {/* لکه‌ها */}
          {[
            { top: "18%", right: "62%", d: 0.4, hex: "#008a76" },
            { top: "58%", right: "20%", d: 1.0, hex: "#c8193f" },
            { top: "70%", right: "64%", d: 1.6, hex: "#0b3d59" },
            { top: "30%", right: "28%", d: 2.2, hex: "#d97706" },
          ].map((b, i) => (
            <motion.span
              key={i}
              className="absolute size-2.5 rounded-full"
              style={{ top: b.top, right: b.right, background: b.hex, boxShadow: `0 0 12px 1px ${b.hex}aa` }}
              animate={{ opacity: [0.15, 1, 0.15], scale: [0.8, 1.15, 0.8] }}
              transition={{ duration: 1.8, delay: b.d, repeat: Infinity }}
            />
          ))}
          <div className="relative grid size-16 place-items-center rounded-full bg-white shadow-[0_10px_30px_-10px_rgba(200,25,63,.5)] ring-1 ring-mint/20">
            <Radar size={26} className="text-mint animate-float-y" />
          </div>
        </div>

        <p className="mt-6 text-[15px] font-extrabold text-navy-deep md:text-lg">
          موتور کشف تریبون در حال جست‌وجو…
        </p>
        <p className="mt-1 text-[11.5px] font-medium text-mist">
          وب‌گاه‌ها، لیست‌های صنفی، شبکه‌های اجتماعی و رفرنس‌های CRM تریبون
        </p>

        {/* درصد */}
        <div className="mt-6 w-full max-w-sm">
          <div className="mb-2 flex items-center justify-between text-[11px] font-extrabold">
            <span className="text-mist">پیشرفت تحلیل</span>
            <span className="text-mint fa-tnum">٪{faNum(progress)}</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-surface">
            <div
              className="h-full rounded-full transition-[width] duration-150"
              style={{
                width: `${progress}%`,
                background: "linear-gradient(90deg, #0b3d59, #c8193f)",
              }}
            />
          </div>
        </div>

        {/* گام‌ها */}
        <div className="mt-6 w-full max-w-sm space-y-1.5">
          {SCAN_STEPS.map((s, i) => {
            const done = i < step || (i === step && progress === 100);
            const cur = i === step && progress < 100;
            return (
              <div
                key={s}
                className={cn(
                  "flex items-center gap-2.5 rounded-xl px-3 py-2 text-right transition-colors",
                  cur ? "bg-mint/[0.06]" : "bg-transparent"
                )}
              >
                <span
                  className={cn(
                    "grid size-5 shrink-0 place-items-center rounded-full transition-all",
                    done ? "bg-growth text-white" : cur ? "bg-mint/15 text-mint" : "bg-surface text-mist/50"
                  )}
                >
                  {done ? (
                    <Check size={11} strokeWidth={3.5} />
                  ) : (
                    <span className="size-1.5 rounded-full bg-current opacity-70" />
                  )}
                </span>
                <span
                  className={cn(
                    "text-[11.5px] font-bold",
                    done ? "text-growth-deep" : cur ? "text-navy-deep" : "text-mist/60"
                  )}
                >
                  {s}
                </span>
                {cur && (
                  <span className="mr-auto size-3 shrink-0 animate-spin rounded-full border-2 border-mint/25 border-t-mint" />
                )}
              </div>
            );
          })}
        </div>

        <button
          onClick={onDone}
          className="mt-5 text-[11px] font-bold text-mist underline-offset-4 hover:underline"
        >
          رد کردن نمایش تحلیل
        </button>
      </div>
    </motion.div>
  );
};

/* ═══ کارت تأمین‌کننده ═══ */

const SupplierCard: React.FC<{
  s: Supplier;
  idx: number;
  selected: boolean;
  alreadyAdded: boolean;
  below: boolean;
  top?: boolean;
  onToggle: (id: string) => void;
}> = ({ s, idx, selected, alreadyAdded, below, top, onToggle }) => {
  const crm = CRM_LABEL[s.crm];
  const risk = RISK_LABEL[s.risk];
  return (
    <motion.article
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.55, delay: 0.05 + idx * 0.05, ease: [0.22, 1, 0.36, 1] }}
      className={cn(
        "glass relative flex flex-col rounded-3xl p-4 transition-all duration-300 md:p-5",
        !below && "hover:-translate-y-1",
        selected && "ring-2 ring-mint/60",
        below && "opacity-70"
      )}
    >
      {top && (
        <span className="absolute -top-2.5 right-5 z-10 flex items-center gap-1 rounded-full bg-gold px-3 py-1 text-[9.5px] font-extrabold text-navy-deep shadow-[0_6px_14px_-4px_rgba(245,158,11,.7)]">
          <Sparkles size={10} />
          پیشنهاد اول سیستم
        </span>
      )}
      {/* سربرگ */}
      <div className="flex items-start gap-3">
        <AvatarInitial name={s.name} size={46} />
        <div className="min-w-0 flex-1">
          <h4 className="truncate text-[14px] font-extrabold text-navy-deep">{s.name}</h4>
          <p className="mt-0.5 truncate text-[10.5px] font-bold text-mist">{s.field}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Chip hex="#3d6b8c" soft="rgba(61,107,140,.08)" icon={<MapPin size={10} />}>
              {s.city}
            </Chip>
            <Chip hex={crm.hex} soft={crm.soft} icon={s.crm !== "new" ? <Building2 size={10} /> : <Sparkles size={10} />}>
              {crm.label}
            </Chip>
          </div>
        </div>
        <div className="flex flex-col items-center gap-1">
          <ScoreRing score={s.score} size={54} />
          <span className="text-[8.5px] font-extrabold" style={{ color: scoreTier(s.score) }}>
            امتیاز تطبیق
          </span>
        </div>
      </div>

      {/* چرا؟ */}
      <div className="mt-3.5 flex items-start gap-2 rounded-2xl border border-dashed border-mint/25 bg-mint/[0.04] px-3 py-2.5">
        <Sparkles size={13} className="mt-0.5 shrink-0 text-mint" />
        <p className="text-[11px] font-semibold leading-5 text-navy/90">{s.why}</p>
      </div>

      {s.crmNote && (
        <p className="mt-2 flex items-center gap-1.5 text-[10px] font-bold text-vio">
          <Award size={11} />
          {s.crmNote}
        </p>
      )}

      {/* غنی‌سازی */}
      <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {[
          { k: "تأسیس", v: s.founded, icon: CalendarClock },
          { k: "پرسنل", v: s.employees, icon: Users },
          { k: "تهاتر قبلی", v: faNum(s.pastBarter), icon: Network },
          { k: "منابع", v: faNum(s.sources.length), icon: Globe },
        ].map((m) => (
          <div key={m.k} className="rounded-xl bg-ink-2/80 px-2.5 py-2">
            <div className="flex items-center gap-1 text-[9px] font-extrabold text-mist">
              <m.icon size={10} />
              {m.k}
            </div>
            <div className="mt-1 truncate text-[10.5px] font-extrabold text-navy-deep fa-tnum">{m.v}</div>
          </div>
        ))}
      </div>

      {/* تماس */}
      <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-navy/8 bg-white px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface text-navy">
            <Phone size={13} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[11.5px] font-extrabold text-navy-deep">
              {s.contact} <span className="font-bold text-mist">· {s.role}</span>
            </p>
            <p className="ltr text-right text-[10.5px] font-bold text-mist fa-tnum">{s.phone}</p>
          </div>
        </div>
        {s.site !== "—" && (
          <a
            href={`https://${s.site}`}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.preventDefault()}
            className="ltr hidden shrink-0 items-center gap-1 rounded-lg bg-ink-2 px-2 py-1 text-[9.5px] font-extrabold text-sky-soft sm:flex"
          >
            <Globe size={10} />
            {s.site}
          </a>
        )}
      </div>

      {/* پابرگا */}
      <div className="mt-3.5 flex items-center gap-2">
        <Chip hex={risk.hex} soft={risk.soft} className="shrink-0">
          ریسک: {risk.label.replace("ریسک ", "")}
        </Chip>
        <span className="flex items-center gap-1 text-[9.5px] font-bold text-mist">
          <ShieldCheck size={11} className="text-growth-deep" />
          تأیید شده: {s.verifiedAt}
        </span>
        <div className="mr-auto">
          {below ? (
            <span className="rounded-full border border-dashed border-mist/30 px-3 py-1.5 text-[10px] font-extrabold text-mist">
              زیر آستانهٔ امتیاز — صف نظارت
            </span>
          ) : alreadyAdded ? (
            <span className="flex items-center gap-1.5 rounded-full bg-growth/10 px-3.5 py-1.5 text-[10.5px] font-extrabold text-growth-deep">
              <Check size={12} strokeWidth={3} />
              وارد پایپ‌لاین شد
            </span>
          ) : (
            <button
              onClick={() => onToggle(s.id)}
              className={cn(
                "rounded-full px-4 py-2 text-[11px] font-extrabold transition-all duration-200",
                selected
                  ? "bg-mint text-white shadow-[0_8px_18px_-6px_rgba(200,25,63,.55)]"
                  : "border border-mint/40 bg-white text-mint-deep hover:bg-mint/[0.06]"
              )}
              aria-pressed={selected}
            >
              {selected ? "✓ انتخاب شد" : "افزودن به پایپ‌لاین"}
            </button>
          )}
        </div>
      </div>

      <Meter value={s.score} hex={scoreTier(s.score)} className="mt-3.5" />
    </motion.article>
  );
};

/* ═══ صفحهٔ کشف ═══ */

type FilterKey = "all" | "crm" | "fresh" | "lowrisk";

export const Discovery: React.FC = () => {
  const {
    requests,
    activeRequestId,
    setActiveRequestId,
    scanPending,
    clearScanPending,
    scannedIds,
    markScanned,
    addedKeys,
    addSuppliersToPipeline,
    go,
    toast,
  } = useApp();

  const request = requests.find((r) => r.id === activeRequestId) ?? requests[0];
  const isMicDemo = request.category.includes("صوت") || request.id === "BR-1405-084";
  /* درخواست‌های از پیش موجودِ غیر صوتی: قبلاً وارد پایپ‌لاین شده‌اند */
  const seedNonMic = ["BR-1405-083", "BR-1405-082", "BR-1405-081", "BR-1405-080"].includes(request.id);

  const [scanning, setScanning] = useState(
    () => !seedNonMic && (scanPending || !scannedIds.has(request.id))
  );
  const [overrideEmpty, setOverrideEmpty] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [sortDesc, setSortDesc] = useState(true);
  const [showWatchlist, setShowWatchlist] = useState(false);

  useEffect(() => {
    setOverrideEmpty(false);
    setScanning(
      !seedNonMic && (scanPending || !scannedIds.has(request.id))
    );
    setSelected([]);
    setShowWatchlist(false);
    window.scrollTo({ top: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request.id]);

  const scanDone = () => {
    markScanned(request.id);
    clearScanPending();
    setScanning(false);
    setOverrideEmpty(true);
  };

  const qualified = useMemo(() => suppliers.filter((s) => s.score >= request.minScore), [request.minScore]);
  const watchlist = useMemo(() => suppliers.filter((s) => s.score < request.minScore), [request.minScore]);

  const display = useMemo(() => {
    let list = [...qualified];
    if (filter === "crm") list = list.filter((s) => s.crm !== "new");
    if (filter === "fresh") list = list.filter((s) => s.crm === "new");
    if (filter === "lowrisk") list = list.filter((s) => s.risk === "low");
    list.sort((a, b) => (sortDesc ? b.score - a.score : a.score - b.score));
    return list;
  }, [qualified, filter, sortDesc]);

  const toggle = (id: string) =>
    setSelected((sel) => (sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]));

  const commitSelection = () => {
    const list = suppliers.filter((s) => selected.includes(s.id));
    const n = addSuppliersToPipeline(list, request);
    if (n > 0) {
      toast(
        `${faNum(n)} لید به پایپ‌لاین اضافه شد`,
        "mint",
        "تایید اولیه ثبت و به کارشناس تهاتر تخصیص یافت"
      );
      setSelected([]);
    }
  };

  const addedCount = qualified.filter((s) => addedKeys.includes(`${request.id}:${s.id}`)).length;

  /* حالت نمایش بدنه */
  const showEmptyTab = seedNonMic && !overrideEmpty && !scanning;
  const showScan = scanning && !(seedNonMic && !overrideEmpty);

  return (
    <div className="mx-auto max-w-6xl space-y-5 md:space-y-6">
      {/* هدر درخواست */}
      <Reveal>
        <div className="glass overflow-hidden rounded-[26px]">
          <div className="border-b border-navy/8 bg-gradient-to-l from-mint/[0.05] to-transparent p-4 md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3.5">
                <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-navy-deep text-white shadow-lg">
                  <Radar size={20} />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate text-[15.5px] font-extrabold text-navy-deep md:text-lg">
                      کشف تأمین‌کننده برای «{request.title}»
                    </h2>
                    <span className="ltr hidden rounded-md bg-navy-deep px-1.5 py-0.5 text-[9px] font-extrabold text-white sm:inline">
                      {request.id}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px] font-bold text-mist">
                    <span className="flex items-center gap-1">
                      <CategoryIcon category={request.category} size={11} />
                      {request.category}
                    </span>
                    <span className="size-1 rounded-full bg-mist/40" />
                    <span className="fa-tnum">
                      {faNum(request.qty)} {request.unit}
                    </span>
                    <span className="hidden size-1 rounded-full bg-mist/40 sm:block" />
                    <span className="hidden sm:block">پیشنهاد: {request.offerTitle}</span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Chip hex="#006b5c" soft="rgba(0,138,118,.1)" icon={<Timer size={11} />}>
                  هدف: کمتر از ۱ روز کاری
                </Chip>
                <button
                  onClick={() => {
                    setOverrideEmpty(true);
                    setScanning(true);
                  }}
                  className="btn-ghost px-3.5 py-2 text-[11px]"
                >
                  <RotateCw size={13} />
                  اجرای مجدد
                </button>
              </div>
            </div>
          </div>

          {/* انتخاب درخواست */}
          <div className="flex items-center gap-2 overflow-x-auto px-4 py-3 no-scrollbar md:px-5">
            <span className="shrink-0 text-[10px] font-extrabold text-mist">درخواست:</span>
            {requests.slice(0, 6).map((r) => (
              <button
                key={r.id}
                onClick={() => setActiveRequestId(r.id)}
                className={cn(
                  "shrink-0 rounded-full border px-3.5 py-2 text-[11px] font-extrabold transition-all",
                  r.id === request.id
                    ? "border-mint/50 bg-mint text-white shadow-[0_8px_18px_-8px_rgba(200,25,63,.6)]"
                    : "border-navy/12 bg-white text-navy/80 hover:border-navy/30"
                )}
              >
                {r.title}
              </button>
            ))}
          </div>
        </div>
      </Reveal>

      {/* داخل اسکن */}
      <AnimatePresence mode="wait">
        {showScan ? (
          <ScanStage key="scan" onDone={scanDone} />
        ) : showEmptyTab ? (
          <motion.div
            key="empty"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            className="glass mx-auto max-w-xl rounded-[26px] p-8 text-center"
          >
            <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-growth/10 text-growth-deep">
              <ShieldCheck size={24} />
            </span>
            <h3 className="mt-4 text-[15px] font-extrabold text-navy-deep">
              کشف این درخواست قبلاً کامل شده
            </h3>
            <p className="mx-auto mt-2 max-w-sm text-[12px] font-medium leading-6 text-mist">
              لیدهای «{request.title}» هم‌اکنون در پایپ‌لاین تماس در حال پیگیری‌اند؛ نتیجهٔ هر تماس و وضعیت مذاکره‌ها را زنده ببینید.
            </p>
            <button onClick={() => go("pipeline")} className="btn-triboon mt-5 px-6 py-3 text-[12.5px]">
              <Network size={15} />
              مشاهدهٔ پایپ‌لاین
            </button>
          </motion.div>
        ) : (
          <motion.div key="results" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {/* آمار اسکن */}
            <div className="mb-5 grid grid-cols-3 gap-3">
              {[
                { label: "منبع بررسی‌شده", value: "۱۲٬۴۸۰", hex: "#3d6b8c" },
                { label: "منطبق اولیه", value: faNum(suppliers.length * 3 - 2), hex: "#0b3d59" },
                {
                  label: `واجد شرایط (امتیاز ≥ ${faNum(request.minScore)})`,
                  value: faNum(qualified.length),
                  hex: "#008a76",
                },
              ].map((s) => (
                <div key={s.label} className="glass rounded-2xl px-3.5 py-3 md:px-5 md:py-4">
                  <span className="block text-[19px] font-extrabold leading-none fa-tnum md:text-[24px]" style={{ color: s.hex }}>
                    {s.value}
                  </span>
                  <span className="mt-1.5 block text-[9.5px] font-extrabold leading-4 text-mist md:text-[10.5px]">
                    {s.label}
                  </span>
                </div>
              ))}
            </div>

            <div className="mb-4 flex items-start gap-2 rounded-2xl border border-sky-soft/25 bg-sky-soft/[0.06] px-4 py-3">
              <Info size={14} className="mt-0.5 shrink-0 text-sky-soft" />
              <p className="text-[11px] font-semibold leading-5 text-navy/85">
                {isMicDemo
                  ? "محیط نمایشی: موتور کشف روی دیتاست نمونهٔ «تجهیزات صوتی و استودیویی» با منابع ساختگی اجرا شده — جریان کامل محصول واقعی را دنبال می‌کند."
                  : `محیط نمایشی: برای نمایش جریان کامل، نتایج از دیتاست نمونهٔ «تجهیزات صوتی» سرو می‌شود؛ در محصول واقعی خروجی دقیقاً بر اساس «${request.title}» و ترجیحات ثبت‌شدهٔ شما ساخته می‌شود.`}
              </p>
            </div>

            {/* نوار ابزار نتایج */}
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-1.5 text-[11px] font-extrabold text-mist">
                <ListFilter size={13} />
                نمایش:
              </span>
              {(
                [
                  ["all", "همه"],
                  ["crm", "در CRM"],
                  ["fresh", "کشف جدید"],
                  ["lowrisk", "ریسک کم"],
                ] as [FilterKey, string][]
              ).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setFilter(k)}
                  className={cn(
                    "rounded-full border px-3.5 py-2 text-[11px] font-extrabold transition-all",
                    filter === k
                      ? "border-navy-deep bg-navy-deep text-white"
                      : "border-navy/12 bg-white text-navy/80 hover:border-navy/30"
                  )}
                >
                  {label}
                </button>
              ))}
              <button
                onClick={() => setSortDesc((s) => !s)}
                className="btn-ghost mr-auto px-3.5 py-2 text-[11px]"
              >
                <ArrowUpDown size={12} />
                {sortDesc ? "بالاترین امتیاز" : "کمترین امتیاز"}
              </button>
            </div>

            {/* سربرگ فهرست */}
            <div className="mb-3 flex items-center justify-between px-1">
              <h3 className="text-[13.5px] font-extrabold text-navy-deep">فهرست اولویت‌دار تأمین‌کننده‌ها</h3>
              <span className="text-[10.5px] font-bold text-mist fa-tnum">
                {faNum(display.length)} از {faNum(qualified.length)} مورد واجد شرایط
              </span>
            </div>

            {/* کارت‌ها */}
            <div className="grid gap-3.5 lg:grid-cols-2">
              {display.map((s, i) => (
                <SupplierCard
                  key={s.id}
                  s={s}
                  idx={i}
                  selected={selected.includes(s.id)}
                  alreadyAdded={addedKeys.includes(`${request.id}:${s.id}`)}
                  below={false}
                  top={i === 0 && !addedKeys.includes(`${request.id}:${s.id}`)}
                  onToggle={toggle}
                />
              ))}
            </div>

            {/* صف نظارت */}
            {watchlist.length > 0 && (
              <div className="mt-5">
                <button
                  onClick={() => setShowWatchlist((v) => !v)}
                  className="flex w-full items-center justify-between rounded-2xl border border-dashed border-navy/15 bg-white/60 px-4 py-3 text-[12px] font-extrabold text-navy transition hover:border-navy/30"
                >
                  <span className="fa-tnum">
                    {faNum(watchlist.length)} مورد زیر آستانهٔ امتیاز {faNum(request.minScore)} — صف نظارت
                  </span>
                  <ChevronDown
                    size={15}
                    className={cn("transition-transform duration-300", showWatchlist && "rotate-180")}
                  />
                </button>
                <AnimatePresence>
                  {showWatchlist && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="grid gap-3.5 pt-4 lg:grid-cols-2">
                        {watchlist.map((s, i) => (
                          <SupplierCard
                            key={s.id}
                            s={s}
                            idx={i}
                            selected={false}
                            alreadyAdded={false}
                            below
                            onToggle={() => {}}
                          />
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {addedCount > 0 && (
              <div className="mt-5 flex items-center justify-center">
                <button
                  onClick={() => go("pipeline")}
                  className="btn-ghost px-5 py-2.5 text-[12px]"
                >
                  <Network size={14} className="text-mint" />
                  <span className="fa-tnum">{faNum(addedCount)} لید این درخواست در پایپ‌لاین است — مشاهدهٔ پایپ‌لاین</span>
                </button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* نوار انتخاب چندتایی */}
      <AnimatePresence>
        {selected.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 30, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-x-4 bottom-[calc(96px+env(safe-area-inset-bottom))] z-[55] mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl bg-navy-deep px-4 py-3 text-white shadow-2xl lg:bottom-8"
          >
            <span className="text-[12px] font-extrabold fa-tnum">
              {faNum(selected.length)} تأمین‌کننده انتخاب شد
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setSelected([])}
                className="rounded-full px-3 py-2 text-[11px] font-bold text-white/70 transition hover:text-white"
              >
                لغو
              </button>
              <button onClick={commitSelection} className="btn-triboon px-4 py-2 text-[12px]">
                <Check size={14} strokeWidth={3} />
                تأیید و افزودن
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
