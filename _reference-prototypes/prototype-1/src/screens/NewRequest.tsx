import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleDollarSign,
  Handshake,
  Radar,
  Sparkles,
  Target,
  Wand2,
} from "lucide-react";
import { useState } from "react";
import { cn } from "@/utils/cn";
import { fa, toman } from "@/lib/format";
import { CITY_OPTIONS, DISCOVERY_STEPS, OFFER_TYPES, PRODUCT_CATEGORIES } from "@/lib/data";
import { useApp } from "@/store";
import { Btn, CategoryIcon, Field, GlowChip, Reveal, Toggle } from "@/components/ui";

const STEPS = [
  { title: "چه چیزی لازم دارید؟", icon: Target, hint: "دسته، کالا و کمیت" },
  { title: "شرایط و محدودیت‌ها", icon: CircleDollarSign, hint: "بودجه، شهر، مهلت" },
  { title: "در مقابل چه می‌دهید؟", icon: Handshake, hint: "پیشنهاد تهاتری" },
  { title: "تنظیم موتور کشف", icon: Radar, hint: "منابع و آستانه امتیاز" },
];

const MUST_OPTIONS = [
  "فاکتور رسمی",
  "گارانتی رسمی",
  "تحویل حضوری",
  "پرداخت قسطی",
  "قرارداد سالانه",
  "امکان اجاره",
  "نصب و راه‌اندازی",
  "پشتیبانی دوره‌ای",
];

const UNITS = ["عدد", "ست", "کیلوگرم", "تن", "نفر", "پروژه", "ماه"];

export function NewRequestScreen({ onDone }: { onDone: () => void }) {
  const { createRequest, toast } = useApp();
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);

  const [cat, setCat] = useState(PRODUCT_CATEGORIES[0]);
  const [title, setTitle] = useState("");
  const [qty, setQty] = useState("۴");
  const [unit, setUnit] = useState("عدد");
  const [brand, setBrand] = useState("");

  const [city, setCity] = useState("تهران");
  const [deadline, setDeadline] = useState("۲۵ آبان ۱۴۰۵");
  const [budget, setBudget] = useState(320_000_000);
  const [must, setMust] = useState<string[]>(["فاکتور رسمی"]);
  const [desc, setDesc] = useState("");

  const [offer, setOffer] = useState(OFFER_TYPES[0]);
  const [offerDetail, setOfferDetail] = useState("");

  const [autoWeb, setAutoWeb] = useState(true);
  const [autoCrm, setAutoCrm] = useState(true);
  const [autoEnrich, setAutoEnrich] = useState(true);
  const [threshold, setThreshold] = useState(70);
  const [owner, setOwner] = useState("مهدی رضایی");

  const [running, setRunning] = useState(false);
  const [runStep, setRunStep] = useState(0);

  const canNext = step === 0 ? title.trim().length > 2 : true;

  const go = (next: number) => {
    setDir(next > step ? 1 : -1);
    setStep(next);
  };

  const submit = () => {
    createRequest({
      title: title.trim(),
      category: cat.label,
      icon: cat.icon,
      quantity: qty,
      unit,
      city,
      valueEstimate: budget,
      neededBy: deadline,
      offer: offer.label,
      offerDetail: offerDetail || offer.detail,
      description: desc,
      mustHave: must,
      owner,
    });
    setRunning(true);
    let i = 0;
    const tick = () => {
      i += 1;
      if (i > DISCOVERY_STEPS.length) {
        toast({
          tone: "growth",
          title: "کشف اولیه انجام شد",
          detail: "فهرست اولویت‌دار تأمین‌کننده‌ها آماده شد",
        });
        return;
      }
      setRunStep(i);
      window.setTimeout(tick, 700);
    };
    window.setTimeout(tick, 500);
    window.setTimeout(() => onDone(), 700 * (DISCOVERY_STEPS.length + 1) + 900);
  };

  if (running) {
    return (
      <RunPanel
        step={runStep}
        title={title}
        threshold={threshold}
        onSkip={onDone}
      />
    );
  }

  return (
    <div className="mx-auto max-w-4xl">
      <Reveal>
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <GlowChip tone="mint" ping>
            Barter Request
          </GlowChip>
          <span className="text-[11px] text-mist">
            ثبت نیاز تهاتر — منبع ورودی موتور کشف تأمین‌کننده
          </span>
        </div>
        <h1 className="text-2xl font-extrabold leading-tight text-slate-900 md:text-3xl">
          ثبت <span className="text-gradient-exchange">نیاز تهاتر</span>
        </h1>
        <p className="mt-2 max-w-2xl text-xs leading-6 text-mist md:text-[13px]">
          چهار مرحله، کمتر از دو دقیقه. هر چه دقیق‌تر بنویسید، موتور کشف تأمین‌کننده‌های مرتبط‌تری
          پیدا می‌کند و امتیاز اعتماد دقیق‌تری می‌دهد.
        </p>
      </Reveal>

      {/* ---------- استپر ---------- */}
      <div className="mt-6 grid grid-cols-4 gap-2 md:gap-3">
        {STEPS.map((s, i) => {
          const done = i < step;
          const on = i === step;
          const Icon = s.icon;
          return (
            <button
              key={s.title}
              onClick={() => i <= step && go(i)}
              className={cn(
                "group relative overflow-hidden rounded-2xl border p-2.5 text-right transition md:p-3.5",
                on && "shadow-[0_10px_30px_-18px_rgba(200,25,63,0.6)]"
              )}
              style={{
                background: on ? "#fff" : done ? "rgba(0,138,118,0.05)" : "rgba(255,255,255,0.6)",
                borderColor: on ? "rgba(200,25,63,0.3)" : done ? "rgba(0,138,118,0.25)" : "rgba(0,45,74,0.08)",
                opacity: i > step ? 0.55 : 1,
              }}
            >
              <div className="flex items-center gap-2">
                <span
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[10px] font-extrabold md:h-7 md:w-7"
                  style={{
                    background: done ? "#008a76" : on ? "#c8193f" : "#e6eef3",
                    color: done || on ? "#fff" : "#5b6472",
                  }}
                >
                  {done ? <Check size={13} strokeWidth={3} /> : fa(i + 1)}
                </span>
                <Icon
                  size={15}
                  className="hidden text-mist sm:block"
                  style={{ color: on ? "#c8193f" : undefined }}
                />
              </div>
              <p
                className="mt-2 hidden text-[11.5px] font-extrabold leading-4 md:block"
                style={{ color: on ? "#003544" : "#5b6472" }}
              >
                {s.title}
              </p>
              <p className="mt-1 hidden text-[9.5px] text-mist md:block">{s.hint}</p>
            </button>
          );
        })}
      </div>

      {/* ---------- بدنه مراحل ---------- */}
      <div className="glass mt-4 overflow-hidden rounded-3xl md:mt-6">
        <AnimatePresence mode="wait" custom={dir}>
          <motion.div
            key={step}
            custom={dir}
            initial={{ opacity: 0, x: dir * -32 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: dir * 32 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            className="p-4 md:p-7"
          >
            {step === 0 && (
              <div className="space-y-6">
                <div>
                  <Field label="دستهٔ کالا یا خدمات" required hint="مبنای اولیهٔ جست‌وجو">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                      {PRODUCT_CATEGORIES.map((c) => {
                        const on = c.key === cat.key;
                        return (
                          <button
                            key={c.key}
                            onClick={() => setCat(c)}
                            className={cn(
                              "rounded-2xl border p-3 text-right transition",
                              on ? "scale-[1.02]" : "hover:border-[rgba(0,45,74,0.2)]"
                            )}
                            style={{
                              background: on ? "rgba(200,25,63,0.06)" : "#fff",
                              borderColor: on ? "rgba(200,25,63,0.3)" : "rgba(0,45,74,0.1)",
                            }}
                          >
                            <span
                              className="mb-2 grid h-9 w-9 place-items-center rounded-xl"
                              style={{
                                background: on ? "#c8193f" : "#e6eef3",
                                color: on ? "#fff" : "#004557",
                              }}
                            >
                              <CategoryIcon icon={c.icon} size={17} />
                            </span>
                            <p className="text-[11.5px] font-extrabold leading-4 text-navy">{c.label}</p>
                            <p className="mt-1 text-[9.5px] leading-4 text-mist">{c.example}</p>
                          </button>
                        );
                      })}
                    </div>
                  </Field>
                </div>

                <Field label="عنوان دقیق نیاز" required hint="همان چیزی که در تماس می‌گویید">
                  <input
                    className="field"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="مثال: میکروفون بی‌سیم کنفرانسی مدل Shure BLX"
                  />
                </Field>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Field label="کمیت">
                    <input className="field" value={qty} onChange={(e) => setQty(e.target.value)} />
                  </Field>
                  <Field label="واحد">
                    <select className="field" value={unit} onChange={(e) => setUnit(e.target.value)}>
                      {UNITS.map((u) => (
                        <option key={u}>{u}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="برند یا مدل (اختیاری)">
                    <input
                      className="field"
                      value={brand}
                      onChange={(e) => setBrand(e.target.value)}
                      placeholder="Shure / Sennheiser"
                    />
                  </Field>
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="شهر تحویل">
                    <select className="field" value={city} onChange={(e) => setCity(e.target.value)}>
                      {CITY_OPTIONS.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="مهلت نیاز">
                    <input
                      className="field"
                      value={deadline}
                      onChange={(e) => setDeadline(e.target.value)}
                      placeholder="۲۵ آبان ۱۴۰۵"
                    />
                  </Field>
                </div>

                <Field label="ارزش تخمینی نیاز" hint="مبنای مذاکره و محاسبهٔ کمیسیون">
                  <div className="light-inset-muted rounded-2xl p-4">
                    <div className="mb-3 flex items-baseline justify-between">
                      <span className="text-lg font-extrabold text-gradient-exchange md:text-xl">
                        {toman(budget)}
                      </span>
                      <span className="text-[10px] text-mist">تومان</span>
                    </div>
                    <input
                      type="range"
                      min={50_000_000}
                      max={2_000_000_000}
                      step={10_000_000}
                      value={budget}
                      onChange={(e) => setBudget(Number(e.target.value))}
                      className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-surface accent-[#c8193f]"
                      style={{ accentColor: "#c8193f" }}
                    />
                    <div className="mt-2 flex justify-between text-[9.5px] text-mist">
                      <span>{fa("۵۰")} میلیون</span>
                      <span>{fa("۲")} میلیارد</span>
                    </div>
                  </div>
                </Field>

                <Field label="شرایط غیرقابل مذاکره" hint={`${fa(must.length)} مورد انتخاب شده`}>
                  <div className="flex flex-wrap gap-2">
                    {MUST_OPTIONS.map((m) => {
                      const on = must.includes(m);
                      return (
                        <button
                          key={m}
                          onClick={() => setMust((p) => (on ? p.filter((x) => x !== m) : [...p, m]))}
                          className="chip transition"
                          style={{
                            background: on ? "rgba(200,25,63,0.08)" : "#fff",
                            borderColor: on ? "rgba(200,25,63,0.3)" : "rgba(0,45,74,0.12)",
                            color: on ? "#c8193f" : "#004557",
                          }}
                        >
                          {on && <Check size={11} strokeWidth={3} />}
                          {m}
                        </button>
                      );
                    })}
                  </div>
                </Field>

                <Field label="توضیح آزاد" hint="برای مدل زبانی و کارشناس">
                  <textarea
                    className="field min-h-24 resize-none leading-6"
                    value={desc}
                    onChange={(e) => setDesc(e.target.value)}
                    placeholder="کاربری، الزامات فنی، حساسیت‌های مالی، تجربهٔ قبلی با تأمین‌کننده‌ها…"
                  />
                </Field>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-6">
                <Field label="نوع پیشنهاد تهاتری" required>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {OFFER_TYPES.map((o) => {
                      const on = o.key === offer.key;
                      return (
                        <button
                          key={o.key}
                          onClick={() => setOffer(o)}
                          className={cn("rounded-2xl border p-3.5 text-right transition", on && "scale-[1.01]")}
                          style={{
                            background: on ? "rgba(11,61,89,0.05)" : "#fff",
                            borderColor: on ? "rgba(11,61,89,0.28)" : "rgba(0,45,74,0.1)",
                          }}
                        >
                          <p className="text-[12px] font-extrabold text-navy">{o.label}</p>
                          <p className="mt-1 text-[10px] text-mist">{o.detail}</p>
                        </button>
                      );
                    })}
                  </div>
                </Field>

                <Field label="جزئیات پیشنهاد" hint="دقیقاً چه چیزی در اختیار تأمین‌کننده گذاشته می‌شود">
                  <textarea
                    className="field min-h-20 resize-none leading-6"
                    value={offerDetail}
                    onChange={(e) => setOfferDetail(e.target.value)}
                    placeholder={offer.detail}
                  />
                </Field>

                <div className="light-inset flex items-start gap-3 rounded-2xl p-3.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[rgba(245,158,11,0.14)] text-[#d97706]">
                    <CircleDollarSign size={16} />
                  </span>
                  <p className="text-[11px] leading-6 text-mist">
                    نسبت تهاتر پیشنهادی:{" "}
                    <b className="text-navy">هر ۱۰۰ تومان کالا در برابر ۱۱۲ تومان رسانه</b>. این عدد
                    از تنظیمات کمیسیون سازمانی خوانده می‌شود و در مذاکره قابل چانه‌زنی است.
                  </p>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Toggle
                    checked={autoWeb}
                    onChange={setAutoWeb}
                    label="جست‌وجوی وب و منابع عمومی"
                    desc="سایت‌ها، دایرکتوری‌ها، نمایشگاه‌ها و گوگل مپ"
                  />
                  <Toggle
                    checked={autoCrm}
                    onChange={setAutoCrm}
                    label="تطبیق با CRM تریبون"
                    desc="۶۰۹ سایت و ۱٬۸۶۴ تماس تاریخی کارشناسان"
                  />
                  <Toggle
                    checked={autoEnrich}
                    onChange={setAutoEnrich}
                    label="غنی‌سازی اطلاعات تماس"
                    desc="استخراج تلفن، نفر کلیدی و شبکه‌های اجتماعی"
                  />
                  <Toggle
                    checked
                    onChange={() => undefined}
                    label="اعلان به کارشناس مالک"
                    desc="بعد از کشف، نوتیفیکیشن و ایمیل ارسال می‌شود"
                  />
                </div>

                <Field label="آستانهٔ حداقل امتیاز" hint={`فقط امتیاز ${fa(threshold)} و بالاتر`}>
                  <div className="light-inset-muted rounded-2xl p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-base font-extrabold text-navy">{fa(threshold)}</span>
                      <span className="text-[10px] text-mist">
                        {threshold >= 85
                          ? "فقط تأمین‌کننده‌های بسیار مطمئن"
                          : threshold >= 70
                            ? "تعادل بین دقت و پوشش"
                            : "پوشش حداکثری، نیاز به اعتبارسنجی دستی"}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={95}
                      step={5}
                      value={threshold}
                      onChange={(e) => setThreshold(Number(e.target.value))}
                      className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-surface"
                      style={{ accentColor: "#c8193f" }}
                    />
                  </div>
                </Field>

                <Field label="کارشناس مالک">
                  <select className="field" value={owner} onChange={(e) => setOwner(e.target.value)}>
                    <option>مهدی رضایی</option>
                    <option>سارا کاظمی</option>
                    <option>امید شجاعی</option>
                  </select>
                </Field>

                <div className="rounded-2xl border border-dashed border-[rgba(200,25,63,0.3)] bg-[rgba(200,25,63,0.04)] p-4">
                  <p className="mb-3 flex items-center gap-2 text-[11px] font-extrabold text-mint">
                    <Wand2 size={14} /> پیش‌نمایش نیاز
                  </p>
                  <dl className="grid grid-cols-2 gap-3 text-[10.5px] sm:grid-cols-4">
                    {[
                      ["کد نیاز", "BR-1405-024"],
                      ["دسته", cat.label],
                      ["کمیت", `${qty} ${unit}`],
                      ["شهر", city],
                      ["ارزش", toman(budget)],
                      ["پیشنهاد", offer.label],
                      ["آستانه", fa(threshold)],
                      ["مالک", owner],
                    ].map(([k, v]) => (
                      <div key={k as string}>
                        <dt className="text-mist">{k}</dt>
                        <dd className="mt-0.5 font-extrabold text-navy">{v}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>

        {/* ---------- اکشن‌ها ---------- */}
        <div className="flex items-center justify-between gap-3 border-t border-[rgba(0,45,74,0.07)] bg-ink-2/60 px-4 py-3.5 md:px-7">
          <Btn variant="ghost" onClick={() => (step === 0 ? onDone() : go(step - 1))}>
            {step === 0 ? (
              <>
                <span className="hidden sm:inline">انصراف</span>
                <XIcon />
              </>
            ) : (
              <>
                <ArrowRight size={15} /> مرحلهٔ قبل
              </>
            )}
          </Btn>

          <div className="flex items-center gap-1.5">
            {STEPS.map((_, i) => (
              <span
                key={i}
                className="h-1.5 rounded-full transition-all"
                style={{
                  width: i === step ? 18 : 6,
                  background: i <= step ? "#c8193f" : "#d8e1e8",
                }}
              />
            ))}
          </div>

          {step < STEPS.length - 1 ? (
            <Btn onClick={() => go(step + 1)} disabled={!canNext}>
              مرحلهٔ بعد <ArrowLeft size={15} />
            </Btn>
          ) : (
            <Btn onClick={submit}>
              <Sparkles size={15} /> ثبت و شروع کشف
            </Btn>
          )}
        </div>
      </div>
    </div>
  );
}

function XIcon() {
  return <span className="text-[11px] font-bold">×</span>;
}

/* ------------------------ پنل اجرای کشف ------------------------ */

function RunPanel({
  step,
  title,
  threshold,
  onSkip,
}: {
  step: number;
  title: string;
  threshold: number;
  onSkip: () => void;
}) {
  return (
    <div className="mx-auto max-w-2xl">
      <div className="glass overflow-hidden rounded-3xl">
        <div className="relative overflow-hidden border-b border-[rgba(0,45,74,0.07)] bg-gradient-to-bl from-[rgba(200,25,63,0.06)] to-transparent p-6 text-center">
          <div className="bg-dots absolute inset-0 opacity-40" />
          <div className="relative">
            <span className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full bg-mint text-white shadow-[0_14px_30px_-14px_rgba(200,25,63,0.9)]">
              <Radar size={24} className="animate-spin-slower" />
            </span>
            <h2 className="text-lg font-extrabold text-slate-900">موتور کشف در حال اجراست</h2>
            <p className="mt-1 text-[11.5px] text-mist">
              «{title}» — آستانهٔ امتیاز {fa(threshold)}
            </p>
          </div>
        </div>

        <div className="space-y-2.5 p-5">
          {DISCOVERY_STEPS.map((s, i) => {
            const done = step > i;
            const active = step === i;
            return (
              <div
                key={s.key}
                className="light-inset flex items-center gap-3 rounded-2xl p-3 transition"
                style={{
                  borderColor: done
                    ? "rgba(0,138,118,0.3)"
                    : active
                      ? "rgba(200,25,63,0.3)"
                      : undefined,
                  background: done ? "rgba(0,138,118,0.05)" : active ? "#fff" : undefined,
                }}
              >
                <span
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-white"
                  style={{ background: done ? "#008a76" : active ? "#c8193f" : "#cbd5e1" }}
                >
                  {done ? (
                    <Check size={14} strokeWidth={3} />
                  ) : active ? (
                    <span className="h-2 w-2 animate-ping rounded-full bg-white" />
                  ) : (
                    <span className="text-[10px] font-extrabold">{fa(i + 1)}</span>
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-extrabold text-navy">{s.label}</p>
                  <p className="mt-0.5 text-[10px] text-mist">{s.detail}</p>
                </div>
                {active && (
                  <span className="shimmer-line h-1 w-16 rounded-full" />
                )}
              </div>
            );
          })}
        </div>

        <div className="border-t border-[rgba(0,45,74,0.07)] bg-ink-2/60 p-4">
          <Btn className="w-full" onClick={onSkip}>
            مشاهدهٔ نتایج کشف <ArrowLeft size={15} />
          </Btn>
        </div>
      </div>
    </div>
  );
}
