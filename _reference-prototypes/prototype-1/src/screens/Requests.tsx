import { ArrowLeft, CalendarClock, CheckCircle2, MapPin, Plus, Radar } from "lucide-react";
import { fa, toman } from "@/lib/format";
import { useApp } from "@/store";
import { Bar, Btn, Card, CategoryIcon, Pill, Reveal, SectionHeader } from "@/components/ui";
import type { Route } from "@/components/Shell";

export function RequestsScreen({
  onNavigate,
  onNewRequest,
}: {
  onNavigate: (r: Route) => void;
  onNewRequest: () => void;
}) {
  const { requests, leads, setActiveRequest } = useApp();

  return (
    <div className="space-y-5">
      <Reveal>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <SectionHeader
            kicker="Barter Requests"
            title="نیازهای تهاتر"
            desc="هر نیاز یک مخزن ورودی برای موتور کشف است؛ وضعیت، تأمین‌کننده‌های کشف‌شده و پرونده‌های باز را یکجا می‌بینی."
            tone="growth"
            icon={<Radar size={18} />}
          />
          <Btn onClick={onNewRequest} className="hidden md:inline-flex">
            <Plus size={15} /> نیاز جدید
          </Btn>
        </div>
      </Reveal>

      <div className="grid gap-3 lg:grid-cols-2">
        {requests.map((r, i) => {
          const rl = leads.filter((l) => l.requestId === r.id);
          const open = rl.filter((l) => l.stage !== "won" && l.stage !== "lost");
          const won = rl.filter((l) => l.stage === "won");
          const lost = rl.filter((l) => l.stage === "lost");
          const pct = rl.length ? ((won.length + lost.length) / rl.length) * 100 : 0;

          return (
            <Reveal key={r.id} delay={i * 0.05}>
              <Card hover className="overflow-hidden">
                <div className="relative border-b border-[rgba(0,45,74,0.07)] p-4">
                  <div className="bg-dots absolute inset-0 opacity-40" />
                  <div className="relative flex items-start gap-3">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#c8193f] text-white">
                      <CategoryIcon icon={r.icon} size={19} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[13.5px] font-extrabold text-slate-900">{r.title}</h3>
                        <Pill className="ltr !text-[9px]">{r.code}</Pill>
                      </div>
                      <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-mist">
                        <span className="flex items-center gap-1">
                          <Radar size={11} /> {r.category}
                        </span>
                        <span className="flex items-center gap-1">
                          <MapPin size={11} /> {r.city}
                        </span>
                        <span className="flex items-center gap-1">
                          <CalendarClock size={11} /> {r.neededBy}
                        </span>
                      </p>
                    </div>
                    <span
                      className="shrink-0 rounded-full px-2.5 py-1 text-[9.5px] font-extrabold"
                      style={
                        r.status === "sourcing"
                          ? { background: "rgba(0,138,118,0.1)", color: "#008a76" }
                          : { background: "rgba(245,158,11,0.14)", color: "#d97706" }
                      }
                    >
                      {r.status === "sourcing" ? "در حال تأمین" : "در حال کشف"}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2 p-4">
                  {[
                    ["کمیت", `${r.quantity} ${r.unit}`],
                    ["ارزش", toman(r.valueEstimate)],
                    ["پروندهٔ باز", fa(open.length)],
                    ["توافق", fa(won.length)],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <p className="text-[9px] text-mist">{k}</p>
                      <p className="mt-0.5 truncate text-[11px] font-extrabold text-navy-deep">{v}</p>
                    </div>
                  ))}
                </div>

                <div className="px-4">
                  <Bar value={pct} tone="growth" />
                  <p className="mt-2 text-[9.5px] text-mist">
                    {fa(won.length + lost.length)} از {fa(rl.length)} پرونده نتیجه گرفته · مالک{" "}
                    {r.owner}
                  </p>
                </div>

                {r.mustHave.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 px-4 pt-3">
                    {r.mustHave.map((m) => (
                      <span
                        key={m}
                        className="inline-flex items-center gap-1 rounded-lg bg-[rgba(0,138,118,0.07)] px-2 py-1 text-[9.5px] font-bold text-[#008a76]"
                      >
                        <CheckCircle2 size={10} /> {m}
                      </span>
                    ))}
                  </div>
                )}

                {r.offerDetail && (
                  <p className="mx-4 mt-3 rounded-xl bg-surface/60 p-2.5 text-[10px] leading-5 text-mist">
                    <b className="text-navy">پیشنهاد تهاتری:</b> {r.offer} — {r.offerDetail}
                  </p>
                )}

                <div className="mt-4 flex items-center gap-2 border-t border-[rgba(0,45,74,0.07)] bg-ink-2/50 p-3.5">
                  <Btn
                    size="sm"
                    onClick={() => {
                      setActiveRequest(r.id);
                      onNavigate("discovery");
                    }}
                  >
                    <Radar size={13} /> تأمین‌کننده‌ها
                  </Btn>
                  <Btn
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setActiveRequest(r.id);
                      onNavigate("pipeline");
                    }}
                  >
                    پایپ‌لاین <ArrowLeft size={13} />
                  </Btn>
                  <span className="ms-auto text-[9.5px] font-bold text-mist">
                    {fa(r.matched)} کشف‌شده
                  </span>
                </div>
              </Card>
            </Reveal>
          );
        })}
      </div>
    </div>
  );
}
