import { useState } from "react";
import { Check, Clock3, RefreshCw } from "lucide-react";
import { faNum, offpageAuthorityProvidersNeedingRetry, liveOffpageProgress, offpageProviderProgress, offpageScanEffectiveStatus, offpageSummary } from "@triboon/shared";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useApp } from "../lib/store";
import { useConfirm } from "./ConfirmDialog";
import type { WebState } from "./Discovery";

type Card = WebState["candidates"][number];
export type ScanFilter = "pending" | "issues" | null;
export function scanCards(data?: WebState) {
  return [...data?.candidates ?? [], ...data?.saved ?? [], ...data?.added.flatMap(a => a.web ? [a.web] : []) ?? []];
}

// Poll only active cards. A full reconciliation at the end also refreshes cost and ownership.
export async function pollOffpage(requestId: number, prev: WebState) {
  const watching = scanCards(prev).flatMap(c => {
    const scan = c.seoFacts?.scan;
    const st = offpageScanEffectiveStatus(c.seoFacts, c.seoSections) ?? scan?.status;
    return scan && (st === "running" || st === "queued")
      ? [{ id: c.id, state: st === "queued" && scan.retryAt ? "retrying" : st }] : [];
  });
  const updates = new Map<number, Partial<Card>>();
  for (let i = 0; i < watching.length; i += 250) {
    const rows = await api<(Partial<Card> & { id: number })[]>(`/discovery/${requestId}/offpage-updates`,
      { method: "POST", body: { watching: watching.slice(i, i + 250) } });
    for (const row of rows) updates.set(row.id, row);
  }
  if (!updates.size) return prev;
  const patch = (c: Card) => updates.has(c.id) ? { ...c, ...updates.get(c.id) } : c;
  const next = { ...prev, candidates: prev.candidates.map(patch), saved: prev.saved?.map(patch),
    added: prev.added.map(a => a.web && updates.has(a.web.id)
      ? { ...a, web: patch(a.web), score: updates.get(a.web.id)?.score ?? a.score } : a) };
  const rows = scanCards(next);
  if (!offpageSummary(rows).pending.length) return api<WebState>(`/discovery/${requestId}`);
  if (next.job?.status === "done") next.job = { ...next.job, progress: liveOffpageProgress(next.job.progress, rows, next.job.id) };
  return next;
}

export function OffpageProgress({ data, requestId, onFilter, jobId }: {
  data: WebState; requestId: number; onFilter: (filter: ScanFilter) => void; jobId: number | null;
}) {
  const { toast } = useApp();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const rows = scanCards(data);
  const summary = offpageSummary(rows, jobId ?? undefined);
  const providerProg = offpageProviderProgress(rows, jobId ?? undefined);
  const { total, pending, issues, processed, completed, limited, running, queued, retrying } = summary;
  if (!total) return null;
  const active = pending.length > 0;
  const clean = !active && !issues.length && !limited;
  const discovering = data.job?.status === "running" || data.job?.status === "queued";
  async function retry() {
    const searches = issues.filter(id => {
      const runs = rows.find(row => row.id === id)?.seoFacts?.offpageProviders;
      return runs?.serper_search?.state !== "completed" || !offpageAuthorityProvidersNeedingRetry(runs).length;
    }).length;
    if (busy || !await confirm.yes({ title: "تلاش مجدد برای سئوی خارجی",
      message: `گزارش ${faNum(issues.length)} سایت دوباره بررسی می‌شود. ${searches ? `برای ${faNum(searches)} سایت تا ${faNum(searches * 7)} جست‌وجو پیش از تکرار درخواست‌ها ممکن است اعتبار مصرف کند.` : "فقط ابزارهای ناقص اعتبار دامنه بررسی می‌شوند."}`,
      confirmLabel: "تأیید و شروع" })) return;
    setBusy(true);
    let errors = 0;
    try {
      for (let i = 0; i < issues.length; i += 4) {
        const batch = await Promise.allSettled(issues.slice(i, i + 4).map(id =>
          api(`/discovery/${requestId}/candidates/${id}/offpage-review`,
            { method:"POST", body:{ deep:false, confirmed:true, retryOnly:true } })));
        errors += batch.filter(r => r.status === "rejected").length;
      }
      if (errors) toast(`ثبت بررسی ${faNum(errors)} سایت ناموفق بود. دسترسی و اعتبار جست‌وجو را بررسی کنید.`, "warning");
      await qc.invalidateQueries({queryKey:["discovery", requestId]});
    } finally { setBusy(false); }
  }
  return <div className="space-y-1.5 text-[11px] font-bold">
    <div className="flex flex-wrap items-center gap-2">
      <span role="status" className={clean ? "text-growth-deep" : "text-gold-deep"}>
        {clean ? <Check className="inline" size={14}/> : <Clock3 className="inline" size={14}/>}
        {" "}بک‌لینک و رپورتاژ{jobId ? " این اجرا" : ""} · {faNum(processed)} از {faNum(total)} بررسی شد · {faNum(completed)} کامل
        {limited > 0 && ` · ${faNum(limited)} با دادهٔ محدود`}
        {active ? " · تحلیل ادامه دارد" : clean && !discovering ? " · تکمیل شد" : ""}
      </span>
      {active && <button type="button" className="text-vio hover:underline" onClick={() => onFilter("pending")}>
        {faNum(running)} در حال بررسی · {faNum(queued)} در صف{retrying > 0 && ` · ${faNum(retrying)} تلاش مجدد خودکار`}
      </button>}
      {active && providerProg.siteTotal > 0 && (
        <p className="w-full text-[10px] font-bold text-mist">
          ابزارها:{" "}
          {(["serper_search", "open_pagerank", "ahrefs_dr", "openpagescore"] as const).map((id, i) => (
            <span key={id}>{i ? " · " : ""}{providerProg.label[id]} {faNum(providerProg.done[id])}/{faNum(providerProg.siteTotal)}</span>
          ))}
        </p>
      )}
      {!!issues.length && <button type="button" className="text-gold-deep hover:underline" onClick={() => onFilter("issues")}>
        {faNum(issues.length)} نیازمند بررسی
      </button>}
      {!!issues.length && !active && <button type="button" disabled={busy} onClick={retry}
        className="inline-flex items-center gap-1 rounded-lg bg-vio/10 px-2 py-1 text-vio disabled:opacity-60">
        <RefreshCw size={13} className={busy ? "animate-spin motion-reduce:animate-none" : ""}/> تلاش مجدد برای {faNum(issues.length)} سایت
      </button>}
    </div>
    {active && <div role="progressbar" aria-label="بررسی سئوی خارجی" aria-valuenow={processed} aria-valuemax={total}
      className="h-1 overflow-hidden rounded-full bg-navy/10"><div className="h-full rounded-full bg-sky-soft/80 motion-safe:transition-all"
        style={{width: `${100 * processed / total}%`}}/></div>}
  </div>;
}
