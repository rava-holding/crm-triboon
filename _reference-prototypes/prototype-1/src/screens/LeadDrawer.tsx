import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeftRight,
  CalendarClock,
  Flag,
  Phone,
  Plus,
  StickyNote,
  ThumbsDown,
  ThumbsUp,
  Trophy,
} from "lucide-react";
import { useState } from "react";
import { daysAgo, fa, shortDate, timeOf, toman } from "@/lib/format";
import { ACTIVITY_META, OWNERS, STAGES, stageMeta, type Lead } from "@/lib/data";
import { useApp } from "@/store";
import { Avatar, Btn, Field, Pill, ScoreRing, Sheet } from "@/components/ui";

export function LeadDrawer({
  lead,
  onClose,
  onMove,
  onRequestClose,
}: {
  lead: Lead | null;
  onClose: () => void;
  onMove: (stage: Lead["stage"]) => void;
  onRequestClose: (kind: "won" | "lost") => void;
}) {
  const { supplier, request, logActivity, setNextAction, assignLead, toast } = useApp();
  const [tab, setTab] = useState<"timeline" | "log" | "move">("timeline");
  const [callNote, setCallNote] = useState("");
  const [callOutcome, setCallOutcome] = useState<"positive" | "neutral" | "negative">("positive");
  const [nextTitle, setNextTitle] = useState("");
  const [nextDays, setNextDays] = useState(2);

  if (!lead) return null;
  const sup = supplier(lead.supplierId);
  const req = request && lead.requestId === request.id ? request : undefined;
  const sm = stageMeta(lead.stage);
  const owner = OWNERS.find((o) => o.name === lead.owner);

  const reset = () => {
    setTab("timeline");
    setCallNote("");
    setNextTitle("");
  };

  const submitCall = () => {
    logActivity(lead.id, {
      kind: "call",
      title: `تماس ${fa(lead.attempts + 1)} — ${sup?.contact.name ?? "تماس"}`,
      detail: callNote || "بدون توضیح",
      by: "شما",
      outcome: callOutcome,
    });
    if (lead.stage === "discovered" || lead.stage === "assigned") onMove("contacted");
    toast({ tone: "mint", title: "تماس ثبت شد", detail: `${sup?.name} · مرحلهٔ بعد: پیگیری` });
    setCallNote("");
    setTab("timeline");
  };

  const submitTask = () => {
    if (!nextTitle.trim()) return;
    setNextAction(lead.id, nextTitle.trim(), nextDays);
    toast({ tone: "gold", title: "قرار بعدی ثبت شد", detail: nextTitle.trim() });
    setNextTitle("");
    setTab("timeline");
  };

  const acts = [...lead.activities].reverse();

  return (
    <>
      <Sheet
        open={!!lead}
        onClose={() => {
          reset();
          onClose();
        }}
        title={sup?.name ?? ""}
        subtitle={`${req?.title ?? ""} · ${req?.code ?? ""}`}
        wide
        footer={
          <div className="flex items-center gap-2">
            <Btn
              className="flex-1"
              onClick={() => setTab("log")}
            >
              <Phone size={15} /> ثبت تماس
            </Btn>
            <Btn variant="success" onClick={() => onRequestClose("won")}>
              <Trophy size={15} />
              <span className="hidden sm:inline">توافق</span>
            </Btn>
            <Btn variant="danger" onClick={() => onRequestClose("lost")}>
              <ThumbsDown size={15} />
              <span className="hidden sm:inline">ناموفق</span>
            </Btn>
          </div>
        }
      >
        {/* خلاصه */}
        <div className="mb-4 rounded-2xl border p-3.5" style={{ borderColor: sm.border, background: sm.bg }}>
          <div className="flex flex-wrap items-center gap-3">
            <ScoreRing score={sup?.score ?? 0} size={54} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="rounded-full px-2.5 py-1 text-[10px] font-extrabold"
                  style={{ background: sm.color, color: "#fff" }}
                >
                  {sm.label}
                </span>
                {lead.priority === "high" && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[rgba(225,29,72,0.1)] px-2 py-1 text-[9.5px] font-extrabold text-[#e11d48]">
                    <Flag size={10} /> اولویت بالا
                  </span>
                )}
                <Pill>{fa(lead.attempts)} تماس</Pill>
              </div>
              <p className="mt-2 text-[10.5px] text-mist">
                ارزش تخمینی: <b className="text-navy">{toman(lead.value)}</b> · در این مرحله{" "}
                <b className="text-navy">{fa(daysIn(lead))}</b> روز
              </p>
            </div>
          </div>

          {lead.nextAction && (
            <div className="mt-3 flex items-center gap-2 rounded-xl bg-white/80 p-2.5">
              <CalendarClock size={14} className="shrink-0 text-[#d97706]" />
              <p className="min-w-0 flex-1 text-[10.5px] leading-5 text-navy">
                <b>اقدام بعدی:</b> {lead.nextAction}
              </p>
              <span className="shrink-0 text-[9.5px] font-bold text-mist">
                {lead.nextActionAt ? daysAgo(lead.nextActionAt) : ""}
              </span>
            </div>
          )}
        </div>

        {/* تب‌ها */}
        <div className="mb-4 flex gap-1 rounded-full bg-surface/70 p-1">
          {(
            [
              ["timeline", "تایم‌لاین"],
              ["log", "ثبت تماس / یادداشت"],
              ["move", "انتقال مرحله"],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className="flex-1 rounded-full px-2 py-1.5 text-[11px] font-extrabold transition"
              style={{
                background: tab === k ? "#fff" : "transparent",
                color: tab === k ? "#004557" : "#5b6472",
                boxShadow: tab === k ? "0 1px 4px rgba(0,45,74,0.14)" : undefined,
              }}
            >
              {l}
            </button>
          ))}
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22 }}
          >
            {tab === "timeline" && (
              <div className="relative space-y-2.5 ps-5">
                <span className="absolute bottom-2 right-[7px] top-2 w-px bg-gradient-to-b from-[rgba(0,45,74,0.16)] to-transparent" />
                {acts.map((a) => {
                  const meta = ACTIVITY_META[a.kind];
                  return (
                    <div key={a.id} className="relative">
                      <span
                        className="absolute -right-[18px] top-3 grid h-3.5 w-3.5 place-items-center rounded-full ring-2 ring-white"
                        style={{ background: meta.color }}
                      />
                      <div
                        className="light-inset rounded-2xl p-3"
                        style={{
                          borderColor:
                            a.outcome === "positive"
                              ? "rgba(0,138,118,0.28)"
                              : a.outcome === "negative"
                                ? "rgba(225,29,72,0.28)"
                                : undefined,
                        }}
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="rounded-md px-1.5 py-0.5 text-[9px] font-extrabold"
                            style={{ background: `${meta.color}18`, color: meta.color }}
                          >
                            {meta.label}
                          </span>
                          <p className="min-w-0 flex-1 truncate text-[11.5px] font-extrabold text-navy">
                            {a.title}
                          </p>
                          <span className="shrink-0 text-[9px] text-mist">{timeOf(a.at)}</span>
                        </div>
                        {a.detail && <p className="mt-1.5 text-[10.5px] leading-5 text-mist">{a.detail}</p>}
                        <div className="mt-2 flex items-center gap-2 text-[9px] text-mist">
                          <Avatar name={a.by} size={16} color="#5b6472" />
                          {a.by} · {shortDate(a.at)}
                          {a.outcome === "positive" && (
                            <span className="ms-auto inline-flex items-center gap-1 font-bold text-[#008a76]">
                              <ThumbsUp size={10} /> مثبت
                            </span>
                          )}
                          {a.outcome === "negative" && (
                            <span className="ms-auto inline-flex items-center gap-1 font-bold text-[#e11d48]">
                              <ThumbsDown size={10} /> منفی
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {tab === "log" && (
              <div className="space-y-4">
                <Field label="نتیجهٔ تماس" required>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ["positive", "مثبت", "#008a76"],
                        ["neutral", "بی‌طرف", "#3d6b8c"],
                        ["negative", "منفی", "#e11d48"],
                      ] as const
                    ).map(([k, l, c]) => (
                      <button
                        key={k}
                        onClick={() => setCallOutcome(k)}
                        className="rounded-2xl border p-3 text-center transition"
                        style={{
                          borderColor: callOutcome === k ? c : "rgba(0,45,74,0.12)",
                          background: callOutcome === k ? `${c}12` : "#fff",
                          color: callOutcome === k ? c : "#004557",
                        }}
                      >
                        <span className="block text-[11px] font-extrabold">{l}</span>
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="خلاصهٔ گفتگو" hint="در تایم‌لاین و گزارش ماهانه نمایش داده می‌شود">
                  <textarea
                    className="field min-h-24 resize-none leading-6"
                    value={callNote}
                    onChange={(e) => setCallNote(e.target.value)}
                    placeholder="با چه کسی صحبت شد، چه خواست، مانع چی بود…"
                  />
                </Field>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Btn className="flex-1" onClick={submitCall}>
                    <Phone size={15} /> ثبت تماس
                  </Btn>
                  <Btn
                    variant="ghost"
                    onClick={() => {
                      logActivity(lead.id, {
                        kind: "note",
                        title: "یادداشت",
                        detail: callNote || "—",
                        by: "شما",
                      });
                      setCallNote("");
                      toast({ tone: "sky", title: "یادداشت ثبت شد" });
                    }}
                  >
                    <StickyNote size={15} /> فقط یادداشت
                  </Btn>
                </div>

                <div className="border-t border-dashed border-[rgba(0,45,74,0.14)] pt-4">
                  <Field label="اقدام بعدی">
                    <input
                      className="field"
                      value={nextTitle}
                      onChange={(e) => setNextTitle(e.target.value)}
                      placeholder="مثال: ارسال پیش‌فاکتور و پیگیری سه‌شنبه"
                    />
                  </Field>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {[0, 1, 2, 4, 7].map((d) => (
                      <button
                        key={d}
                        onClick={() => setNextDays(d)}
                        className="chip transition"
                        style={{
                          background: nextDays === d ? "rgba(217,119,6,0.1)" : "#fff",
                          borderColor: nextDays === d ? "rgba(217,119,6,0.3)" : "rgba(0,45,74,0.12)",
                          color: nextDays === d ? "#d97706" : "#004557",
                        }}
                      >
                        {d === 0 ? "امروز" : `${fa(d)} روز بعد`}
                      </button>
                    ))}
                  </div>
                  <Btn variant="soft" size="sm" className="mt-3 w-full" onClick={submitTask}>
                    <Plus size={14} /> ثبت قرار بعدی
                  </Btn>
                </div>
              </div>
            )}

            {tab === "move" && (
              <div className="space-y-3">
                <div className="light-inset flex items-center gap-3 rounded-2xl p-3">
                  <Avatar name={lead.owner} color={owner?.color ?? "#0b3d59"} size={32} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] text-mist">کارشناس مالک</p>
                    <p className="text-[11.5px] font-extrabold text-navy">{lead.owner}</p>
                  </div>
                  <select
                    className="field !w-auto !py-1.5 text-[11px]"
                    value={lead.owner}
                    onChange={(e) => {
                      assignLead(lead.id, e.target.value);
                      toast({ tone: "sky", title: "مالک تغییر کرد", detail: e.target.value });
                    }}
                  >
                    <option value="—">تخصیص نداده</option>
                    {OWNERS.map((o) => (
                      <option key={o.name} value={o.name}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </div>

                {STAGES.filter((s) => s.key !== lead.stage).map((s) => (
                  <button
                    key={s.key}
                    onClick={() => {
                      onMove(s.key);
                      toast({ tone: "sky", title: `به «${s.label}» منتقل شد`, detail: sup?.name });
                      setTab("timeline");
                    }}
                    className="flex w-full items-center gap-3 rounded-2xl border p-3 text-right transition hover:translate-x-[-2px]"
                    style={{ borderColor: s.border, background: s.bg }}
                  >
                    <ArrowLeftRight size={15} style={{ color: s.color }} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12px] font-extrabold" style={{ color: s.color }}>
                        {s.label}
                      </span>
                      <span className="mt-0.5 block text-[10px] leading-5 text-mist">{s.hint}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </Sheet>

    </>
  );
}
function daysIn(lead: Lead): number {
  return Math.max(0, Math.floor((Date.now() - new Date(lead.stageSince).getTime()) / 86_400_000));
}
