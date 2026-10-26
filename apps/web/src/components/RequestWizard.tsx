import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Mic, Plane, Drumstick, Armchair, CookingPot, Laptop, Package, Wrench,
  ArrowRight, ArrowLeft, Check, Paperclip, X, Megaphone, Radar, Sparkles, Loader2,
} from "lucide-react";
import { CATEGORIES, TITLE_SUGGESTIONS, faNum, fmtInput, fmtShort, toEnDigits, type CatId } from "../lib/data";
import { useApp, type NewRequestInput } from "../lib/store";
import { Chip, Field, SectionLabel, TriboonMark } from "./ui";

const CAT_ICONS: Record<CatId, typeof Mic> = {
  audio: Mic, travel: Plane, food: Drumstick, office: Armchair,
  home: CookingPot, it: Laptop, print: Package, building: Wrench,
};

const STEPS = [
  { id: 0, title: "نیاز شما", desc: "چه کالا یا خدمتی می‌خواهید؟" },
  { id: 1, title: "پیشنهاد تهاتر", desc: "در ازایش چه اعتباری می‌دهید؟" },
  { id: 2, title: "شرایط و اولویت", desc: "ددلاین، اولویت و تطبیق CRM" },
  { id: 3, title: "مرور نهایی", desc: "تأیید و ثبت درخواست" },
];

const DEADLINES = [
  { d: 7, label: "هفته بعد" }, { d: 14, label: "۲ هفته" }, { d: 21, label: "۳ هفته" },
  { d: 30, label: "یک ماه" }, { d: 45, label: "شش هفته" },
];

interface FormState {
  title: string; cat: CatId | null; qty: string; neededValue: string;
  offerType: string; offeredValue: string; note: string;
  deadlineDays: number; priority: "normal" | "urgent"; crmMatch: boolean;
  attached: boolean;
}

const initForm: FormState = {
  title: "", cat: null, qty: "", neededValue: "",
  offerType: "اعتبار تبلیغاتی تریبون (رپورتاژ + همسان)",
  offeredValue: "", note: "", deadlineDays: 14, priority: "normal", crmMatch: true, attached: false,
};

export default function RequestWizard() {
  const { requests, submitRequest, setActiveRequest, go, toast } = useApp();
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [form, setForm] = useState<FormState>(initForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [phase, setPhase] = useState<"edit" | "submitting" | "done">("edit");

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: "" }));
  };

  const needed = Number(toEnDigits(form.neededValue).replace(/[,،\s]/g, "")) || 0;
  const offered = Number(toEnDigits(form.offeredValue).replace(/[,،\s]/g, "")) || 0;

  const validate = (s: number) => {
    const e: Record<string, string> = {};
    if (s === 0) {
      if (form.title.trim().length < 3) e.title = "عنوان نیاز را کامل‌تر بنویسید (حداقل ۳ حرف)";
      if (!form.cat) e.cat = "دسته‌بندی را انتخاب کنید";
      if (!form.qty.trim()) e.qty = "مقدار یا حجم را مشخص کنید";
      if (needed <= 0) e.neededValue = "ارزش برآوردی نیاز را وارد کنید";
    }
    if (s === 1 && offered <= 0) e.offeredValue = "ارزش اعتبار پیشنهادی را وارد کنید";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const next = () => { if (!validate(step)) return; setDir(1); setStep((s) => Math.min(3, s + 1)); };
  const back = () => { setDir(-1); setStep((s) => Math.max(0, s - 1)); };

  const doSubmit = () => {
    setPhase("submitting");
    const input: NewRequestInput = {
      title: form.title.trim(), cat: form.cat!, qty: form.qty.trim(),
      neededValue: needed, offeredValue: offered,
      deadlineDays: form.deadlineDays, priority: form.priority,
      crmMatch: form.crmMatch, note: form.note.trim() || undefined,
    };
    setTimeout(() => {
      setPhase("done");
      setTimeout(() => {
        submitRequest(input);
        toast("کشف هوشمند در حال اجراست — نتایج تا لحظاتی دیگر", "info");
      }, 1100);
    }, 900);
  };

  const catLabel = useMemo(() => CATEGORIES.find((c) => c.id === form.cat)?.label ?? "—", [form.cat]);

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
      <div>
        {/* گام‌ها */}
        <div className="mb-5 hidden items-center gap-2 sm:flex">
          {STEPS.map((s, i) => (
            <div key={s.id} className="flex flex-1 items-center gap-2 last:flex-none">
              <button
                onClick={() => s.id < step && (setDir(-1), setStep(s.id))}
                className={`flex items-center gap-2 ${s.id < step ? "cursor-pointer" : "cursor-default"}`}
              >
                <span className={`grid size-8 shrink-0 place-items-center rounded-full border-2 text-[11px] font-black transition-all duration-300 ${
                  step === s.id ? "border-mint bg-mint text-white shadow-[0_4px_14px_-4px_rgba(200,25,63,0.6)]"
                  : s.id < step ? "border-growth bg-growth/10 text-growth-deep"
                  : "border-navy/15 bg-panel text-mist/60"
                }`}>
                  {s.id < step ? <Check size={14} /> : faNum(s.id + 1)}
                </span>
                <span className={`hidden whitespace-nowrap text-[11px] font-extrabold lg:block ${step === s.id ? "text-mint-deep" : s.id < step ? "text-growth-deep" : "text-mist/60"}`}>
                  {s.title}
                </span>
              </button>
              {i < STEPS.length - 1 && (
                <span className={`h-0.5 flex-1 rounded-full transition-colors duration-500 ${s.id < step ? "bg-growth/50" : "bg-navy/10"}`} />
              )}
            </div>
          ))}
        </div>
        {/* نوار پیشرفت موبایل */}
        <div className="mb-4 sm:hidden">
          <div className="flex items-center justify-between text-[11px] font-extrabold">
            <span className="text-mint-deep">گام {faNum(step + 1)} از {faNum(4)} — {STEPS[step].title}</span>
            <span className="text-mist">{faNum(Math.round(((step + 1) / 4) * 100))}٪</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface">
            <motion.div className="h-full rounded-full bg-mint" animate={{ width: `${((step + 1) / 4) * 100}%` }} transition={{ duration: 0.4 }} />
          </div>
        </div>

        {/* بدنه گام */}
        <motion.div
          key={phase === "done" ? "done" : "form"}
          className="glass relative overflow-hidden rounded-3xl p-5 sm:p-7"
        >
          {phase === "done" ? (
            <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="flex flex-col items-center py-12 text-center">
              <span className="relative">
                <span className="absolute inset-0 rounded-full bg-growth/30" style={{ animation: "pulse-ring 1.4s ease-out infinite" }} />
                <motion.span
                  initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 300, damping: 18, delay: 0.1 }}
                  className="relative grid size-20 place-items-center rounded-full bg-growth text-white shadow-lg"
                >
                  <Check size={38} strokeWidth={3} />
                </motion.span>
              </span>
              <h3 className="mt-5 text-xl font-black text-navy-deep">درخواست ثبت شد</h3>
              <p className="mt-2 flex items-center gap-1.5 text-[12px] font-bold text-mist">
                <Radar size={14} className="text-mint" /> موتور کشف هوشمند شروع به کار کرد…
              </p>
            </motion.div>
          ) : (
            <>
              <header className="mb-5 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-black text-navy-deep">{STEPS[step].title}</h3>
                  <p className="mt-0.5 text-[11.5px] font-bold text-mist">{STEPS[step].desc}</p>
                </div>
                <SectionLabel tone={step === 3 ? "growth" : "mint"}>گام {faNum(step + 1)} از {faNum(4)}</SectionLabel>
              </header>

              <AnimatePresence mode="wait">
                <motion.div
                  key={step}
                  initial={{ opacity: 0, x: dir * -28 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: dir * 28 }}
                  transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-4"
                >
                  {step === 0 && (
                    <>
                      <Field label="عنوان کالا/خدمت مورد نیاز" error={errors.title} hint="با تایپ، پیشنهاد نمایش داده می‌شود">
                        <input list="title-suggest" value={form.title} onChange={(e) => set("title", e.target.value)}
                          placeholder="مثلاً: میکروفون داینامیک برای سالن همایش" className={`field ${errors.title ? "field-error" : ""}`} />
                        <datalist id="title-suggest">
                          {TITLE_SUGGESTIONS.map((t) => <option key={t} value={t} />)}
                        </datalist>
                      </Field>
                      <Field label="دسته‌بندی" error={errors.cat}>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          {CATEGORIES.map((c) => {
                            const Icon = CAT_ICONS[c.id];
                            const on = form.cat === c.id;
                            return (
                              <button key={c.id} type="button" onClick={() => set("cat", c.id)}
                                className={`flex flex-col items-center gap-1.5 rounded-2xl border-2 px-2 py-3 text-[10.5px] font-extrabold transition-all duration-200 ${
                                  on ? "border-mint bg-mint/8 text-mint-deep shadow-[0_6px_16px_-8px_rgba(200,25,63,0.5)]" : "border-navy/10 bg-panel text-mist hover:border-navy/25 hover:text-navy"
                                }`}>
                                <Icon size={19} strokeWidth={on ? 2.4 : 2} />
                                {c.label}
                              </button>
                            );
                          })}
                        </div>
                      </Field>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field label="مقدار / حجم" error={errors.qty}>
                          <input value={form.qty} onChange={(e) => set("qty", e.target.value)}
                            placeholder="مثلاً: ۴ میکروفون + ۲ باند فعال" className={`field ${errors.qty ? "field-error" : ""}`} />
                        </Field>
                        <Field label="ارزش برآوردی نیاز (تومان)" error={errors.neededValue}>
                          <input inputMode="numeric" value={form.neededValue}
                            onChange={(e) => set("neededValue", fmtInput(e.target.value))}
                            placeholder="۱۸۰٬۰۰۰٬۰۰۰" className={`field ltr text-right tabular-nums ${errors.neededValue ? "field-error" : ""}`} />
                        </Field>
                      </div>
                    </>
                  )}

                  {step === 1 && (
                    <>
                      <Field label="نوع پیشنهاد تریبون">
                        <div className="space-y-2">
                          {["اعتبار تبلیغاتی تریبون (رپورتاژ + همسان)", "اعتبار تبلیغاتی + پرداخت نقدی جزئی", "کالای متقابل (تهاتر پایاپای)"].map((o) => (
                            <button key={o} type="button" onClick={() => set("offerType", o)}
                              className={`flex w-full items-center gap-3 rounded-2xl border-2 px-4 py-3 text-start text-[12px] font-extrabold transition ${
                                form.offerType === o ? "border-mint bg-mint/6 text-mint-deep" : "border-navy/10 bg-panel text-navy hover:border-navy/25"
                              }`}>
                              <span className={`grid size-4.5 shrink-0 place-items-center rounded-full border-2 ${form.offerType === o ? "border-mint" : "border-navy/25"}`}>
                                {form.offerType === o && <span className="size-2 rounded-full bg-mint" />}
                              </span>
                              {o}
                              {o.startsWith("اعتبار تبلیغاتی تریبون") && <Chip tone="mint" className="mr-auto">پیشنهاد اصلی</Chip>}
                            </button>
                          ))}
                        </div>
                      </Field>
                      <Field label="ارزش اعتبار پیشنهادی (تومان)" error={errors.offeredValue} hint={offered > 0 ? `معادل ${fmtShort(offered)}` : undefined}>
                        <input inputMode="numeric" value={form.offeredValue}
                          onChange={(e) => set("offeredValue", fmtInput(e.target.value))}
                          placeholder="۲۰۰٬۰۰۰٬۰۰۰" className={`field ltr text-right tabular-nums ${errors.offeredValue ? "field-error" : ""}`} />
                      </Field>
                      <Field label="فایل پیوست" hint="اختیاری">
                        {!form.attached ? (
                          <button type="button" onClick={() => set("attached", true)}
                            className="flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-navy/20 bg-surface/40 py-7 text-mist transition hover:border-mint/40 hover:text-mint-deep">
                            <Paperclip size={20} />
                            <span className="text-[11.5px] font-extrabold">افزودن مشخصات فنی یا پیش‌فاکتور</span>
                          </button>
                        ) : (
                          <div className="light-inset flex items-center gap-3 rounded-2xl p-3">
                            <span className="grid size-9 place-items-center rounded-xl bg-vio/10 text-vio"><Paperclip size={15} /></span>
                            <span className="flex-1 text-[11.5px] font-extrabold text-navy">spec-barter.pdf <span className="font-bold text-mist">· ۲۴۰ کیلوبایت</span></span>
                            <button type="button" onClick={() => set("attached", false)} className="grid size-7 place-items-center rounded-full bg-surface text-mist hover:text-rose-soft"><X size={13} /></button>
                          </div>
                        )}
                      </Field>
                    </>
                  )}

                  {step === 2 && (
                    <>
                      <Field label="ددلاین تأمین">
                        <div className="flex flex-wrap gap-2">
                          {DEADLINES.map((d) => (
                            <button key={d.d} type="button" onClick={() => set("deadlineDays", d.d)}
                              className={`rounded-full border-2 px-4 py-2 text-[11.5px] font-extrabold transition ${
                                form.deadlineDays === d.d ? "border-mint bg-mint/8 text-mint-deep" : "border-navy/12 bg-panel text-mist hover:border-navy/30 hover:text-navy"
                              }`}>
                              {d.label}
                            </button>
                          ))}
                        </div>
                      </Field>
                      <Field label="اولویت">
                        <div className="grid grid-cols-2 gap-2">
                          <button type="button" onClick={() => set("priority", "normal")}
                            className={`flex items-center justify-center gap-2 rounded-2xl border-2 px-4 py-3.5 text-[12px] font-extrabold transition ${
                              form.priority === "normal" ? "border-sky-soft bg-sky-soft/8 text-sky-soft" : "border-navy/10 bg-panel text-mist"
                            }`}>
                            عادی
                          </button>
                          <button type="button" onClick={() => set("priority", "urgent")}
                            className={`flex items-center justify-center gap-2 rounded-2xl border-2 px-4 py-3.5 text-[12px] font-extrabold transition ${
                              form.priority === "urgent" ? "border-rose-soft bg-rose-soft/8 text-rose-deep" : "border-navy/10 bg-panel text-mist"
                            }`}>
                            <span className="relative flex size-2">
                              <span className="absolute h-full w-full animate-ping rounded-full bg-rose-soft opacity-70" />
                              <span className="relative size-2 rounded-full bg-rose-soft" />
                            </span>
                            فوری
                          </button>
                        </div>
                      </Field>
                      <button type="button" onClick={() => set("crmMatch", !form.crmMatch)}
                        className="light-inset flex w-full items-center gap-3 rounded-2xl p-4 text-start">
                        <span className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-300 ${form.crmMatch ? "bg-growth" : "bg-navy/20"}`}>
                          <motion.span layout className={`absolute top-0.5 size-5 rounded-full bg-panel shadow ${form.crmMatch ? "right-0.5" : "right-[22px]"}`} transition={{ type: "spring", stiffness: 500, damping: 32 }} />
                        </span>
                        <span className="flex-1">
                          <span className="block text-[12.5px] font-extrabold text-navy-deep">تطبیق خودکار با CRM تریبون</span>
                          <span className="mt-0.5 block text-[10.5px] font-bold leading-5 text-mist">سوابق ۶۰۹ سایت و ۱٬۸۶۴ تماس قبلی هنگام کشف لحاظ شود (دقت ~۹۰٪ روی نمونه برچسب‌خورده)</span>
                        </span>
                      </button>
                      <Field label="توضیحات تکمیلی" hint="اختیاری">
                        <textarea value={form.note} onChange={(e) => set("note", e.target.value)} rows={3}
                          placeholder="هر قید، برند ترجیحی یا نکته‌ای که کارشناس باید بداند…" className="field resize-none" />
                      </Field>
                    </>
                  )}

                  {step === 3 && (
                    <div className="space-y-3">
                      <div className="light-inset rounded-2xl p-4">
                        <div className="flex items-center gap-3">
                          <TriboonMark size={34} />
                          <div>
                            <div className="text-[13px] font-black text-navy-deep">{form.title || "—"}</div>
                            <div className="mt-0.5 text-[10.5px] font-bold text-mist">{catLabel} · {form.qty}</div>
                          </div>
                          {form.priority === "urgent" && <Chip tone="rose" className="mr-auto">فوری</Chip>}
                        </div>
                        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-[11.5px]">
                          {[
                            ["ارزش نیاز", fmtShort(needed)],
                            ["پیشنهاد تریبون", fmtShort(offered)],
                            ["نوع اعتبار", form.offerType],
                            ["ددلاین", `${faNum(form.deadlineDays)} روز`],
                            ["تطبیق CRM", form.crmMatch ? "فعال" : "غیرفعال"],
                            ["پیوست", form.attached ? "spec-barter.pdf" : "ندارد"],
                          ].map(([k, v]) => (
                            <div key={k}>
                              <dt className="text-[10px] font-black text-mist/80">{k}</dt>
                              <dd className="mt-0.5 font-extrabold text-navy">{v}</dd>
                            </div>
                          ))}
                        </dl>
                        {form.note && <p className="mt-3 rounded-xl bg-surface/60 p-3 text-[11px] font-bold leading-5 text-navy">« {form.note} »</p>}
                      </div>
                      <div className="flex items-start gap-2.5 rounded-2xl border border-gold/30 bg-gold/8 p-3.5">
                        <Sparkles size={15} className="mt-0.5 shrink-0 text-gold-deep" />
                        <p className="text-[11px] font-bold leading-6 text-navy">
                          پس از ثبت، موتور کشف منابع وب، اینستاگرام و CRM را می‌پوید و فهرست اولویت‌دار تأمین‌کننده‌ها را — معمولاً در کمتر از چند دقیقه در این نمونه — برمی‌گرداند.
                        </p>
                      </div>
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>

              {/* ناوبری گام */}
              <div className="mt-6 flex items-center justify-between gap-3 border-t border-navy/8 pt-4">
                <button onClick={back} disabled={step === 0}
                  className="btn-ghost px-4 py-2.5 text-[12px] disabled:cursor-not-allowed disabled:opacity-35">
                  <ArrowRight size={14} /> قبلی
                </button>
                {step < 3 ? (
                  <button onClick={next} className="btn-triboon px-6 py-2.5 text-[12.5px]">
                    ادامه <ArrowLeft size={14} />
                  </button>
                ) : (
                  <button onClick={doSubmit} disabled={phase !== "edit"} className="btn-triboon px-6 py-2.5 text-[12.5px]">
                    {phase === "submitting" ? <Loader2 size={15} className="animate-spin" /> : <Megaphone size={15} />}
                    {phase === "submitting" ? "در حال ثبت…" : "ثبت درخواست و شروع کشف"}
                  </button>
                )}
              </div>
            </>
          )}
        </motion.div>
      </div>

      {/* ستون کناری */}
      <aside className="space-y-4">
        {/* پیش‌نمایش زنده */}
        <div className="glass sticky top-24 hidden rounded-3xl p-5 xl:block">
          <h4 className="mb-3 flex items-center gap-2 text-[12.5px] font-black text-navy-deep">
            <Radar size={14} className="text-mint" /> پیش‌نمایش درخواست
          </h4>
          <div className="light-inset-muted rounded-2xl p-4 text-[11.5px] font-bold leading-6 text-navy">
            <p>تریبون در ازای <b className="text-mint-deep">{fmtShort(offered)}</b> اعتبار تبلیغاتی، به دنبال <b className="text-navy-deep">{form.title || "…"}</b> ({catLabel}) با ددلاین <b>{faNum(form.deadlineDays)} روزه</b> است.</p>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            {[["وب", "۳ منبع"], ["اینستاگرام", "فعال"], ["CRM", form.crmMatch ? "۶۰۹ سایت" : "خاموش"]].map(([a, b]) => (
              <div key={a} className="light-inset rounded-xl p-2.5">
                <div className="text-[10px] font-black text-mist">{a}</div>
                <div className="mt-0.5 text-[10px] font-extrabold text-vio">{b}</div>
              </div>
            ))}
          </div>
        </div>

        {/* درخواست‌های اخیر */}
        <div className="glass rounded-3xl p-5">
          <h4 className="mb-3 text-[12.5px] font-black text-navy-deep">درخواست‌های اخیر</h4>
          <div className="space-y-2">
            {requests.slice(0, 6).map((r) => (
              <button key={r.id} onClick={() => { setActiveRequest(r.id); go("discovery"); }}
                className="light-inset flex w-full items-center gap-2.5 rounded-xl p-2.5 text-start transition hover:border-mint/30 hover:bg-panel">
                <span className="ltr rounded-md bg-vio/8 px-1.5 py-0.5 text-[8.5px] font-black text-vio">{r.code}</span>
                <span className="min-w-0 flex-1 truncate text-[11px] font-extrabold text-navy">{r.title}</span>
                <ArrowLeft size={12} className="shrink-0 text-mist/50" />
              </button>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
}
