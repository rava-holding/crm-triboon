import { useState } from "react";
import { useDraftText } from "../lib/draft";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PhoneCall, UserPlus } from "lucide-react";
import { OUTCOME_LABELS, formatContactPickerLabel, toEnDigits, type CallOutcome, type LogCallBody } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { useApp } from "../lib/store";
import { CLOSING_OUTCOMES, QUEUE_OUTCOMES, defaultFollowUp } from "../lib/outcomes";
import { Combobox, Field, Modal, Select } from "./ui";
import { FollowUpPicker } from "./FollowUpPicker";
import { AUTO, followBody, type FollowUp } from "../lib/followup";

/** بعد از ثبت تماس، همهٔ دادهٔ وابسته به تماس تازه می‌شود. */
export function useLogCall() {
  const qc = useQueryClient();
  const { toast } = useApp();
  return useMutation({
    mutationFn: (body: LogCallBody) => api<{ id: number; stage: string; nextFollowUpAt: string | null }>("/calls", { method: "POST", body }),
    onSuccess: (_d, vars) => {
      for (const key of [["calls"], ["suppliers"], ["leads"], ["dashboard"], ["requests"], ["discovery"], ["leads", "timeline", vars.leadId]]) qc.invalidateQueries({ queryKey: key });
      window.dispatchEvent(new CustomEvent("triboon-timeline-bump", { detail: { leadId: vars.leadId } }));
      toast("تماس ثبت شد", "success");
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ثبت تماس انجام نشد", "danger"),
  });
}

export interface LogCallTarget {
  leadId: string;
  /** برای افزودن مخاطب تازه در همین فرم */
  supplierId?: string;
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
  const [note, setNote, clearNote] = useDraftText(`call-note:${target.leadId}`);
  const qc = useQueryClient();
  const { toast } = useApp();
  const [contacts, setContacts] = useState(target.contacts);
  const [contactId, setContactId] = useState<string>(target.contacts[0]?.id ?? "");
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const canAdd = !!target.supplierId;

  /** مخاطب تازه را به تأمین‌کننده اضافه و همین‌جا انتخاب می‌کند. */
  const addContact = async (name: string | null, phone: string | null) => {
    const r = await api<{ id: string; name: string | null; role: string | null; attnName: string | null; phone: string | null; phoneDisplay: string | null; phoneExtension: string | null; existing: boolean }>(`/suppliers/${target.supplierId}/contacts`, { method: "POST", body: { name, phone, leadId: target.leadId } });
    const label = formatContactPickerLabel(r);
    setContacts((c) => (c.some((x) => x.id === r.id) ? c : [...c, { id: r.id, label }]));
    setContactId(r.id);
    for (const k of [["suppliers"], ["leads"]]) qc.invalidateQueries({ queryKey: k });
    toast(r.existing ? "این شماره از قبل بود؛ همان انتخاب شد" : "مخاطب تازه اضافه شد", r.existing ? "info" : "success");
    return { value: r.id, label };
  };
  /** متنی که در جست‌وجو تایپ شده: اگر شبیه شماره باشد شماره، وگرنه نام. */
  const createFromText = (text: string) => {
    const digits = toEnDigits(text).replace(/\D/g, "");
    return digits.length >= 7 && digits.length >= text.replace(/\s/g, "").length - 2 ? addContact(null, text) : addContact(text.trim(), null);
  };
  const [follow, setFollow] = useState<FollowUp>(AUTO);
  const closing = CLOSING_OUTCOMES[outcome];

  const submit = () => {
    log.mutate({
      leadId: target.leadId, outcome, note: note.trim() || undefined, contactId: contactId || null,
      ...followBody(follow, defaultFollowUp(outcome)),
      ...(closing ? { stage: "lost" as const, loseReason: closing } : {}),
    }, { onSuccess: () => { clearNote(); onClose(); } });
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
              className={`rounded-full border px-3 py-1.5 text-[11px] font-extrabold transition ${outcome === o ? "border-vio bg-vio text-ink" : "border-navy/12 bg-panel text-mist hover:text-navy"}`}>
              {OUTCOME_LABELS[o]}
            </button>
          ))}
        </div>
        {closing && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11px] font-bold text-rose-deep">با این نتیجه سرنخ بسته می‌شود (دلیل: {closing}).</p>}

        <Field label="با چه کسی صحبت شد؟" hint={canAdd ? "اگر شخص تازه‌ای بود، نامش یا شمارهٔ او را تایپ کنید و اضافه‌اش کنید" : undefined}>
          {canAdd ? (
            <Combobox value={contactId} onChange={setContactId} placeholder="جست‌وجو یا افزودن مخاطب" emptyLabel="— مشخص نشده —" createNoun="مخاطب" ariaLabel="مخاطب"
              options={contacts.map((c) => ({ value: c.id, label: c.label }))} onCreate={createFromText} />
          ) : contacts.length > 0 ? (
            <Select value={contactId} onChange={setContactId} placeholder="—" options={[{ value: "", label: "—" }, ...contacts.map((c) => ({ value: String(c.id), label: c.label }))]} />
          ) : <p className="text-[11.5px] font-bold text-mist">مخاطبی ثبت نشده.</p>}
          {canAdd && !adding && <button type="button" onClick={() => setAdding(true)} className="mt-2 flex items-center gap-1.5 text-[11.5px] font-extrabold text-vio hover:underline"><UserPlus size={13} /> افزودن مخاطب با نام و شماره</button>}
          {canAdd && adding && (
            <div className="mt-2 grid gap-2 rounded-2xl border border-vio/25 bg-vio/[0.05] p-3 sm:grid-cols-[1fr_1fr_auto]">
              <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="نام (مثلاً: آقای رضایی)" className="field text-[12.5px]" aria-label="نام مخاطب" autoFocus />
              <input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} dir="ltr" inputMode="tel" placeholder="۰۹۱۲…" className="field text-left text-[12.5px]" aria-label="شمارهٔ مخاطب" />
              <button type="button" disabled={!newName.trim() || !newPhone.trim()} className="btn-triboon px-4 text-[12px] disabled:opacity-50"
                onClick={() => void addContact(newName.trim() || null, newPhone.trim() || null).then(() => { setAdding(false); setNewName(""); setNewPhone(""); }).catch((e) => toast(e instanceof ApiError ? e.message : "اضافه نشد", "danger"))}>افزودن</button>
            </div>
          )}
        </Field>
        <Field label="یادداشت" hint="اختیاری">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className="field resize-none text-[12px]"
            placeholder="مثلاً: گفت لیست را با مدیریت چک می‌کند و خبر می‌دهد" />
        </Field>
        {!closing && <FollowUpPicker value={follow} onChange={setFollow} autoLabel={outcome === "no_answer" || outcome === "unreachable" ? "پیش‌فرض (بی‌پاسخ: ۲ روز)" : "پیش‌فرض (۳ روز)"} />}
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

/* ---------- ثبت پیام یا یادداشت (غیر از تماس) ---------- */
const CHANNELS = [["whatsapp", "واتساپ"], ["telegram", "تلگرام"], ["sms", "پیامک"], ["email", "ایمیل"], ["other", "سایر"]] as const;

export function NoteModal({ target, onClose }: { target: LogCallTarget | null; onClose: () => void }) {
  return <Modal open={!!target} onClose={onClose}>{target && <NoteForm key={target.leadId} target={target} onClose={onClose} />}</Modal>;
}

function NoteForm({ target, onClose }: { target: LogCallTarget; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [kind, setKind] = useState<"message" | "note">("message");
  const [channel, setChannel] = useState<string>("whatsapp");
  const [direction, setDirection] = useState<"out" | "in">("out");
  const [body, setBody, clearBody] = useDraftText(`lead-note:${target.leadId}`);
  const [contactId, setContactId] = useState(target.contacts[0]?.id ?? "");
  const [follow, setFollow] = useState<FollowUp>(AUTO);
  const save = useMutation({
    mutationFn: () => api(`/leads/${target.leadId}/notes`, { method: "POST", body: {
      kind, body: body.trim(), contactId: contactId || null,
      ...(kind === "message" ? { channel, direction } : {}), ...(follow.k === "days" || follow.k === "at" ? followBody(follow) : {}),
    } }),
    onSuccess: () => {
      for (const k of [["leads"], ["calls"], ["dashboard"], ["requests"], ["discovery"], ["leads", "timeline", target.leadId]]) qc.invalidateQueries({ queryKey: k });
      toast(kind === "message" ? "پیام ثبت شد" : "یادداشت ثبت شد", "success"); clearBody(); onClose();
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : "ثبت نشد", "danger"),
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-4 pt-2">
      <div>
        <h3 className="text-[17px] font-black text-navy-deep">پیام یا یادداشت</h3>
        <p className="mt-1 text-[11.5px] font-bold text-mist">{target.title}</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {([["message", "پیام (مکاتبه)"], ["note", "یادداشت داخلی"]] as const).map(([k, l]) => (
          <button type="button" key={k} onClick={() => setKind(k)} aria-pressed={kind === k}
            className={`rounded-2xl border p-3 text-[12.5px] font-extrabold transition ${kind === k ? "border-vio bg-vio/[0.07] text-navy-deep" : "border-navy/12 text-mist"}`}>{l}</button>
        ))}
      </div>
      {kind === "message" && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {CHANNELS.map(([k, l]) => <button type="button" key={k} onClick={() => setChannel(k)} aria-pressed={channel === k} className={`rounded-full border px-3 py-1.5 text-[11.5px] font-extrabold ${channel === k ? "border-vio bg-vio text-ink" : "border-navy/12 text-mist hover:text-navy"}`}>{l}</button>)}
          </div>
          <div className="flex gap-1.5">
            {([["out", "ما فرستادیم"], ["in", "آن‌ها پیام دادند"]] as const).map(([k, l]) => <button type="button" key={k} onClick={() => setDirection(k)} aria-pressed={direction === k} className={`rounded-full border px-3 py-1.5 text-[11.5px] font-extrabold ${direction === k ? "border-mint bg-mint text-white" : "border-navy/12 text-mist hover:text-navy"}`}>{l}</button>)}
          </div>
        </>
      )}
      <Field label={kind === "message" ? "متن پیام یا خلاصهٔ آن" : "یادداشت"}>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} maxLength={1500} autoFocus className="field resize-none text-[12.5px]"
          placeholder={kind === "message" ? "مثلاً: لیست قیمت را فرستادم؛ گفتند تا فردا جواب می‌دهند" : "مثلاً: مدیرشان تا هفتهٔ بعد مسافرت است"} />
      </Field>
      {target.contacts.length > 0 && kind === "message" && (
        <Field label="با چه کسی؟" hint="اختیاری">
          <Select value={contactId} onChange={setContactId} placeholder="—" options={[{ value: "", label: "— مشخص نشده —" }, ...target.contacts.map((c) => ({ value: c.id, label: c.label }))]} />
        </Field>
      )}
      <FollowUpPicker value={follow} onChange={setFollow} allowAuto autoLabel="بدون تغییر" />
      <div className="flex gap-2.5">
        <button disabled={save.isPending || !body.trim()} className="btn-triboon flex-1 justify-center py-3 text-[13px] disabled:opacity-50">{save.isPending ? "در حال ثبت…" : "ثبت"}</button>
        <button type="button" onClick={onClose} className="btn-ghost px-5 py-3 text-[12.5px]">انصراف</button>
      </div>
    </form>
  );
}
