import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowRight, GitMerge, PhoneCall, Radar, UserRound } from "lucide-react";
import {
  REQUEST_STATUSES, REQUEST_STATUS_LABELS, STAGES, faNum, fmtDate, fmtShort, fmtTime, relDay, stageById,
  type RequestDetailDto, type RequestStatus, type TimelineItemDto,
} from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { assigneeSelectOptions, useAssignees } from "../lib/assignees";
import { useCan } from "../lib/auth";
import { useApp } from "../lib/store";
import { Avatar, Chip, colorFor, EmptyHint, Select } from "../components/ui";
import { RequestDetailsCard } from "../components/RequestDetailsCard";

const STATUS_TONE: Record<RequestStatus, string> = { open: "sky", in_progress: "gold", done: "growth", cancelled: "rose" };

/** صفحهٔ پیگیری یک نیاز: مسئول و وضعیت، سرنخ‌ها و تاریخچهٔ کامل. */
export default function RequestDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast, setOpenLead } = useApp();
  const can = useCan();
  const ops = can("pipeline.work");
  const canAssign = can("requests.assign");
  const assignees = useAssignees();

  const q = useQuery({ queryKey: ["requests", "detail", id], queryFn: () => api<RequestDetailDto>(`/requests/${id}`), retry: false });
  const timeline = useQuery({ queryKey: ["requests", "timeline", id], queryFn: () => api<TimelineItemDto[]>(`/requests/${id}/timeline`), enabled: ops });
  const refresh = () => { for (const k of ["requests", "leads", "dashboard"]) qc.invalidateQueries({ queryKey: [k] }); };
  const onError = (e: unknown) => toast(e instanceof ApiError ? e.message : "انجام نشد", "danger");

  const assign = useMutation({
    mutationFn: (v: { assigneeId: string; cascadeLeads: boolean }) => api<{ leadsMoved: number }>(`/requests/${id}/assign`, { method: "POST", body: v }),
    onSuccess: (r) => { refresh(); toast(r.leadsMoved ? `مسئول عوض شد؛ ${faNum(r.leadsMoved)} سرنخ هم منتقل شد` : "مسئول نیاز عوض شد", "success"); }, onError,
  });
  const setStatus = useMutation({ mutationFn: (status: string) => api(`/requests/${id}`, { method: "PATCH", body: { status } }), onSuccess: refresh, onError });
  const moveLead = useMutation({
    mutationFn: (v: { leadId: string; ownerId: string }) => api(`/leads/${v.leadId}`, { method: "PATCH", body: { ownerId: v.ownerId } }),
    onSuccess: refresh, onError,
  });

  const funnel = useMemo(() => {
    const cards = q.data?.leadCards ?? [];
    return STAGES.map((s) => ({ stage: s, n: cards.filter((c) => c.stage === s.id).length }));
  }, [q.data]);

  if (q.isPending) return <p className="py-10 text-center text-[12px] font-bold text-mist">در حال بارگذاری…</p>;
  if (q.isError || !q.data) {
    return (
      <div className="py-10 text-center">
        <p className="text-[12px] font-bold text-rose-soft">{(q.error as Error)?.message ?? "پیدا نشد"}</p>
        <button onClick={() => navigate("/request")} className="btn-ghost mt-4 px-4 py-2 text-[12px]">بازگشت</button>
      </div>
    );
  }
  const r = q.data;
  const cards = r.leadCards ?? [];

  return (
    <div className="space-y-5">
      <button onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/request"))} className="flex items-center gap-1.5 text-[11.5px] font-extrabold text-mist hover:text-navy">
        <ArrowRight size={14} /> بازگشت
      </button>

      <section className="glass rounded-3xl p-5">
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="ltr rounded-lg bg-vio/8 px-2 py-1 text-[10px] font-black text-vio">{r.code}</span>
              <Chip tone={STATUS_TONE[r.status]}>{REQUEST_STATUS_LABELS[r.status]}</Chip>
            </div>
            <h2 className="mt-2 text-xl font-black text-navy-deep">{r.title}</h2>
            <p className="mt-1 text-[11.5px] font-bold text-mist">
              {[r.organization, r.product, r.category, r.quantity, r.estimatedValue ? fmtShort(r.estimatedValue) : null, `ثبت ${fmtDate(new Date(r.createdAt))}`].filter(Boolean).join(" · ")}
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <div className="mb-1 text-[10px] font-black text-mist">مسئول</div>
              {canAssign ? (
                <Select pill value={r.assigneeId ?? ""} placeholder="بدون مسئول" ariaLabel="مسئول"
                  onChange={(v) => v && assign.mutate({ assigneeId: v, cascadeLeads: window.confirm("سرنخ‌های باز این نیاز هم به مسئول جدید منتقل شوند؟") })}
                  options={assigneeSelectOptions(assignees.data, { id: r.assigneeId, name: r.assignee }, "بدون مسئول")} />
              ) : r.assignee ? (
                <span className="flex items-center gap-2 text-[12.5px] font-extrabold text-navy-deep"><Avatar name={r.assignee} color={colorFor(r.assignee)} size={24} /> {r.assignee}</span>
              ) : <Chip tone="mist">بدون مسئول</Chip>}
            </div>
            {canAssign && (
              <div>
                <div className="mb-1 text-[10px] font-black text-mist">وضعیت</div>
                <Select pill value={r.status} ariaLabel="وضعیت" onChange={(v) => setStatus.mutate(v)} options={REQUEST_STATUSES.map((s) => ({ value: s, label: REQUEST_STATUS_LABELS[s] }))} />
              </div>
            )}
            {ops && <Link to={`/discovery?request=${r.id}`} className="btn-ghost px-4 py-2 text-[12px]"><Radar size={14} className="text-mint" /> کشف تأمین‌کننده</Link>}
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
          {(ops ? funnel : []).map(({ stage, n }) => (
            <div key={stage.id} className="rounded-2xl border border-navy/8 p-3 text-center" style={{ background: stage.soft }}>
              <div className="text-[18px] font-black tabular-nums" style={{ color: stage.color }}>{faNum(n)}</div>
              <div className="text-[10px] font-extrabold text-navy/80">{stage.title}</div>
            </div>
          ))}
          {!ops && (
            <>
              <Stat label="کل سرنخ‌ها" n={r.leads.total} /><Stat label="در جریان" n={r.leads.active} /><Stat label="توافق" n={r.leads.won} /><Stat label="شکست" n={r.leads.lost} />
            </>
          )}
        </div>
      </section>

      <RequestDetailsCard key={`${r.id}-${r.title}-${r.productId}-${r.attachments.length}`} r={r} />

      {ops && (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <section className="glass rounded-3xl p-5">
            <h3 className="mb-3 text-[14px] font-black text-navy-deep">سرنخ‌ها <Chip tone="mist">{faNum(cards.length)}</Chip></h3>
            {cards.length === 0 && <EmptyHint icon={<Radar size={20} />} text="هنوز تأمین‌کننده‌ای به این نیاز اضافه نشده" />}
            <div className="space-y-2">
              {cards.map((l) => {
                const st = stageById(l.stage);
                return (
                  <div key={l.id} className="light-inset flex flex-wrap items-center gap-2.5 rounded-2xl p-3">
                    <button onClick={() => setOpenLead(l.id)} className="min-w-0 flex-1 text-start">
                      <div className="truncate text-[12.5px] font-extrabold text-navy-deep" dir="ltr">{l.supplierName}</div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] font-bold text-mist">
                        <PhoneCall size={10} /> {faNum(l.calls)} تماس{l.lastCallAt && ` · آخرین ${relDay(new Date(l.lastCallAt))}`}
                        {l.nextFollowUpAt && ` · پیگیری ${relDay(new Date(l.nextFollowUpAt))}`}
                      </div>
                    </button>
                    <span className="rounded-full px-2 py-1 text-[10px] font-black" style={{ background: st.soft, color: st.color }}>{st.title}</span>
                    {canAssign ? (
                      <Select pill value={l.ownerId ?? ""} ariaLabel="مسئول سرنخ" placeholder="بدون مسئول"
                        onChange={(v) => v && moveLead.mutate({ leadId: l.id, ownerId: v })}
                        options={assigneeSelectOptions(assignees.data, { id: l.ownerId, name: l.owner }, "بدون مسئول")} />
                    ) : l.owner ? <Chip tone="vio"><UserRound size={10} /> {l.owner}</Chip> : null}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="glass rounded-3xl p-5">
            <h3 className="mb-3 flex items-center gap-1.5 text-[14px] font-black text-navy-deep"><GitMerge size={14} className="text-mint" /> تاریخچه</h3>
            {timeline.data?.length === 0 && <p className="text-[11.5px] font-bold text-mist">رویدادی ثبت نشده</p>}
            <ol className="relative max-h-[560px] space-y-3 overflow-y-auto before:absolute before:inset-y-1 before:right-[7px] before:w-px before:bg-navy/10">
              {timeline.data?.map((t, i) => (
                <li key={i} className="relative pr-6">
                  <span className={`absolute right-0 top-1 size-[15px] rounded-full border bg-panel ${t.kind === "call" ? "border-vio/40" : "border-mint/40"}`} />
                  <p className="text-[11.5px] font-bold leading-5 text-navy" dir="auto">{t.supplier && <b className="text-navy-deep" dir="ltr">{t.supplier} — </b>}{t.text}</p>
                  <p className="mt-0.5 text-[9.5px] font-bold text-mist/70">{fmtDate(new Date(t.at))} · {fmtTime(new Date(t.at))}{t.by ? ` · ${t.by}` : ""}{t.via === "mcp" ? " · از طریق MCP" : ""}</p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </div>
  );
}

function Stat({ label, n }: { label: string; n: number }) {
  return (
    <div className="light-inset rounded-2xl p-3 text-center">
      <div className="text-[18px] font-black tabular-nums text-navy-deep">{faNum(n)}</div>
      <div className="text-[10px] font-extrabold text-navy/80">{label}</div>
    </div>
  );
}
