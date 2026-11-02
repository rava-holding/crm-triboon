import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { STAGES, faNum, fmtShort, type RequestItemDto, type StageId } from "@triboon/shared";
import { api } from "../lib/api";
import { EmptyHint } from "./ui";

/** در نوار پیشرفت سه مرحلهٔ پایانی قرمزهای نزدیک دارند؛ «شکست» را خاکستری می‌کنیم تا با مذاکره اشتباه نشود. */
const barColor = (s: (typeof STAGES)[number]) => (s.id === "lost" ? "var(--color-mist)" : s.color);

/** پیشرفته‌ترین مرحلهٔ باز که حداقل یک سرنخ در آن است؛ اگر هیچ سرنخ بازی نیست، توافق/شکست. */
function frontStage(r: RequestItemDto): (typeof STAGES)[number] | null {
  const open = STAGES.filter((s) => s.id !== "lost");
  for (let i = open.length - 1; i >= 0; i--) if ((r.stages[open[i].id] ?? 0) > 0) return open[i];
  return (r.stages.lost ?? 0) > 0 ? STAGES.find((s) => s.id === "lost")! : null;
}

/** نمای «نیازها» در پایپ‌لاین: هر نیاز یک ردیف با نوار پیشرفت سرنخ‌هایش در مرحله‌ها. */
export function PipelineRequests({ ownerId, onPick }: { ownerId: string; onPick: (requestId: number) => void }) {
  const q = useQuery({
    queryKey: ["requests", "pipeline", ownerId],
    queryFn: () => api<RequestItemDto[]>(`/requests?status=active&limit=200${ownerId ? `&involving=${ownerId}` : ""}`),
  });
  const rows = q.data ?? [];

  return (
    <section className="glass overflow-hidden rounded-3xl">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-navy/8 px-4 py-3">
        <h3 className="text-[12.5px] font-black text-navy-deep">نیازهای در جریان <span className="text-mist">({faNum(rows.length)})</span></h3>
        <ul className="ms-auto flex flex-wrap items-center gap-3 text-[10px] font-bold text-mist" aria-label="راهنمای رنگ مرحله‌ها">
          {STAGES.map((s) => <li key={s.id} className="flex items-center gap-1"><span className="size-2 rounded-full" style={{ background: barColor(s) }} />{s.title}</li>)}
        </ul>
      </div>
      {q.isPending && <p className="py-10 text-center text-[12px] font-bold text-mist">در حال بارگذاری…</p>}
      {q.isError && <p className="py-10 text-center text-[12px] font-bold text-rose-soft">بارگذاری نیازها انجام نشد</p>}
      {q.data && rows.length === 0 && <EmptyHint icon={null} text="نیاز بازی برای نمایش نیست" />}
      <ul className="divide-y divide-navy/6">
        {rows.map((r) => {
          const front = frontStage(r);
          const total = r.leads.total;
          return (
            <li key={r.id}>
              <button onClick={() => onPick(r.id)} className="group grid w-full grid-cols-1 items-center gap-x-5 gap-y-2 px-4 py-3.5 text-start transition hover:bg-mint/[0.05] md:grid-cols-[minmax(0,1fr)_minmax(220px,1.1fr)_auto]">
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-[12.5px] font-black text-navy-deep">{r.title}</span>
                  </span>
                  <span className="mt-1 block truncate text-[10.5px] font-bold text-mist">
                    {[r.organization, r.assignee, r.estimatedValue ? fmtShort(r.estimatedValue) : null].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="min-w-0">
                  {total === 0 ? (
                    <span className="text-[10.5px] font-bold text-mist">هنوز تأمین‌کننده‌ای اضافه نشده</span>
                  ) : (
                    <>
                      <span className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface" role="img"
                        aria-label={STAGES.filter((s) => r.stages[s.id]).map((s) => `${s.title}: ${faNum(r.stages[s.id]!)}`).join("، ")}>
                        {STAGES.map((s) => {
                          const n = r.stages[s.id as StageId] ?? 0;
                          return n ? <span key={s.id} title={`${s.title}: ${faNum(n)}`} className="border-s border-panel first:border-s-0" style={{ width: `${(n / total) * 100}%`, background: barColor(s) }} /> : null;
                        })}
                      </span>
                      <span className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] font-bold text-mist">
                        {STAGES.filter((s) => r.stages[s.id]).map((s) => (
                          <span key={s.id} className="flex items-center gap-1"><span className="size-1.5 rounded-full" style={{ background: barColor(s) }} />{s.title} <b className="tabular-nums text-navy">{faNum(r.stages[s.id]!)}</b></span>
                        ))}
                      </span>
                    </>
                  )}
                </span>
                <span className="flex items-center gap-2 justify-self-end">
                  {front && <span className="rounded-full px-2.5 py-1 text-[10px] font-black" style={{ background: front.soft, color: front.color }}>{front.title}</span>}
                  <ChevronLeft size={15} className="text-mist transition group-hover:-translate-x-0.5 group-hover:text-navy" />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
