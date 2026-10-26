import { AnimatePresence, motion } from "framer-motion";
import {
  BadgeCheck,
  Building2,
  ChevronDown,
  Database,
  ExternalLink,
  FileSearch,
  Filter,
  Globe,
  AtSign,
  MapPin,
  Phone,
  Plus,
  Radar,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  Users,
} from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "@/utils/cn";
import { fa, toman } from "@/lib/format";
import { DISCOVERY_STEPS, type Supplier } from "@/lib/data";
import { useApp } from "@/store";
import {
  Btn,
  Card,
  CategoryIcon,
  Pill,
  Reveal,
  ScoreRing,
  SectionHeader,
  Sheet,
} from "@/components/ui";
import { useIsDesktop } from "@/lib/hooks";

export function DiscoveryScreen() {
  const {
    requests,
    suppliers,
    leads,
    activeRequestId,
    setActiveRequest,
    addLead,
    toast,
    discovery,
  } = useApp();
  const isDesktop = useIsDesktop();

  const [q, setQ] = useState("");
  const [minScore, setMinScore] = useState(50);
  const [crmOnly, setCrmOnly] = useState(false);
  const [cityFilter, setCityFilter] = useState("همه");
  const [sort, setSort] = useState<"score" | "calls" | "risk">("score");
  const [open, setOpen] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Supplier | null>(null);

  const requestId = requests.some((r) => r.id === activeRequestId)
    ? activeRequestId
    : (requests[0]?.id ?? "");
  const request = requests.find((r) => r.id === requestId);

  const results = useMemo(() => {
    let list = suppliers.filter((s) => s.forRequests.includes(requestId));
    if (q.trim()) {
      const needle = q.trim().toLowerCase();
      list = list.filter((s) =>
        [s.name, s.category, s.city, ...s.products, ...s.tags].join(" ").toLowerCase().includes(needle)
      );
    }
    list = list.filter((s) => s.score >= minScore);
    if (crmOnly) list = list.filter((s) => s.signals.crm);
    if (cityFilter !== "همه")
      list = list.filter((s) => s.city.split(" ")[0].includes(cityFilter));
    list = [...list].sort((a, b) => {
      if (sort === "score") return b.score - a.score;
      if (sort === "calls") return b.crmCalls - a.crmCalls;
      return a.score - b.score;
    });
    return list;
  }, [suppliers, requestId, q, minScore, crmOnly, cityFilter, sort]);

  const inPipeline = (sid: string) => leads.some((l) => l.supplierId === sid && l.requestId === requestId);
  const running = discovery?.requestId === requestId && discovery.active;

  const add = (s: Supplier) => {
    if (inPipeline(s.id)) {
      toast({ tone: "gold", title: "قبلاً اضافه شده", detail: `${s.name} در پایپ‌لاین این نیاز است` });
      return;
    }
    addLead(s.id, requestId);
    toast({
      tone: "growth",
      title: "به پایپ‌لاین اضافه شد",
      detail: `${s.name} · وضعیت اولیه: کشف‌شده`,
    });
  };

  const openDetail = (s: Supplier) => (isDesktop ? setOpen(s.id) : setSheet(s));
  const selected = suppliers.find((s) => s.id === open) ?? null;

  return (
    <div className="space-y-5">
      <Reveal>
        <SectionHeader
          kicker="Smart Discovery"
          title="کشف هوشمند تأمین‌کننده"
          desc="موتور کشف، وب و CRM تریبون را همزمان می‌گرداند، اطلاعات تماس را غنی می‌کند و به هر گزینه امتیاز اعتماد می‌دهد."
          tone="mint"
          icon={<Radar size={18} />}
        />
      </Reveal>

      {/* ---------- انتخاب نیاز ---------- */}
      <Reveal delay={0.05}>
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
          {requests.map((r) => {
            const on = r.id === activeRequestId;
            return (
              <button
                key={r.id}
                onClick={() => setActiveRequest(r.id)}
                className={cn(
                  "flex shrink-0 items-center gap-2.5 rounded-2xl border px-3 py-2.5 transition",
                  on ? "shadow-[0_10px_26px_-18px_rgba(200,25,63,0.7)]" : "hover:border-[rgba(0,45,74,0.2)]"
                )}
                style={{
                  background: on ? "#fff" : "rgba(255,255,255,0.7)",
                  borderColor: on ? "rgba(200,25,63,0.32)" : "rgba(0,45,74,0.1)",
                }}
              >
                <span
                  className="grid h-8 w-8 place-items-center rounded-xl"
                  style={{ background: on ? "#c8193f" : "#e6eef3", color: on ? "#fff" : "#004557" }}
                >
                  <CategoryIcon icon={r.icon} size={15} />
                </span>
                <span className="text-right">
                  <span className="block max-w-[190px] truncate text-[11.5px] font-extrabold text-navy">
                    {r.title}
                  </span>
                  <span className="mt-0.5 block text-[9px] text-mist ltr">
                    {r.code} · {fa(r.matched)} تأمین‌کننده
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </Reveal>

      {/* ---------- نوار جست‌وجو ---------- */}
      <Reveal delay={0.1}>
        <Card className="p-3 md:p-4">
          <div className="flex flex-col gap-3">
            <div className="flex items-stretch gap-2">
              <div className="relative flex-1">
                <Search
                  size={16}
                  className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-mist"
                />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={
                    request ? `در نتایج «${request.title}» جست‌وجو کنید…` : "جست‌وجوی کالا یا شرکت…"
                  }
                  className="field h-11 pe-4 ps-11 text-[12.5px]"
                />
              </div>
              <Btn className="h-11" onClick={() => toast({ tone: "mint", title: "کشف مجدد اجرا شد", detail: "منابع وب و CRM دوباره بررسی شدند" })}>
                <RefreshCw size={15} />
                <span className="hidden sm:inline">کشف مجدد</span>
              </Btn>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-1.5 text-[10px] font-extrabold text-mist">
                <Filter size={13} /> فیلترها
              </span>

              <div className="flex items-center gap-1.5 rounded-full border border-[rgba(0,45,74,0.12)] bg-white px-3 py-1.5">
                <span className="text-[10px] font-bold text-mist">حداقل امتیاز</span>
                {[50, 70, 85].map((v) => (
                  <button
                    key={v}
                    onClick={() => setMinScore(v)}
                    className="rounded-full px-2 py-0.5 text-[10px] font-extrabold transition"
                    style={{
                      background: minScore === v ? "#c8193f" : "#f1f5f9",
                      color: minScore === v ? "#fff" : "#5b6472",
                    }}
                  >
                    {fa(v)}
                  </button>
                ))}
              </div>

              <button
                onClick={() => setCrmOnly((v) => !v)}
                className="chip transition"
                style={{
                  background: crmOnly ? "rgba(0,138,118,0.09)" : "#fff",
                  borderColor: crmOnly ? "rgba(0,138,118,0.3)" : "rgba(0,45,74,0.12)",
                  color: crmOnly ? "#008a76" : "#004557",
                }}
              >
                <Database size={11} /> فقط با سابقهٔ CRM
              </button>

              <select
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value)}
                className="chip cursor-pointer appearance-none bg-white !py-1.5"
              >
                {["همه", "تهران", "کرج", "اصفهان", "قزوین", "البرز"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>

              <div className="ms-auto flex items-center gap-1 rounded-full bg-surface/70 p-1">
                {(
                  [
                    ["score", "امتیاز"],
                    ["calls", "سابقه"],
                    ["risk", "ریسک"],
                  ] as const
                ).map(([k, l]) => (
                  <button
                    key={k}
                    onClick={() => setSort(k)}
                    className="rounded-full px-2.5 py-1 text-[10px] font-extrabold transition"
                    style={{
                      background: sort === k ? "#fff" : "transparent",
                      color: sort === k ? "#004557" : "#5b6472",
                      boxShadow: sort === k ? "0 1px 4px rgba(0,45,74,0.14)" : undefined,
                    }}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[rgba(0,45,74,0.06)] pt-3 text-[10px] text-mist">
              <span>
                <b className="text-navy">{fa(results.length)}</b> نتیجه از{" "}
                {fa(suppliers.filter((s) => s.forRequests.includes(requestId)).length)} منبع
              </span>
              <span className="hidden items-center gap-1 sm:flex">
                <FileSearch size={12} /> زمان کشف: <b className="text-navy">{fa("۴٫۲")} دقیقه</b>
              </span>
              <span className="hidden items-center gap-1 md:flex">
                <Database size={12} /> تطبیق CRM:{" "}
                <b className="text-navy">
                  {fa(results.filter((r) => r.signals.crm).length)} از {fa(results.length)}
                </b>
              </span>
            </div>
          </div>
        </Card>
      </Reveal>

      {/* ---------- در حال کشف ---------- */}
      <AnimatePresence>
        {running && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <Card className="p-4">
              <div className="flex items-center gap-3">
                <Radar size={18} className="animate-spin-slower text-mint" />
                <div className="flex-1">
                  <p className="text-[12px] font-extrabold text-navy">کشف خودکار در جریان است…</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {DISCOVERY_STEPS.map((s, i) => (
                      <span
                        key={s.key}
                        className="chip"
                        style={{
                          background: i < (discovery?.step ?? 0) ? "rgba(0,138,118,0.08)" : "#fff",
                          borderColor:
                            i < (discovery?.step ?? 0) ? "rgba(0,138,118,0.3)" : "rgba(0,45,74,0.12)",
                        }}
                      >
                        {i < (discovery?.step ?? 0) ? "✓" : "•"} {s.label}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ---------- نتایج ---------- */}
      <div className={cn("grid gap-4", isDesktop && open ? "xl:grid-cols-[1fr_380px]" : "")}>
        <div className="space-y-3">
          <AnimatePresence mode="popLayout">
            {results.map((s, i) => (
              <motion.div
                key={s.id}
                layout
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.98 }}
                transition={{ duration: 0.35, delay: i * 0.03, ease: [0.22, 1, 0.36, 1] }}
              >
                <ResultCard
                  s={s}
                  rank={i + 1}
                  added={inPipeline(s.id)}
                  expanded={expanded === s.id}
                  onToggle={() => setExpanded(expanded === s.id ? null : s.id)}
                  onAdd={() => add(s)}
                  onOpen={() => openDetail(s)}
                  highlight={open === s.id}
                />
              </motion.div>
            ))}
          </AnimatePresence>

          {results.length === 0 && (
            <Card className="grid place-items-center gap-3 p-10 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-surface text-mist">
                <Search size={22} />
              </span>
              <p className="text-sm font-extrabold text-navy">نتیجه‌ای با این فیلترها پیدا نشد</p>
              <p className="max-w-sm text-[11px] leading-6 text-mist">
                آستانهٔ امتیاز را کمتر کنید یا جست‌وجو را به منابع جدید (نمایشگاه‌ها، گوگل مپ) گسترش
                دهید.
              </p>
              <Btn
                variant="soft"
                size="sm"
                onClick={() => {
                  setMinScore(50);
                  setCrmOnly(false);
                  setQ("");
                }}
              >
                بازنشانی فیلترها
              </Btn>
            </Card>
          )}
        </div>

        {/* پنل جزئیات دسکتاپ */}
        {isDesktop && (
          <AnimatePresence>
            {selected && (
              <motion.aside
                key={selected.id}
                initial={{ opacity: 0, x: -24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -24 }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                className="hidden xl:block"
              >
                <div className="sticky top-[88px]">
                  <DetailPanel s={selected} onAdd={() => add(selected)} added={inPipeline(selected.id)} onClose={() => setOpen(null)} />
                </div>
              </motion.aside>
            )}
          </AnimatePresence>
        )}
      </div>

      {/* شیت جزئیات موبایل */}
      <Sheet
        open={!!sheet}
        onClose={() => setSheet(null)}
        title={sheet?.name ?? ""}
        subtitle={sheet ? `${sheet.category} · ${sheet.city}` : ""}
        wide
        footer={
          sheet ? (
            <div className="flex gap-2">
              <Btn className="flex-1" onClick={() => add(sheet)} disabled={inPipeline(sheet.id)}>
                <Plus size={15} /> {inPipeline(sheet.id) ? "در پایپ‌لاین" : "افزودن به پایپ‌لاین"}
              </Btn>
              <Btn variant="ghost" onClick={() => setSheet(null)}>
                بستن
              </Btn>
            </div>
          ) : undefined
        }
      >
        {sheet && <DetailBody s={sheet} />}
      </Sheet>
    </div>
  );
}

/* ---------------------------- کارت نتیجه ---------------------------- */

function ResultCard({
  s,
  rank,
  added,
  expanded,
  onToggle,
  onAdd,
  onOpen,
  highlight,
}: {
  s: Supplier;
  rank: number;
  added: boolean;
  expanded: boolean;
  onToggle: () => void;
  onAdd: () => void;
  onOpen: () => void;
  highlight: boolean;
}) {
  const risk = s.score < 70;
  return (
    <div
      className={cn(
        "glass card-hover rounded-2xl p-3.5 transition md:p-4",
        highlight && "border-[rgba(200,25,63,0.35)] shadow-[0_16px_40px_-24px_rgba(200,25,63,0.6)]"
      )}
    >
      <div className="flex items-start gap-3">
        <span className="hidden w-5 shrink-0 pt-1 text-center text-[11px] font-extrabold text-mist sm:block">
          {fa(rank)}
        </span>

        <button
          onClick={onOpen}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-[13px] font-extrabold text-white"
          style={{ background: `linear-gradient(140deg, ${s.score >= 88 ? "#008a76" : s.score >= 72 ? "#0b3d59" : "#3d6b8c"}, #003544)` }}
        >
          {s.name.slice(0, 2)}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={onOpen} className="text-[13.5px] font-extrabold text-slate-900 hover:text-mint">
              {s.name}
            </button>
            {s.signals.crm && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[rgba(0,138,118,0.1)] px-1.5 py-0.5 text-[9px] font-extrabold text-[#008a76]">
                <Database size={10} /> CRM
              </span>
            )}
            {s.score >= 90 && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[rgba(245,158,11,0.14)] px-1.5 py-0.5 text-[9px] font-extrabold text-[#d97706]">
                <BadgeCheck size={10} /> تأمین‌کنندهٔ طلایی
              </span>
            )}
            {risk && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[rgba(225,29,72,0.09)] px-1.5 py-0.5 text-[9px] font-extrabold text-[#e11d48]">
                <TriangleAlert size={10} /> نیازمند اعتبارسنجی
              </span>
            )}
          </div>

          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-mist">
            <span className="flex items-center gap-1">
              <Building2 size={11} /> {s.category}
            </span>
            <span className="flex items-center gap-1">
              <MapPin size={11} /> {s.city}
            </span>
            <span className="flex items-center gap-1">
              <Users size={11} /> فعال از {fa(s.since)}
            </span>
          </p>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {s.products.slice(0, 3).map((p) => (
              <Pill key={p}>{p}</Pill>
            ))}
            {s.tags.slice(0, 2).map((t) => (
              <span
                key={t}
                className="rounded-lg border border-[rgba(11,61,89,0.14)] bg-[rgba(11,61,89,0.05)] px-2 py-1 text-[9.5px] font-bold text-[#0b3d59]"
              >
                {t}
              </span>
            ))}
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-center gap-1.5">
          <ScoreRing score={s.score} size={50} />
          <span className="text-[8.5px] font-bold text-mist">امتیاز اعتماد</span>
        </div>
      </div>

      {/* سیگنال‌ها */}
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-[rgba(0,45,74,0.06)] pt-3 text-[10px]">
        <Signal ok={s.signals.crm} label={s.crmCalls ? `${fa(s.crmCalls)} تماس تاریخی` : "بدون سابقه"} />
        <Signal ok={s.signals.site} label="وب‌سایت فعال" />
        <Signal ok={s.signals.phone} label="تلفن تأییدشده" />
        <Signal ok={s.signals.certificate} label="مجوز / گارانتی" />
        {s.crmLastDeal && (
          <span className="ms-auto text-[10px] font-bold text-mist">
            آخرین تهاتر: <b className="text-[#008a76]">{toman(s.crmLastDeal)}</b>
          </span>
        )}
      </div>

      {/* اکشن‌ها */}
      <div className="mt-3 flex items-center gap-2">
        <Btn size="sm" onClick={onAdd} disabled={added} className="flex-1 sm:flex-none">
          <Plus size={13} /> {added ? "در پایپ‌لاین است" : "افزودن به پایپ‌لاین"}
        </Btn>
        <Btn size="sm" variant="ghost" onClick={onOpen} className="hidden sm:inline-flex">
          جزئیات و داده‌ها
        </Btn>
        <button
          onClick={onToggle}
          className="ms-auto flex items-center gap-1 rounded-full bg-surface/60 px-2.5 py-1.5 text-[10px] font-extrabold text-navy transition hover:bg-surface"
        >
          <Sparkles size={12} className="text-mint" />
          چرا این پیشنهاد شد؟
          <ChevronDown size={12} className={cn("transition", expanded && "rotate-180")} />
        </button>
      </div>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <ul className="mt-3 space-y-1.5 rounded-2xl bg-[rgba(200,25,63,0.04)] p-3">
              {s.why.map((w) => (
                <li key={w} className="flex items-start gap-2 text-[11px] leading-6 text-navy">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-mint" />
                  {w}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[9.5px] text-mist">
              منابع غنی‌سازی: {s.enrichSources.join(" · ")}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Signal({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className="flex items-center gap-1" style={{ color: ok ? "#008a76" : "#94a3b8" }}>
      {ok ? <ShieldCheck size={12} /> : <span className="grid h-3 w-3 place-items-center rounded-full bg-current opacity-40" />}
      <span className={ok ? "font-bold" : "font-bold opacity-80"}>{label}</span>
    </span>
  );
}

/* -------------------------- پنل جزئیات -------------------------- */

function DetailPanel({
  s,
  onAdd,
  added,
  onClose,
}: {
  s: Supplier;
  onAdd: () => void;
  added: boolean;
  onClose: () => void;
}) {
  return (
    <Card strong className="overflow-hidden">
      <div className="relative border-b border-[rgba(0,45,74,0.07)] bg-gradient-to-bl from-[rgba(11,61,89,0.06)] to-transparent p-4">
        <div className="bg-grid absolute inset-0 opacity-50" />
        <div className="relative flex items-start gap-3">
          <span
            className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-sm font-extrabold text-white"
            style={{ background: "linear-gradient(140deg,#0b3d59,#003544)" }}
          >
            {s.name.slice(0, 2)}
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[15px] font-extrabold text-slate-900">{s.name}</h3>
            <p className="mt-0.5 text-[10.5px] text-mist">
              {s.category} · {s.city}
            </p>
          </div>
          <button onClick={onClose} className="text-mist transition hover:text-navy">
            ×
          </button>
        </div>
      </div>
      <div className="max-h-[calc(100vh-260px)] overflow-y-auto">
        <DetailBody s={s} />
      </div>
      <div className="border-t border-[rgba(0,45,74,0.07)] bg-ink-2/70 p-3.5">
        <Btn className="w-full" onClick={onAdd} disabled={added}>
          <Plus size={15} /> {added ? "در پایپ‌لاین است" : "افزودن به پایپ‌لاین تماس"}
        </Btn>
      </div>
    </Card>
  );
}

function DetailBody({ s }: { s: Supplier }) {
  return (
    <div className="space-y-5 p-4">
      <div className="flex items-center gap-4 rounded-2xl bg-surface/50 p-3.5">
        <ScoreRing score={s.score} size={62} />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-extrabold text-navy">امتیاز اعتماد ترکیبی</p>
          <p className="mt-1 text-[10px] leading-5 text-mist">
            میانگین موزون سیگنال‌های CRM، وب، مجوزها و تاریخچهٔ تهاتر. آستانهٔ پیشنهادی ورود به
            پایپ‌لاین: {fa(70)}
          </p>
        </div>
      </div>

      <div>
        <p className="mb-2 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-mist">
          <Sparkles size={12} className="text-mint" /> چرا این گزینه پیشنهاد شد
        </p>
        <ul className="space-y-1.5">
          {s.why.map((w) => (
            <li key={w} className="light-inset flex items-start gap-2 rounded-xl p-2.5 text-[11px] leading-6 text-navy">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-mint" />
              {w}
            </li>
          ))}
        </ul>
      </div>

      <div>
        <p className="mb-2 text-[10px] font-extrabold uppercase tracking-wider text-mist">
          اطلاعات تماس (غنی‌سازی‌شده)
        </p>
        <div className="space-y-1.5">
          <Row icon={<Users size={13} />} label="نفر کلیدی" value={`${s.contact.name} · ${s.contact.role}`} />
          <Row icon={<Phone size={13} />} label="تلفن" value={s.phone} ltr mono />
          <Row icon={<Globe size={13} />} label="وب‌سایت" value={s.website} ltr mono />
          <Row icon={<AtSign size={13} />} label="اینستاگرام" value={s.instagram} ltr mono />
        </div>
      </div>

      {s.signals.crm && (
        <div>
          <p className="mb-2 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-mist">
            <Database size={12} /> تاریخچه در CRM تریبون
          </p>
          <div className="rounded-2xl border border-[rgba(0,138,118,0.22)] bg-[rgba(0,138,118,0.05)] p-3">
            <div className="grid grid-cols-2 gap-3 text-[10.5px]">
              <div>
                <p className="text-mist">تماس‌های ثبت‌شده</p>
                <p className="mt-0.5 text-sm font-extrabold text-[#006b5c]">{fa(s.crmCalls)}</p>
              </div>
              <div>
                <p className="text-mist">آخرین تهاتر</p>
                <p className="mt-0.5 text-sm font-extrabold text-[#006b5c]">
                  {s.crmLastDeal ? toman(s.crmLastDeal) : "—"}
                </p>
              </div>
            </div>
            {s.crmNote && <p className="mt-2.5 border-t border-[rgba(0,138,118,0.2)] pt-2.5 text-[10px] leading-5 text-navy">{s.crmNote}</p>}
          </div>
        </div>
      )}

      <div>
        <p className="mb-2 text-[10px] font-extrabold uppercase tracking-wider text-mist">
          سبد کالا و خدمات
        </p>
        <div className="flex flex-wrap gap-1.5">
          {[...s.products, ...s.tags].map((p) => (
            <Pill key={p} className="!text-[10px]">
              {p}
            </Pill>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-dashed border-[rgba(0,45,74,0.16)] p-3">
        <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-extrabold text-mist">
          <ExternalLink size={12} /> منابع داده
        </p>
        <p className="text-[10px] leading-5 text-mist">
          {s.enrichSources.join(" · ")} — آخرین به‌روزرسانی: امروز
        </p>
      </div>
    </div>
  );
}

function Row({
  icon,
  label,
  value,
  ltr,
  mono,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  ltr?: boolean;
  mono?: boolean;
}) {
  return (
    <div className="light-inset flex items-center gap-2.5 rounded-xl px-3 py-2">
      <span className="text-mist">{icon}</span>
      <span className="text-[10px] font-bold text-mist">{label}</span>
      <span
        className={cn("ms-auto truncate text-[11px] font-extrabold text-navy", ltr && "ltr")}
        style={mono ? { fontFamily: "ui-monospace, SFMono-Regular, monospace" } : undefined}
      >
        {value}
      </span>
    </div>
  );
}
