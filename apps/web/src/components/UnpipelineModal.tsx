import { useEffect, useState } from "react";
import { Ban, Loader2, LogOut, Undo2 } from "lucide-react";
import { faNum, fmtFollowUp, stageById } from "@triboon/shared";
import { api, ApiError } from "../lib/api";
import { Modal } from "./ui";

type Tier = "simple" | "warning" | "forbidden";

export type DiscoveryTarget = { candidateId: number; requestId: number };
type Preview = {
  discovery: DiscoveryTarget | null;
  tier: Tier;
  version: string;
  supplierName: string;
  supplierDomain: string | null;
  stage: string;
  stageTitle: string;
  ownerName: string | null;
  counts: Partial<Record<"contacts" | "calls" | "notes" | "messages" | "threads" | "meetingsHeld", number>>;
  nextFollowUpAt: string | null;
  blockers: { code: string; message: string; hint?: string }[];
  effects: string[];
  reasonRequired: boolean;
};

const COUNT_LABELS: Record<keyof Preview["counts"], string> = {
  contacts: "مخاطب",
  calls: "تماس",
  notes: "یادداشت",
  messages: "پیام",
  threads: "گفت‌وگو",
  meetingsHeld: "جلسهٔ برگزارشده",
};

function StatGrid({ p }: { p: Preview }) {
  const rows: { label: string; value: string }[] = [
    { label: "تأمین‌کننده", value: p.supplierDomain && p.supplierDomain !== p.supplierName ? `${p.supplierName} · ${p.supplierDomain}` : p.supplierName },
    { label: "مرحلهٔ فروش", value: p.stageTitle || stageById(p.stage).title },
  ];
  if (p.ownerName) rows.push({ label: "مسئول سرنخ", value: p.ownerName });
  for (const [k, v] of Object.entries(p.counts) as [keyof Preview["counts"], number][]) {
    if (v > 0) rows.push({ label: COUNT_LABELS[k], value: faNum(v) });
  }
  if (p.nextFollowUpAt) rows.push({ label: "پیگیری برنامه‌ریزی‌شده", value: fmtFollowUp(new Date(p.nextFollowUpAt)) ?? p.nextFollowUpAt });
  return (
    <dl className="grid gap-2 rounded-xl bg-surface/80 p-3 text-[11.5px]">
      {rows.map((r) => (
        <div key={r.label} className="flex justify-between gap-3">
          <dt className="font-bold text-mist">{r.label}</dt>
          <dd className="min-w-0 break-words text-end font-black text-navy-deep" dir={r.label === "تأمین‌کننده" && p.supplierDomain ? "ltr" : undefined}>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function UnpipelineModal({
  leadId, open, onClose, onDone,
}: { leadId: string | null; open: boolean; onClose: () => void; onDone: (target: DiscoveryTarget | null) => void }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !leadId) {
      setPreview(null);
      setReason("");
      setErr(null);
      return;
    }
    let cancelled = false;
    setPreview(null);
    setReason("");
    setLoading(true);
    setErr(null);
    api<Preview>(`/leads/${leadId}/unpipeline-preview`)
      .then((p) => { if (!cancelled) setPreview(p); })
      .catch((e) => { if (!cancelled) setErr(e instanceof ApiError ? e.message : "بارگذاری نشد"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [open, leadId]);

  const submit = async () => {
    if (busy || !leadId || !preview || preview.tier === "forbidden") return;
    if (preview.reasonRequired && reason.trim().length < 3) return;
    setBusy(true);
    try {
      await api(`/leads/${leadId}/unpipeline`, {
        method: "POST",
        body: { version: preview.version, ...(preview.reasonRequired ? { reason: reason.trim() } : {}) },
      });
      onDone(preview.discovery);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "انجام نشد");
    } finally {
      setBusy(false);
    }
  };

  const tier = preview?.tier;
  return (
    <Modal label={preview?.discovery ? "بازگرداندن به کشف" : "خروج از پایپ‌لاین"} open={open} onClose={() => { if (!busy) onClose(); }}>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="space-y-4 pt-1">
        {loading && (
          <p className="flex items-center gap-2 text-[12px] font-bold text-mist"><Loader2 size={16} className="animate-spin" /> در حال آماده‌سازی…</p>
        )}
        {err && <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">{err}</p>}
        {preview && tier === "forbidden" && (
          <>
            <span className="grid size-11 place-items-center rounded-2xl bg-rose-soft/10 text-rose-deep"><Ban size={20} /></span>
            <h3 className="text-[17px] font-black text-navy-deep">خروج از پایپ‌لاین ممکن نیست</h3>
            <StatGrid p={preview} />
            <ul className="space-y-2 text-[12px] font-bold leading-6 text-navy/85">
              {preview.blockers.map((b) => (
                <li key={b.code} className="rounded-xl border border-rose-soft/25 bg-rose-soft/[0.05] px-3 py-2">
                  <span className="block text-rose-deep">{b.message}</span>
                  {b.hint && <span className="mt-1 block text-[11px] text-mist">{b.hint}</span>}
                </li>
              ))}
            </ul>
            <button type="button" onClick={onClose} className="btn-triboon w-full justify-center py-2.5 text-[12.5px]">متوجه شدم</button>
          </>
        )}
        {preview && tier !== "forbidden" && (
          <>
            <div className="flex items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-growth/10 text-growth-deep">
                {preview.discovery ? <Undo2 size={20} /> : <LogOut size={20} />}
              </span>
              <div>
                <h3 className="text-[17px] font-black text-navy-deep">{preview.discovery ? "بازگرداندن به کشف" : "خروج از پایپ‌لاین"}</h3>
                <p className="text-xs font-bold leading-6 text-mist">{preview.discovery ? "کارت همین نیاز با گزارش‌های سئو و تحقیق قبلی باز می‌شود." : "سرنخ بایگانی می‌شود و سابقهٔ آن می‌ماند."}</p>
              </div>
            </div>
            <StatGrid p={preview} />
            <ul className="list-disc space-y-1 ps-4 text-[11.5px] font-bold leading-6 text-mist">
              {preview.effects.map((t) => <li key={t}>{t}</li>)}
            </ul>
            {preview.reasonRequired && (
              <label className="block">
                <span className="mb-1.5 block text-[11.5px] font-extrabold text-navy">{preview.discovery ? "دلیل بازگشت" : "دلیل خروج"} <span className="text-rose-deep">*</span></span>
                <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} className="field resize-none text-[12.5px]" placeholder="مثلاً تأمین‌کننده فعلاً اولویت نیاز نیست" />
              </label>
            )}
            <div className="flex gap-2.5">
              <button type="submit" disabled={busy || (preview.reasonRequired && reason.trim().length < 3)}
                className="flex flex-1 items-center justify-center gap-2 rounded-full bg-teal-700 hover:bg-teal-800 py-2.5 text-[12.5px] font-extrabold text-white disabled:opacity-50">
                {busy ? <Loader2 size={15} className="animate-spin" /> : preview.discovery ? <Undo2 size={15} /> : <LogOut size={15} />}
                {preview.discovery ? "بازگرداندن به کشف" : "خروج از پایپ‌لاین"}
              </button>
              <button type="button" disabled={busy} onClick={onClose} className="btn-ghost px-5 py-2.5 text-[12.5px]">انصراف</button>
            </div>
          </>
        )}
      </form>
    </Modal>
  );
}