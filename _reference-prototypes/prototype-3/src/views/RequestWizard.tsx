import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  ArrowLeftRight,
  Check,
  FilePlus2,
  MapPin,
  Radar,
  ShieldCheck,
  Sparkles,
  Timer,
  Wallet,
  Wand2,
  Zap,
} from "lucide-react";
import { cn } from "../utils/cn";
import { useApp } from "../store";
import {
  CATEGORIES,
  DEADLINES,
  LOCATIONS,
  OFFER_TYPES,
  PRIORITIES,
  SUPPLIER_KINDS,
  UNITS,
} from "../lib/data";
import { enNum, faGroup, faNum, formatAmountInput, parseAmount, tomanShort } from "../lib/format";
import { Chip, FieldLabel, Kicker, Reveal } from "../components/ui";
import { CategoryIcon } from "./Dashboard";

/* ═══ انواع فرم ═══ */

interface WizardForm {
  title: string;
  category: string;
  qty: string;
  unit: string;
  deadline: string;
  note: string;
  offerType: string;
  offerTitle: string;
  offerValue: number;
  offerNote: string;
  locations: string[];
  supplierKind: string;
  minScore: number;
  priority: string;
}

const sampleForm: WizardForm = {
  title: "میکروفون کاندنسر استودیویی",
  category: CATEGORIES[0],
  qty: "۴۰",
  unit: "عدد",
  deadline: DEADLINES[1],
  note: "ترجیح: برند دارای گارانتی رسمی داخل کشور.",
  offerType: "فضای تبلیغاتی",
  offerTitle: "۱۲ ماه بنر صفحهٔ اول تریبون + ۴ رپورتاژ",
  offerValue: 350_000_000,
  offerNote: "ارزش رسمی روی تعرفهٔ اعلام‌شدهٔ تریبون.",
  locations: ["تهران", "سراسری"],
  supplierKind: "نمایندگی رسمی",
  minScore: 65,
  priority: "کیفیت کالا",
};

const emptyForm: WizardForm = {
  title: "",
  category: "",
  qty: "۱",
  unit: "عدد",
  deadline: DEADLINES[1],
  note: "",
  offerType: "فضای تبلیغاتی",
  offerTitle: "",
  offerValue: 0,
  offerNote: "",
  locations: [],
  supplierKind: "مهم نیست",
  minScore: 65,
  priority: "سرعت پاسخ",
};

const STEP_TITLES = [
  { title: "نیاز شما چیست؟", sub: "کالا یا خدمتی که برای تهاتر نیاز دارید" },
  { title: "در ازای چه؟", sub: "پیشنهادی که به طرف‌مقابل می‌دهید" },
  { title: "تأمین‌کنندهٔ ایده‌آل", sub: "ترجیحات جست‌وجو و امتیازدهی" },
  { title: "بازبینی و ثبت", sub: "تأیید نهایی و آغاز کشف خودکار" },
];

const PRIORITY_ICON: Record<string, React.ElementType> = {
  "سرعت پاسخ": Zap,
  "کیفیت کالا": ShieldCheck,
  "قیمت بهینه": Wallet,
};

/* ═══ انتخابگر چیپ ═══ */

const OptionChip: React.FC<{
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}> = ({ active, onClick, children, icon, className }) => (
  <button
    type="button"
    onClick={onClick}
    className={cn(
      "group flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-[12px] font-extrabold transition-all duration-200",
      active
        ? "border-mint/50 bg-mint/[0.07] text-mint-deep shadow-[0_6px_16px_-8px_rgba(200,25,63,.5)]"
        : "border-navy/12 bg-white text-navy/80 hover:border-navy/30 hover:bg-ink-2",
      className
    )}
    aria-pressed={active}
  >
    {active ? (
      <span className="grid size-4 place-items-center rounded-full bg-mint text-white">
        <Check size={10} strokeWidth={3.5} />
      </span>
    ) : (
      icon
    )}
    {children}
  </button>
);

/* ═══ استپر ═══ */

const Stepper: React.FC<{ step: number; max: number }> = ({ step, max }) => (
  <div className="mb-5 flex items-center gap-1.5 md:mb-7">
    {STEP_TITLES.map((s, i) => {
      const done = i < step;
      const cur = i === step;
      return (
        <React.Fragment key={s.title}>
          <div className="flex items-center gap-2">
            <motion.span
              animate={{
                scale: cur ? 1 : 0.92,
                background: done ? "#008a76" : cur ? "#c8193f" : "rgba(0,69,87,.08)",
              }}
              className={cn(
                "grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-extrabold fa-tnum",
                done || cur ? "text-white" : "text-mist"
              )}
              transition={{ duration: 0.3 }}
            >
              {done ? <Check size={13} strokeWidth={3} /> : faNum(i + 1)}
            </motion.span>
            <span
              className={cn(
                "hidden text-[11px] font-extrabold lg:block",
                cur ? "text-navy-deep" : done ? "text-growth-deep" : "text-mist/70"
              )}
            >
              {s.title}
            </span>
          </div>
          {i < max - 1 && (
            <div className="relative h-[3px] min-w-4 flex-1 overflow-hidden rounded-full bg-surface">
              <motion.div
                className="absolute inset-y-0 right-0 rounded-full"
                style={{ background: done ? "#008a76" : "#c8193f" }}
                initial={false}
                animate={{ width: done ? "100%" : cur ? "50%" : "0%" }}
                transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
          )}
        </React.Fragment>
      );
    })}
  </div>
);

/* ═══ پیش‌نمایش زنده ═══ */

const LivePreview: React.FC<{ form: WizardForm }> = ({ form }) => (
  <div className="glass sticky top-24 overflow-hidden rounded-3xl">
    <div className="relative bg-navy-deep p-4 text-white">
      <div className="bg-dots absolute inset-0 opacity-20" style={{ backgroundImage: "radial-gradient(rgba(255,255,255,.3) 1px, transparent 1.2px)" }} />
      <div className="relative flex items-center justify-between">
        <span className="flex items-center gap-2 text-[11px] font-bold text-white/75">
          <span className="relative flex size-2">
            <span className="absolute size-full animate-ping rounded-full bg-gold opacity-70" />
            <span className="relative size-2 rounded-full bg-gold" />
          </span>
          پیش‌نمایش زنده
        </span>
        <span className="ltr rounded-md bg-white/10 px-2 py-0.5 text-[9.5px] font-extrabold text-white/85">
          BR-1405-085
        </span>
      </div>
    </div>

    <div className="space-y-4 p-4">
      {/* نیاز */}
      <div className="rounded-2xl border border-mint/20 bg-mint/[0.05] p-3.5">
        <span className="kicker ltr text-[8.5px] text-mint">WHAT YOU NEED</span>
        <p className="mt-1.5 min-h-[20px] text-[14px] font-extrabold leading-6 text-navy-deep">
          {form.title || <span className="text-mist/60">عنوان نیاز — مثلاً «میکروفون استودیویی»</span>}
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {form.category && (
            <Chip hex="#0b3d59" soft="rgba(11,61,89,.08)">{form.category}</Chip>
          )}
          <Chip hex="#004557" soft="rgba(0,69,87,.07)">
            <span className="fa-tnum">{form.qty || "؟"}</span>&nbsp;{form.unit}
          </Chip>
          <Chip hex="#3d6b8c" soft="rgba(61,107,140,.09)">
            <Timer size={11} />
            {form.deadline}
          </Chip>
        </div>
      </div>

      <div className="flex items-center justify-center">
        <span className="grid size-9 place-items-center rounded-full border-2 border-dashed border-gold/50 bg-gold/10 text-gold-deep">
          <ArrowLeftRight size={15} />
        </span>
      </div>

      {/* پیشنهاد */}
      <div className="rounded-2xl border border-gold/30 bg-gold/[0.07] p-3.5">
        <span className="kicker ltr text-[8.5px] text-gold-deep">WHAT YOU OFFER</span>
        <p className="mt-1.5 min-h-[20px] text-[13px] font-extrabold leading-6 text-navy-deep">
          {form.offerTitle || <span className="text-mist/60">پیشنهاد شما به طرف مقابل…</span>}
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Chip hex="#d97706" soft="rgba(245,158,11,.12)">{form.offerType}</Chip>
          {form.offerValue > 0 && (
            <Chip hex="#006b5c" soft="rgba(0,138,118,.1)" icon={<Wallet size={11} />}>
              {tomanShort(form.offerValue)}
            </Chip>
          )}
        </div>
      </div>

      {/* ترجیحات */}
      <div className="border-t border-dashed border-navy/12 pt-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[10.5px] font-bold text-mist">
          <span className="flex items-center gap-1">
            <MapPin size={11} className="text-sky-soft" />
            {form.locations.length ? form.locations.join("، ") : "بدون ترجیح محل"}
          </span>
          <span className="flex items-center gap-1">
            <Radar size={11} className="text-mint" />
            حداقل امتیاز {faNum(form.minScore)}
          </span>
          <span className="flex items-center gap-1">
            <Sparkles size={11} className="text-gold-deep" />
            {form.priority}
          </span>
        </div>
      </div>

      <div className="rounded-xl bg-surface/70 px-3.5 py-2.5 text-[10.5px] font-bold leading-5 text-navy/80">
        پس از ثبت، موتور کشف بلافاصله اجرا می‌شود و فهرست اولویت‌دار پیش از پایان امروز آماده است.
      </div>
    </div>
  </div>
);

/* ═══ صفحهٔ ویزارد ═══ */

export const RequestWizard: React.FC = () => {
  const { addRequest, go, toast } = useApp();
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [form, setForm] = useState<WizardForm>(emptyForm);
  const [submitting, setSubmitting] = useState(false);

  const set = <K extends keyof WizardForm>(k: K, v: WizardForm[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const stepValid = useMemo(() => {
    if (step === 0) return form.title.trim().length > 2 && !!form.category;
    if (step === 1) return form.offerTitle.trim().length > 4 && form.offerValue > 0;
    return true;
  }, [step, form]);

  const next = () => {
    if (step < STEP_TITLES.length - 1 && stepValid) {
      setDir(1);
      setStep((s) => s + 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };
  const prev = () => {
    if (step > 0) {
      setDir(-1);
      setStep((s) => s - 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const submit = () => {
    setSubmitting(true);
    window.setTimeout(() => {
      const req = addRequest({
        title: form.title.trim(),
        category: form.category,
        qty: Math.max(1, parseAmount(form.qty)),
        unit: form.unit,
        deadline: form.deadline,
        note: form.note,
        offerType: form.offerType,
        offerTitle: form.offerTitle.trim(),
        offerValue: form.offerValue,
        offerNote: form.offerNote,
        locations: form.locations,
        supplierKind: form.supplierKind,
        minScore: form.minScore,
        priority: form.priority,
      });
      toast(`درخواست «${req.id}» ثبت شد`, "growth", "موتور کشف هوشمند اجرا شد…");
      go("discovery", { requestId: req.id, scan: true });
    }, 900);
  };

  const toggleLocation = (l: string) =>
    setForm((f) => ({
      ...f,
      locations: f.locations.includes(l)
        ? f.locations.filter((x) => x !== l)
        : [...f.locations, l],
    }));

  return (
    <div className="mx-auto max-w-6xl">
      {/* هدر */}
      <Reveal className="mb-5 md:mb-7">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <Kicker>BARTER REQUEST · STEP-BY-STEP</Kicker>
            <h2 className="mt-1.5 text-xl font-extrabold text-navy-deep md:text-2xl">ثبت درخواست نیاز</h2>
            <p className="mt-1 text-[12px] font-medium text-mist md:text-[12.5px]">
              نقطهٔ شروع چرخهٔ تهاتر — واقعی‌تر، ساختاریافته‌تر؛ هرچه کامل‌تر بنویسید، امتیاز کشف دقیق‌تر می‌شود.
            </p>
          </div>
          <button
            onClick={() => setForm(sampleForm)}
            className="btn-ghost px-4 py-2.5 text-[11.5px]"
          >
            <Wand2 size={14} className="text-mint" />
            پر کردن با نمونهٔ واقعی تریبون
          </button>
        </div>
      </Reveal>

      <div className="grid items-start gap-5 xl:grid-cols-12">
        {/* فرم */}
        <Reveal delay={0.05} className="xl:col-span-8">
          <div className="glass rounded-[26px] p-5 md:p-7">
            <Stepper step={step} max={STEP_TITLES.length} />

            <AnimatePresence mode="wait" custom={dir}>
              <motion.div
                key={step}
                initial={{ opacity: 0, x: dir * -28 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: dir * 28 }}
                transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="mb-5 border-b border-navy/8 pb-4">
                  <h3 className="text-[16.5px] font-extrabold text-navy-deep md:text-lg">
                    {STEP_TITLES[step].title}
                  </h3>
                  <p className="mt-1 text-[11.5px] font-medium text-mist">{STEP_TITLES[step].sub}</p>
                </div>

                {/* ─── گام ۱ ─── */}
                {step === 0 && (
                  <div className="space-y-6">
                    <div>
                      <FieldLabel required hint="عنوان کوتاه و مشخص بنویسید">عنوان نیاز</FieldLabel>
                      <input
                        className="field px-4 py-3.5 text-[14px] font-bold"
                        placeholder="مثلاً: میکروفون کاندنسر استودیویی"
                        value={form.title}
                        onChange={(e) => set("title", e.target.value)}
                      />
                    </div>

                    <div>
                      <FieldLabel required hint="از ۱۸۷ دستهٔ ثبت‌شده در تریبون">دسته‌بندی</FieldLabel>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                        {CATEGORIES.map((c) => (
                          <OptionChip
                            key={c}
                            active={form.category === c}
                            onClick={() => set("category", c)}
                            icon={<CategoryIcon category={c} size={14} />}
                            className="justify-start"
                          >
                            {c}
                          </OptionChip>
                        ))}
                      </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
                      <div>
                        <FieldLabel>تعداد / مقدار</FieldLabel>
                        <div className="field flex items-center gap-2 px-4 py-1">
                          <input
                            type="text"
                            inputMode="numeric"
                            className="w-full bg-transparent py-3 text-[14px] font-extrabold outline-none fa-tnum"
                            value={form.qty}
                            onChange={(e) => {
                              const raw = enNum(e.target.value).replace(/[^\d]/g, "");
                              set("qty", raw ? faNum(raw) : "");
                            }}
                            aria-label="تعداد"
                          />
                          <select
                            className="rounded-lg border border-navy/10 bg-ink-2 px-2.5 py-2 text-[11.5px] font-extrabold text-navy outline-none"
                            value={form.unit}
                            onChange={(e) => set("unit", e.target.value)}
                            aria-label="واحد"
                          >
                            {UNITS.map((u) => (
                              <option key={u}>{u}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="sm:w-56">
                        <FieldLabel>موعد تحویل</FieldLabel>
                        <select
                          className="field w-full appearance-none px-4 py-3.5 text-[12.5px] font-extrabold"
                          value={form.deadline}
                          onChange={(e) => set("deadline", e.target.value)}
                        >
                          {DEADLINES.map((d) => (
                            <option key={d}>{d}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <FieldLabel hint="اختیاری — به امتیازدهی هوشمند کمک می‌کند">شرح نیاز</FieldLabel>
                      <textarea
                        rows={3}
                        className="field resize-none px-4 py-3 text-[13px] font-medium leading-6"
                        placeholder="مشخصات فنی، برند ترجیحی، شرایط تحویل…"
                        value={form.note}
                        onChange={(e) => set("note", e.target.value)}
                      />
                    </div>
                  </div>
                )}

                {/* ─── گام ۲ ─── */}
                {step === 1 && (
                  <div className="space-y-6">
                    <div>
                      <FieldLabel required>نوع پیشنهاد</FieldLabel>
                      <div className="flex flex-wrap gap-2">
                        {OFFER_TYPES.map((t) => (
                          <OptionChip key={t} active={form.offerType === t} onClick={() => set("offerType", t)}>
                            {t}
                          </OptionChip>
                        ))}
                      </div>
                    </div>

                    <div>
                      <FieldLabel required hint="چیزی که طرفٔ مقابل دریافت می‌کند">عنوان پیشنهاد</FieldLabel>
                      <input
                        className="field px-4 py-3.5 text-[14px] font-bold"
                        placeholder="مثلاً: ۱۲ ماه بنر صفحهٔ اول تریبون + ۴ رپورتاژ"
                        value={form.offerTitle}
                        onChange={(e) => set("offerTitle", e.target.value)}
                      />
                    </div>

                    <div>
                      <FieldLabel required hint="ارزش اسمی روی تعرفهٔ رسمی تریبون">ارزش تقریبی پیشنهاد</FieldLabel>
                      <div className="field flex items-center gap-2 px-4 py-1">
                        <Wallet size={16} className="shrink-0 text-growth-deep" />
                        <input
                          inputMode="numeric"
                          className="w-full bg-transparent py-3 text-[15px] font-extrabold outline-none fa-tnum"
                          placeholder="۰"
                          value={form.offerValue ? faGroup(form.offerValue) : ""}
                          onChange={(e) => set("offerValue", parseAmount(formatAmountInput(e.target.value)))}
                          aria-label="ارزش پیشنهاد به تومان"
                        />
                        <span className="shrink-0 text-[11px] font-extrabold text-mist">تومان</span>
                      </div>
                      {form.offerValue > 0 && (
                        <p className="mt-2 text-[11px] font-bold text-growth-deep">
                          معادل تقریبی: {tomanShort(form.offerValue)}
                        </p>
                      )}
                    </div>

                    <div>
                      <FieldLabel hint="اختیاری">توضیح تکمیلی پیشنهاد</FieldLabel>
                      <textarea
                        rows={2}
                        className="field resize-none px-4 py-3 text-[13px] font-medium leading-6"
                        placeholder="شرایط تحویل، محدودیت‌ها، بسته‌های جایگزین…"
                        value={form.offerNote}
                        onChange={(e) => set("offerNote", e.target.value)}
                      />
                    </div>
                  </div>
                )}

                {/* ─── گام ۳ ─── */}
                {step === 2 && (
                  <div className="space-y-6">
                    <div>
                      <FieldLabel hint="چندتایی — دایرهٔ جست‌وجوی هوشمند">محدودهٔ جغرافیایی</FieldLabel>
                      <div className="flex flex-wrap gap-2">
                        {LOCATIONS.map((l) => (
                          <OptionChip
                            key={l}
                            active={form.locations.includes(l)}
                            onClick={() => toggleLocation(l)}
                            icon={<MapPin size={12} />}
                          >
                            {l}
                          </OptionChip>
                        ))}
                      </div>
                    </div>

                    <div>
                      <FieldLabel>نوع تأمین‌کننده</FieldLabel>
                      <div className="flex flex-wrap gap-2">
                        {SUPPLIER_KINDS.map((k) => (
                          <OptionChip key={k} active={form.supplierKind === k} onClick={() => set("supplierKind", k)}>
                            {k}
                          </OptionChip>
                        ))}
                      </div>
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                      <div>
                        <FieldLabel hint="ورودی به پایپ‌لاین فقط بالاتر از این">حداقل امتیاز کشف</FieldLabel>
                        <div className="grid grid-cols-3 gap-2">
                          {([50, 65, 80] as const).map((v) => (
                            <button
                              key={v}
                              type="button"
                              onClick={() => set("minScore", v)}
                              className={cn(
                                "rounded-xl border px-2 py-3 text-center transition-all",
                                form.minScore === v
                                  ? "border-mint/50 bg-mint/[0.07]"
                                  : "border-navy/12 bg-white hover:border-navy/30"
                              )}
                            >
                              <span className={cn("block text-[17px] font-extrabold fa-tnum", form.minScore === v ? "text-mint-deep" : "text-navy")}>
                                {faNum(v)}
                              </span>
                              <span className="mt-0.5 block text-[9.5px] font-extrabold text-mist">
                                {v === 50 ? "وسیع‌تر" : v === 65 ? "متعادل · پیشنهادی" : "سخت‌گیرانه"}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <FieldLabel>اولویت امتیازدهی</FieldLabel>
                        <div className="grid grid-cols-3 gap-2">
                          {PRIORITIES.map((p) => {
                            const Icon = PRIORITY_ICON[p];
                            return (
                              <button
                                key={p}
                                type="button"
                                onClick={() => set("priority", p)}
                                className={cn(
                                  "flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 transition-all",
                                  form.priority === p
                                    ? "border-mint/50 bg-mint/[0.07] text-mint-deep"
                                    : "border-navy/12 bg-white text-navy hover:border-navy/30"
                                )}
                              >
                                <Icon size={16} />
                                <span className="text-[10.5px] font-extrabold">{p}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* ─── گام ۴ ─── */}
                {step === 3 && (
                  <div className="space-y-5">
                    <div className="xl:hidden">
                      <LivePreview form={form} />
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      {[
                        { k: "شناسهٔ درخواست", v: "BR-1405-085", ltr: true },
                        { k: "دسته‌بندی", v: form.category },
                        { k: "مقدار", v: `${form.qty} ${form.unit}` },
                        { k: "موعد", v: form.deadline },
                        { k: "محدوده", v: form.locations.length ? form.locations.join("، ") : "بدون محدودیت" },
                        { k: "حداقل امتیاز", v: faNum(form.minScore), ltr: false },
                      ].map((it) => (
                        <div key={it.k} className="flex items-center justify-between rounded-xl border border-navy/8 bg-ink-2/70 px-4 py-3">
                          <span className="text-[11px] font-extrabold text-mist">{it.k}</span>
                          <span className={cn("max-w-[60%] truncate text-[12px] font-extrabold text-navy-deep", it.ltr && "ltr")}>
                            {it.v}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-start gap-3 rounded-2xl border border-growth/25 bg-growth/[0.06] p-4">
                      <Timer size={18} className="mt-0.5 shrink-0 text-growth-deep" />
                      <p className="text-[12px] font-bold leading-6 text-navy">
                        تعهد MVP: فهرست اولویت‌دار تأمین‌کننده‌ها — با امتیاز و تطبیق CRM — در کمتر از
                        <span className="text-growth-deep">یک روز کاری</span> داخل همین صفحه آماده می‌شود.
                      </p>
                    </div>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            {/* اکشن‌ها */}
            <div className="mt-7 flex items-center justify-between gap-3 border-t border-navy/8 pt-5">
              <button
                onClick={prev}
                disabled={step === 0}
                className="btn-ghost px-4 py-2.5 text-[12px] disabled:opacity-40"
              >
                <ArrowRight size={14} />
                مرحلهٔ قبل
              </button>

              <div className="flex items-center gap-2">
                {!stepValid && (
                  <span className="hidden text-[10.5px] font-bold text-rose-soft sm:block">
                    فیلدهای ستاره‌دار را کامل کنید
                  </span>
                )}
                {step < STEP_TITLES.length - 1 ? (
                  <button onClick={next} disabled={!stepValid} className="btn-triboon px-6 py-3 text-[13px]">
                    مرحلهٔ بعد
                    <ArrowLeft size={15} />
                  </button>
                ) : (
                  <button
                    onClick={submit}
                    disabled={submitting}
                    className="btn-triboon min-w-[220px] px-6 py-3 text-[13px]"
                  >
                    {submitting ? (
                      <>
                        <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                        در حال ثبت درخواست…
                      </>
                    ) : (
                      <>
                        <FilePlus2 size={16} />
                        ثبت و شروع کشف هوشمند
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        </Reveal>

        {/* پیش‌نمایش دسکتاپ */}
        <Reveal delay={0.12} className="hidden xl:col-span-4 xl:block">
          <LivePreview form={form} />
        </Reveal>
      </div>
    </div>
  );
};
