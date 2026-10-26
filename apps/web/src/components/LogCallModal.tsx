import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PhoneCall } from "lucide-react";
import { OUTCOME_LABELS, type CallOutcome, type LogCallBody } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useApp } from "../lib/store";
import { CLOSING_OUTCOMES, FOLLOW_UP_OPTIONS, QUEUE_OUTCOMES, defaultFollowUp } from "../lib/outcomes";
import { Field, Modal } from "./ui";

/** بعد از ثبت تماس، همهٔ دادهٔ وابسته به تماس تازه می‌شود. */
export function useLogCall() {
  const qc = useQueryClient();
  const { toast } = useApp();
  return useMutation({
    mutationFn: (body: LogCallBody) => api<{ id: number; stage: string; nextFollowUpAt: string | null }>("/calls", { method: "POST", body }),
    onSuccess: () => {
      for (const key of [["calls"], ["suppliers"]]) qc.invalidateQueries({ queryKey: key });
      toast("تماس ثبت شد", "success");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ثبت تماس انجام نشد", "danger"),
  });
}

export interface LogCallTarget {
  leadId: string;
  title: string;
  contacts: { id: string; label: string }[];
}

/** فرم کامل ثبت تماس (از صفحهٔ تأمین‌کننده)؛ صف تماس برای سرعت دکمه‌های یک‌کلیکی دارد. */
export function LogCallModal({ target, onClose }: { target: LogCallTarget | null; onClose: () => void }) {
  return (
    <Modal open={!!target} onClose={onClose}>
      {target && <LogCallForm key={target.leadId} target={target} onClose={onClose} />}
    </Modal>
  );
}

function LogCallForm({ target, onClose }: { target: LogCallTarget; onClose: () => void }) {
  const log = useLogCall();
  const [outcome, setOutcome] = useState<CallOutcome>("talked");
  const [note, setNote] = useState("");
  const [contactId, setContactId] = useState<string>(target.contacts[0]?.id ?? "");
  const [follow, setFollow] = useState<"auto" | number | null>("auto");
  const closing = CLOSING_OUTCOMES[outcome];

  const submit = () => {
    const followUpDays = follow === "auto" ? defaultFollowUp(outcome) : follow;
    log.mutate({
      leadId: target.leadId, outcome, note: note.trim() || undefined, contactId: contactId || null,
      ...(followUpDays !== undefined ? { followUpDays } : {}),
      ...(closing ? { stage: "lost" as const, loseReason: closing } : {}),
    }, { onSuccess: onClose });
  };

  return (
    <div>
      <span className="grid size-12 place-items-center rounded-2xl bg-vio/10 text-vio"><PhoneCall size={22} /></span>
      <h3 className="mt-3 text-lg font-black text-navy-deep">ثبت تماس</h3>
      <p className="mt-1 text-[11.5px] font-bold text-mist">{target.title}</p>

      <div className="mt-5 space-y-4">
        <div className="flex flex-wrap gap-1.5">
          {QUEUE_OUTCOMES.map((o) => (
            <button key={o} type="button" onClick={() => setOutcome(o)}
              className={`rounded-full border px-3 py-1.5 text-[11px] font-extrabold transition ${outcome === o ? "border-vio bg-vio text-white" : "border-navy/12 bg-panel text-mist hover:text-navy"}`}>
              {OUTCOME_LABELS[o]}
            </button>
          ))}
        </div>
        {closing && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11px] font-bold text-rose-soft">با این نتیجه سرنخ بسته می‌شود (دلیل: {closing}).</p>}

        {target.contacts.length > 0 && (
          <Field label="با چه کسی صحبت شد؟">
            <select value={contactId} onChange={(e) => setContactId(e.target.value)} className="field">
              <option value="">—</option>
              {target.contacts.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </Field>
        )}
        <Field label="یادداشت" hint="اختیاری">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className="field resize-none text-[12px]"
            placeholder="مثلاً: گفت لیست را با مدیریت چک می‌کند و خبر می‌دهد" />
        </Field>
        {!closing && (
          <Field label="پیگیری بعدی">
            <select value={String(follow)} onChange={(e) => setFollow(e.target.value === "auto" ? "auto" : e.target.value === "null" ? null : Number(e.target.value))} className="field">
              {FOLLOW_UP_OPTIONS.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}
            </select>
          </Field>
        )}
      </div>

      <div className="mt-5 flex gap-2.5">
        <button onClick={submit} disabled={log.isPending} className="btn-triboon flex-1 justify-center py-2.5 text-[12.5px]">
          {log.isPending ? "در حال ثبت…" : "ثبت تماس"}
        </button>
        <button onClick={onClose} className="btn-ghost px-5 py-2.5 text-[12px]">انصراف</button>
      </div>
    </div>
  );
}
