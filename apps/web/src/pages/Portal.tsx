import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import { Printer, Send } from "lucide-react";
import { fmtDateFull, type AccountSummaryDto, type CommentDto, type EntryDto, type FacilityDto } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { GuestScope } from "../lib/auth";
import { EntriesList, FacilityCard, SummaryCards, jd } from "../components/AccountParts";
import { Field, Modal, ThemeToggle, TriboonLockup } from "../components/ui";

interface PortalData { supplier: { name: string }; expiresAt: string | null; summary: AccountSummaryDto; facilities: FacilityDto[]; entries: EntryDto[]; comments: CommentDto[] }

/** صفحهٔ عمومی حساب فی‌مابین برای طرف‌حساب؛ بدون ورود و فقط با لینک اشتراک. */
export default function PortalPage() {
  const { token } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["portal", token], queryFn: () => api<PortalData>(`/portal/${token}`), retry: false });
  const [dispute, setDispute] = useState<EntryDto | null>(null);
  const [note, setNote] = useState("");
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    document.title = "حساب فی‌مابین — تریبون";
    const m = document.createElement("meta");
    m.name = "robots"; m.content = "noindex,nofollow";
    document.head.appendChild(m);
    return () => { m.remove(); };
  }, []);
  const say = (t: string) => { setToast(t); setTimeout(() => setToast(null), 3500); };
  const refresh = () => qc.invalidateQueries({ queryKey: ["portal", token] });

  const ack = async (e: EntryDto, state: "confirmed" | "disputed", why?: string) => {
    setErr(null);
    try {
      await api(`/portal/${token}/entries/${e.id}/ack`, { method: "POST", body: { state, note: why, name: name.trim() || undefined } });
      say(state === "confirmed" ? "تأیید شد؛ ممنون" : "اعتراض شما ثبت شد و بررسی می‌شود");
      setDispute(null); setNote(""); refresh();
    } catch (x) { setErr(x instanceof ApiError ? x.message : "ثبت نشد"); }
  };
  const send = async () => {
    setErr(null);
    try { await api(`/portal/${token}/comments`, { method: "POST", body: { body: msg.trim(), name: name.trim() || undefined } }); setMsg(""); say("پیام شما ارسال شد"); refresh(); }
    catch (x) { setErr(x instanceof ApiError ? x.message : "ارسال نشد"); }
  };

  return (
    <GuestScope>
      <div className="min-h-dvh">
        <header className="border-b border-navy/8 bg-panel/80 backdrop-blur-xl print:hidden">
          <div className="mx-auto flex max-w-[1100px] items-center gap-3 px-4 py-3"><TriboonLockup /><span className="ms-auto flex items-center gap-2"><button onClick={() => window.print()} className="btn-ghost px-3.5 py-2 text-[12px]"><Printer size={14} /> چاپ</button><ThemeToggle /></span></div>
        </header>
        <main className="mx-auto max-w-[1100px] space-y-5 px-4 py-6">
          {q.isPending && <p className="py-16 text-center text-[12px] font-bold text-mist">در حال بارگذاری…</p>}
          {q.isError && (
            <div className="glass mx-auto max-w-md rounded-3xl p-8 text-center">
              <h1 className="text-[17px] font-black text-navy-deep">این لینک معتبر نیست</h1>
              <p className="mt-2 text-[12.5px] font-bold leading-7 text-mist">لینک منقضی یا باطل شده است. لطفاً از تریبون لینک تازه بخواهید.</p>
            </div>
          )}
          {q.data && (
            <>
              <section className="glass rounded-3xl p-5">
                <p className="text-[11px] font-black text-mist">حساب فی‌مابین با تریبون</p>
                <h1 className="mt-1 text-2xl font-black text-navy-deep">{q.data.supplier.name}</h1>
                <p className="mt-1 text-[11.5px] font-bold text-mist">وضعیت تا {fmtDateFull(new Date())}{q.data.expiresAt ? ` · این لینک تا ${jd(q.data.expiresAt)} معتبر است` : ""}</p>
              </section>
              <SummaryCards s={q.data.summary} portal />
              <section className="space-y-3">
                <h2 className="text-[14px] font-black text-navy-deep">تعهدها</h2>
                <div className="grid gap-4 lg:grid-cols-2">{q.data.facilities.filter((f) => f.status !== "cancelled").map((f) => <FacilityCard key={f.id} f={f} portal />)}</div>
              </section>
              <section className="glass rounded-3xl p-4 sm:p-5">
                <h2 className="mb-2 text-[14px] font-black text-navy-deep">ریز حساب</h2>
                <p className="mb-2 text-[11px] font-bold text-mist print:hidden">اگر ردیفی درست است «تأیید» و اگر مغایرتی دارد «اعتراض» را بزنید.</p>
                <EntriesList entries={q.data.entries} portal onAck={(e, s) => (s === "confirmed" ? void ack(e, "confirmed") : setDispute(e))} />
              </section>
              <section className="glass space-y-3 rounded-3xl p-4 sm:p-5 print:hidden">
                <h2 className="text-[14px] font-black text-navy-deep">پیام به تریبون</h2>
                <div className="grid gap-3 sm:grid-cols-[200px_1fr_auto]">
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="نام شما (اختیاری)" className="field text-[12.5px]" />
                  <input value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="مثلاً: لطفاً ردیف مهر را بررسی کنید" className="field text-[12.5px]" />
                  <button onClick={() => void send()} disabled={msg.trim().length < 2} className="btn-triboon px-5 text-[12px] disabled:opacity-50"><Send size={14} /> ارسال</button>
                </div>
                {q.data.comments.length > 0 && (
                  <ul className="space-y-2">{q.data.comments.map((c) => (
                    <li key={c.id} className={`rounded-2xl p-3 ${c.author === "counterparty" ? "bg-surface/60" : "bg-mint/[0.07]"}`}>
                      <div className="text-[11px] font-extrabold text-navy">{c.author === "counterparty" ? c.authorName : "تریبون"}</div>
                      <p className="mt-1 whitespace-pre-wrap text-[12.5px] font-bold leading-6 text-navy-deep">{c.body}</p>
                    </li>))}</ul>
                )}
              </section>
            </>
          )}
          {err && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-center text-[12px] font-bold text-rose-soft">{err}</p>}
        </main>
        {toast && <div role="status" className="fixed bottom-6 left-1/2 -translate-x-1/2 rounded-full bg-navy-deep px-5 py-2.5 text-[12.5px] font-extrabold text-white shadow-xl">{toast}</div>}
        <Modal open={!!dispute} onClose={() => setDispute(null)}>
          {dispute && (
            <form onSubmit={(e) => { e.preventDefault(); void ack(dispute, "disputed", note.trim()); }} className="space-y-4 pt-2">
              <h3 className="text-[16px] font-black text-navy-deep">اعتراض به این ردیف</h3>
              <p className="text-[12px] font-bold text-navy/80">{dispute.description || "ردیف حساب"} · {jd(dispute.occurredOn)}</p>
              <Field label="چه مشکلی دارد؟"><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className="field resize-y text-[12.5px]" autoFocus placeholder="مثلاً: مبلغ یا تعداد درست نیست" /></Field>
              <button disabled={note.trim().length < 3} className="btn-triboon w-full justify-center py-3 text-[13px] disabled:opacity-50">ثبت اعتراض</button>
            </form>
          )}
        </Modal>
      </div>
    </GuestScope>
  );
}
