import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Radar, Check, Globe, AtSign, BookUser, Database, Plus, ListPlus,
  ArrowLeft, Globe2, Phone, MapPin, Sparkles, X, Filter,
} from "lucide-react";
import {
  CATEGORIES, DISCOVERY_SOURCES, faNum, fmtShort, getMatches,
  scoreBreakdown, type Company,
} from "../lib/data";
import { useApp } from "../lib/store";
import { Chip, DetailModeToggle, Drawer, ScoreRing, SectionLabel } from "./ui";

const SCAN_STEPS = [
  { title: "جست‌وجو در لاگ تماس و سوابق تهاتر", log: "۶۳۸ سایت تماس‌گرفته‌شده و ۳۰ شرکت با تهاتر ثبت‌شده بررسی شد" },
  { title: "جست‌وجو در ترب و ایمالز", log: "فروشگاه‌های آنلاین هم‌دسته پیدا شد (اتصال واقعی در فاز ۴)" },
  { title: "تطبیق با پارتنرهای یکتانت", log: "۹۸ پارتنر تهاتری قبلی تطبیق داده شد" },
  { title: "اعتبارسنجی و امتیازدهی", log: "تلفن، وب‌سایت و دسترس‌پذیری امتیازدهی شد" },
];

const SOURCE_ICONS = [Globe2, AtSign, BookUser, Database];

export default function Discovery() {
  const { requests, deals, discovered, activeRequestId, setActiveRequest, addToPipeline, finishDiscovery, go, toast } = useApp();
  const req = requests.find((r) => r.id === activeRequestId) ?? requests[0];

  const results = useMemo(() => getMatches(req), [req]);
  const isDiscovered = !!discovered[req.id];

  const [scanning, setScanning] = useState(false);
  const [scanStep, setScanStep] = useState(0);
  const [rescanTick, setRescanTick] = useState(0);
  const [filter, setFilter] = useState<"all" | "crm" | "new" | "verified">("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<Company | null>(null);
  const [forceScan, setForceScan] = useState<Set<string>>(new Set());
  const scannedFor = useRef<string>("");

  /* اجرای خودکار کشف برای درخواست فعال */
  useEffect(() => {
    const key = `${req.id}:${rescanTick}`;
    if (scannedFor.current === key) return;
    if (isDiscovered && !forceScan.has(req.id)) return;
    if (scanning) return;
    scannedFor.current = key;
    setScanning(true);
    setScanStep(0);
    setSelected(new Set());
    let i = 0;
    const iv = setInterval(() => {
      i += 1;
      setScanStep(i);
      if (i >= SCAN_STEPS.length) {
        clearInterval(iv);
        setTimeout(() => {
          finishDiscovery(req.id, results.map((r) => r.company.id));
          setForceScan((s) => { const n = new Set(s); n.delete(req.id); return n; });
          setScanning(false);
          toast(`${faNum(results.length)} تأمین‌کننده برای ${req.code} کشف و امتیازدهی شد`, "success");
        }, 650);
      }
    }, 780);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [req.id, rescanTick, forceScan]);

  const addedSet = useMemo(
    () => new Set(deals.filter((d) => d.requestId === req.id).map((d) => d.companyId)),
    [deals, req.id]
  );
  const addedCount = [...addedSet].length;

  const visible = useMemo(() => {
    let list = results;
    if (filter === "crm") list = list.filter((r) => r.company.crm !== "none");
    if (filter === "new") list = list.filter((r) => r.company.crm === "none");
    if (filter === "verified") list = list.filter((r) => r.company.phoneVerified);
    return list;
  }, [results, filter]);

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });

  const addMany = (ids: string[]) => {
    const fresh = ids.filter((id) => !addedSet.has(id));
    if (!fresh.length) return;
    addToPipeline(req.id, fresh);
    setSelected(new Set());
    toast(`${faNum(fresh.length)} تأمین‌کننده به ستون «جدید» پایپ‌لاین رفت`, "brand");
  };

  const catLabel = CATEGORIES.find((c) => c.id === req.cat)?.label;

  return (
    <div className="space-y-5">
      {/* انتخاب درخواست */}
      <section className="glass rounded-3xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-xl bg-mint/10 text-mint"><Radar size={17} /></span>
            <div>
              <h2 className="text-[14.5px] font-black text-navy-deep">کشف هوشمند تأمین‌کننده</h2>
              <p className="text-[10.5px] font-bold text-mist">لاگ تماس · ترب و ایمالز · پارتنرهای یکتانت — هدف: فهرست اولویت‌دار در کمتر از ۱ روز کاری</p>
            </div>
          </div>
          <button onClick={() => { setForceScan((s) => new Set(s).add(req.id)); setRescanTick((t) => t + 1); }} className="btn-ghost px-4 py-2 text-[11.5px]">
            <Sparkles size={13} className="text-mint" /> اجرای مجدد کشف
          </button>
        </div>
        <div className="scroll-thin -mx-1 mt-4 flex gap-2 overflow-x-auto px-1 pb-1">
          {requests.slice(0, 8).map((r) => {
            const on = r.id === req.id;
            const done = !!discovered[r.id];
            const has = deals.some((d) => d.requestId === r.id);
            return (
              <button key={r.id} onClick={() => { setActiveRequest(r.id); setFilter("all"); }}
                className={`flex shrink-0 items-center gap-2 rounded-full border-2 px-3.5 py-2 text-[11px] font-extrabold transition ${
                  on ? "border-mint bg-mint/8 text-mint-deep" : "border-navy/10 bg-panel text-mist hover:border-navy/25 hover:text-navy"
                }`}>
                {has ? <Check size={12} className="text-growth" /> : done ? <Radar size={12} className="text-gold-deep" /> : <span className="size-1.5 rounded-full bg-current opacity-40" />}
                <span className="ltr text-[9px] font-black opacity-70">{r.code}</span>
                <span className="max-w-40 truncate">{r.title}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* اسکن یا نتایج */}
      {scanning ? (
        <ScanPanel reqTitle={req.title} reqCode={req.code} catLabel={catLabel ?? ""} scanStep={scanStep} />
      ) : (
        <>
          {/* فیلترها */}
          <motion.section initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="flex flex-wrap items-center gap-2">
            <span className="ml-1 flex items-center gap-1.5 text-[11px] font-black text-mist"><Filter size={13} /> فیلتر:</span>
            {([["all", `همه (${faNum(results.length)})`], ["crm", "سابقه CRM"], ["new", "کاملاً جدید"], ["verified", "تلفن تأییدشده"]] as const).map(([id, label]) => (
              <button key={id} onClick={() => setFilter(id)}
                className={`rounded-full border px-3.5 py-1.5 text-[11px] font-extrabold transition ${
                  filter === id ? "border-vio bg-vio text-white shadow-sm" : "border-navy/12 bg-panel text-mist hover:border-navy/30 hover:text-navy"
                }`}>
                {label}
              </button>
            ))}
            <span className="mr-auto hidden text-[10.5px] font-bold text-mist sm:block">
              مرتب بر اساس امتیاز تطابق — {addedCount > 0 && <b className="text-growth-deep">{faNum(addedCount)} مورد در پایپ‌لاین</b>}
            </span>
          </motion.section>

          {/* فهرست نتایج */}
          <section className="space-y-2.5">
            <AnimatePresence>
              {visible.map(({ company: c, score }, i) => {
                const added = addedSet.has(c.id);
                const sel = selected.has(c.id);
                return (
                  <motion.article
                    key={c.id}
                    layout
                    initial={{ opacity: 0, y: 22 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.5, delay: Math.min(i * 0.07, 0.5), ease: [0.22, 1, 0.36, 1] }}
                    className={`glass relative overflow-hidden rounded-2xl p-3.5 transition-colors sm:p-4 ${sel ? "border-mint/50! bg-mint/[0.03]" : added ? "border-growth/35!" : "hover:border-mint/25!"}`}
                  >
                    {added && <span className="absolute inset-y-0 right-0 w-1 bg-growth/70" />}
                    <div className="flex items-start gap-3 sm:items-center">
                      <input type="checkbox" className="tri-check mt-1.5 sm:mt-0" checked={sel || added} disabled={added} onChange={() => toggle(c.id)} aria-label="انتخاب" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <h3 className="text-[13.5px] font-black text-navy-deep">{c.name}</h3>
                          <span className="flex items-center gap-1 text-[10px] font-bold text-mist"><MapPin size={10.5} /> {c.city}</span>
                          <Chip tone="navy">{CATEGORIES.find((x) => x.id === c.cat)?.label}</Chip>
                          {c.crm === "customer" && <Chip tone="growth">مشتری قبلی</Chip>}
                          {c.crm === "old_lead" && <Chip tone="gold">لید قدیمی CRM</Chip>}
                          {c.crm === "none" && <Chip tone="sky">جدید</Chip>}
                        </div>
                        <p className="mt-1 truncate text-[11.5px] font-bold text-mist">قابل تهاتر: <b className="text-navy">{c.goods}</b> · برآورد {fmtShort(c.estValue)}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {c.phoneVerified && <BadgeOk icon={<Phone size={10} />} label="تلفن تأیید شد" />}
                          {c.site && <BadgeOk icon={<Globe size={10} />} label="وب‌سایت فعال" />}
                          {c.insta && <BadgeOk icon={<AtSign size={10} />} label="اینستاگرام فعال" />}
                          <span className="mx-1 hidden h-3.5 w-px bg-navy/10 sm:block" />
                          {DISCOVERY_SOURCES.slice(0, c.crm === "none" ? 2 : 4).map((s, j) => {
                            const Ico = SOURCE_ICONS[j];
                            return (
                              <span key={s} className="flex items-center gap-1 rounded-full bg-surface/80 px-2 py-0.5 text-[9px] font-bold text-mist" title={s}>
                                <Ico size={9.5} /> {s.split(" ")[0]}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                      <div className="hidden sm:block"><ScoreRing score={score} size={58} /></div>
                      <div className="flex shrink-0 flex-col items-end gap-2">
                        <ScoreRing score={score} size={46} stroke={4} />
                        <div className="flex flex-col gap-1.5">
                          <button
                            onClick={() => (added ? go("pipeline") : addMany([c.id]))}
                            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[10.5px] font-extrabold transition-all ${
                              added
                                ? "bg-growth/10 text-growth-deep hover:bg-growth/20"
                                : "btn-triboon"
                            }`}
                          >
                            {added ? <><Check size={12} /> در پایپ‌لاین</> : <><Plus size={12} /> افزودن</>}
                          </button>
                          <button onClick={() => setDetail(c)} className="rounded-full border border-navy/12 bg-panel px-3.5 py-1.5 text-[10px] font-extrabold text-mist transition hover:border-navy/30 hover:text-navy">
                            جزئیات و امتیاز
                          </button>
                        </div>
                      </div>
                    </div>
                  </motion.article>
                );
              })}
            </AnimatePresence>
            {visible.length === 0 && (
              <div className="glass rounded-2xl p-8 text-center text-[12px] font-bold text-mist">با این فیلتر موردی نیست — فیلتر را عوض کنید.</div>
            )}
          </section>

          {/* نوار اقدام گروهی */}
          <AnimatePresence>
            {selected.size > 0 && (
              <motion.div
                initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 30 }}
                className="glass-strong fixed bottom-20 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-3 rounded-full py-2.5 pl-2.5 pr-5 shadow-xl lg:bottom-8"
              >
                <span className="text-[11.5px] font-extrabold text-navy-deep">{faNum(selected.size)} مورد انتخاب شد</span>
                <button onClick={() => addMany([...selected])} className="btn-triboon px-4 py-2 text-[11px]">
                  <ListPlus size={14} /> افزودن به پایپ‌لاین
                </button>
                <button onClick={() => setSelected(new Set())} className="grid size-7 place-items-center rounded-full bg-surface text-mist hover:text-rose-soft" aria-label="لغو انتخاب">
                  <X size={13} />
                </button>
              </motion.div>
            )}
            {selected.size === 0 && addedCount > 0 && (
              <motion.button
                initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 30 }}
                onClick={() => go("pipeline")}
                className="glass-strong fixed bottom-20 left-1/2 z-[55] flex -translate-x-1/2 items-center gap-2 rounded-full px-5 py-3 text-[11.5px] font-extrabold text-navy-deep shadow-xl transition hover:border-mint/40! lg:bottom-8"
              >
                <span className="grid size-5 place-items-center rounded-full bg-mint text-[10px] font-black text-white tabular-nums">{faNum(addedCount)}</span>
                مشاهده پایپ‌لاین تماس
                <ArrowLeft size={14} className="text-mint" />
              </motion.button>
            )}
          </AnimatePresence>
        </>
      )}

      {/* کشوی جزئیات */}
      <Drawer open={!!detail} onClose={() => setDetail(null)}>
        {detail && <CompanyDetail company={detail} reqId={req.id} reqCat={req.cat} added={addedSet.has(detail.id)} onAdd={() => { addMany([detail.id]); setDetail(null); }} onClose={() => setDetail(null)} />}
      </Drawer>
    </div>
  );
}

function BadgeOk({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <span className="flex items-center gap-1 rounded-full border border-growth/25 bg-growth/8 px-2 py-0.5 text-[9.5px] font-extrabold text-growth-deep">
      {icon} {label}
    </span>
  );
}

/* ---------- پنل اسکن ---------- */
function ScanPanel({ reqTitle, reqCode, catLabel, scanStep }: { reqTitle: string; reqCode: string; catLabel: string; scanStep: number }) {
  return (
    <motion.section initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} className="glass overflow-hidden rounded-3xl p-6 sm:p-10">
      <div className="grid items-center gap-8 md:grid-cols-[auto_1fr]">
        {/* رادار */}
        <div className="relative mx-auto size-44 sm:size-52">
          {[1, 0.72, 0.44].map((s) => (
            <span key={s} className="absolute inset-0 m-auto rounded-full border border-mint/20" style={{ width: `${s * 100}%`, height: `${s * 100}%` }} />
          ))}
          <span className="absolute inset-0 rounded-full border-2 border-mint/15" style={{ animation: "pulse-ring 2.2s ease-out infinite" }} />
          <span className="radar-sweep absolute inset-0 rounded-full" style={{ background: "conic-gradient(from 0deg, rgba(200,25,63,0.28), rgba(200,25,63,0.05) 70deg, transparent 110deg)" }} />
          <span className="absolute inset-0 grid place-items-center">
            <span className="animate-float-y grid size-14 place-items-center rounded-2xl bg-mint text-white shadow-[0_10px_30px_-8px_rgba(200,25,63,0.6)]">
              <Radar size={26} />
            </span>
          </span>
        </div>

        <div>
          <SectionLabel tone="mint">در حال کشف — {reqCode}</SectionLabel>
          <h3 className="mt-3 text-xl font-black text-navy-deep sm:text-2xl">{reqTitle}</h3>
          <p className="mt-1 text-[12px] font-bold text-mist">دسته «{catLabel}» در حال پویش در ۴ منبع مستقل است…</p>

          <div className="mt-5 space-y-2.5">
            {SCAN_STEPS.map((s, i) => {
              const state = scanStep > i ? "done" : scanStep === i ? "active" : "todo";
              return (
                <div key={s.title} className={`flex items-start gap-3 rounded-2xl border p-3 transition-all duration-300 ${
                  state === "done" ? "border-growth/25 bg-growth/5" : state === "active" ? "border-mint/30 bg-mint/5" : "border-navy/8 bg-panel/60 opacity-60"
                }`}>
                  <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[9px] font-black ${
                    state === "done" ? "bg-growth text-white" : state === "active" ? "bg-mint text-white" : "bg-surface text-mist"
                  }`}>
                    {state === "done" ? <Check size={11} /> : state === "active" ? <Loader /> : faNum(i + 1)}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[12px] font-extrabold text-navy-deep">{s.title}</div>
                    {state === "done" && (
                      <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="mt-0.5 text-[10.5px] font-bold text-mist">
                        {s.log}
                      </motion.div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-surface">
            <motion.div className="h-full rounded-full bg-gradient-to-l from-mint to-vio" animate={{ width: `${(scanStep / SCAN_STEPS.length) * 100}%` }} transition={{ duration: 0.6, ease: "easeOut" }} />
          </div>
        </div>
      </div>
    </motion.section>
  );
}

function Loader() {
  return (
    <span className="relative flex size-2.5">
      <span className="absolute h-full w-full animate-ping rounded-full bg-panel opacity-80" />
      <span className="relative size-2.5 rounded-full bg-panel" />
    </span>
  );
}

/* ---------- جزئیات شرکت ---------- */
function CompanyDetail({ company: c, reqId, reqCat, added, onAdd, onClose }: {
  company: Company; reqId: string; reqCat: Company["cat"]; added: boolean; onAdd: () => void; onClose: () => void;
}) {
  const bd = scoreBreakdown(reqId, c, reqCat);
  return (
    <div className="flex h-full flex-col">
      <header className="flex items-start justify-between gap-3 border-b border-navy/8 p-5">
        <div>
          <h3 className="text-[15px] font-black text-navy-deep">{c.name}</h3>
          <p className="mt-1 text-[11px] font-bold text-mist">{c.city} · {CATEGORIES.find((x) => x.id === c.cat)?.label}</p>
        </div>
        <div className="flex items-center gap-2">
          <ScoreRing score={bd.total} size={54} />
          <DetailModeToggle />
        </div>
      </header>
      <div className="scroll-thin flex-1 space-y-4 overflow-y-auto p-5">
        <div>
          <h4 className="mb-2 text-[10.5px] font-black tracking-wide text-mist">تفکیک امتیاز تطابق</h4>
          <div className="space-y-2.5">
            {bd.parts.map((p) => (
              <div key={p.label}>
                <div className="flex justify-between text-[10.5px] font-extrabold text-navy">
                  <span>{p.label}</span><span className="tabular-nums">{faNum(p.v)} از {faNum(p.max)}</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface">
                  <motion.div className="h-full rounded-full" style={{ background: p.color }} initial={{ width: 0 }} animate={{ width: `${(p.v / p.max) * 100}%` }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="light-inset rounded-2xl p-4 text-[11.5px] font-bold text-navy">
          <p className="leading-6">کالای قابل تهاتر: <b>{c.goods}</b></p>
          <p className="mt-1">برآورد ارزش: <b className="text-mint-deep">{fmtShort(c.estValue)}</b></p>
        </div>
        <div>
          <h4 className="mb-2 text-[10.5px] font-black tracking-wide text-mist">راه‌های تماس</h4>
          <div className="space-y-2">
            <ContactRow icon={<Phone size={13} />} label="تلفن" value={c.phone} ok={c.phoneVerified} />
            {c.site && <ContactRow icon={<Globe size={13} />} label="وب‌سایت" value={c.site} ok />}
            {c.insta && <ContactRow icon={<AtSign size={13} />} label="اینستاگرام" value={c.insta} ok />}
          </div>
        </div>
        <div>
          <h4 className="mb-2 text-[10.5px] font-black tracking-wide text-mist">سابقه در CRM تریبون</h4>
          <div className={`rounded-2xl border p-3.5 text-[11px] font-bold leading-6 ${
            c.crm === "customer" ? "border-growth/25 bg-growth/5 text-growth-deep" : c.crm === "old_lead" ? "border-gold/30 bg-gold/8 text-gold-deep" : "border-navy/10 bg-surface/50 text-mist"
          }`}>
            {c.crm === "none" ? "بدون سابقه — کاملاً جدید؛ با احتیاط اعتبارسنجی شود." : c.crmNote}
          </div>
        </div>
      </div>
      <footer className="border-t border-navy/8 p-4">
        <button onClick={added ? onClose : onAdd} className={`w-full py-3 text-[12.5px] ${added ? "btn-ghost" : "btn-triboon"}`}>
          {added ? <><Check size={15} /> در پایپ‌لاین تماس است</> : <><ListPlus size={15} /> افزودن به پایپ‌لاین تماس</>}
        </button>
      </footer>
    </div>
  );
}

function ContactRow({ icon, label, value, ok }: { icon: React.ReactNode; label: string; value: string; ok?: boolean }) {
  return (
    <div className="light-inset flex items-center gap-3 rounded-xl px-3.5 py-2.5">
      <span className="text-vio">{icon}</span>
      <span className="text-[10px] font-black text-mist">{label}</span>
      <span className="ltr mr-auto text-[11px] font-extrabold text-navy">{value}</span>
      {ok && <Check size={13} className="text-growth" />}
    </div>
  );
}
