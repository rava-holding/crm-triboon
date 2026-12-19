import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { faNum, offpageExternalSeoSettled, offpageScanEffectiveStatus, SEO_ANALYSIS_PARTS, type CompanyProfileDto, type SeoFacts } from "@triboon/shared";
import { api } from "../lib/api";
import { useApp } from "../lib/store";
import { useConfirm } from "./ConfirmDialog";
import { incompleteProfile, retryParts, watchResearch, watchSeo, type Sections } from "./analysisFeedback";
import type { PlanDto } from "./SeoAnalysisDialog";

type Row = {
  id: number;
  domain: string;
  name: string;
  seoSections?: Sections;
  seoFacts?: SeoFacts | null;
  profile?: CompanyProfileDto | null;
};

export function BatchDiscoveryActions({ requestId, rows }: { requestId: number; rows: Row[] }) {
  const confirm = useConfirm();
  const { toast } = useApp();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  if (!rows.length) return null;

  async function submit(action: string) {
    if (!action || busy) return;
    setBusy(true);
    const research = action === "research";
    const tasks: Array<() => Promise<void>> = [];
    let cost: number | null = research ? null : 0;
    let errors = 0;
    try {
      for (const row of rows) {
        const { domain, profile } = row;
        if (research) {
          if (profile?.status === "pending" || (profile?.status === "done" && !incompleteProfile(profile))) continue;
          tasks.push(async () => {
            await api("/discovery/profile", { method: "POST", body: { domain, name: row.name.slice(0, 200), requestId } });
            watchResearch(qc, toast, domain);
          });
          continue;
        }
        const retry = retryParts(row.seoSections, row.seoFacts);
        const scanEff = offpageScanEffectiveStatus(row.seoFacts, row.seoSections);
        const scanning = ["queued", "running"].includes(scanEff ?? row.seoFacts?.scan?.status ?? "");
        const parts = (action === "retry" ? retry : SEO_ANALYSIS_PARTS.filter(part =>
          part !== "off_page" || !offpageExternalSeoSettled(row.seoFacts, row.seoSections) || retry.includes(part))).filter(part => part !== "off_page" || !scanning);
        if (!parts.length) continue;
        const path = `/discovery/${requestId}/candidates/${row.id}/seo-analysis`;
        try {
          const plan = await api<PlanDto>(path + "/plan?parts=" + encodeURIComponent(parts.join(",")));
          if (plan.activeRunId || !plan.sections.some(s => plan.runSections.includes(s.id) &&
              s.completeness !== "complete" && s.completeness !== "unavailable")) continue;
          if (!plan.preview.canSubmit) { errors++; continue; }
          const estimate = plan.preview.selectedTotals.estimatedUsd;
          cost = cost == null || estimate == null ? null : cost + estimate;
          tasks.push(async () => {
            const { jobId } = await api<{ jobId: number }>(path, { method: "POST", body: { parts, force: false } });
            watchSeo(qc, toast, domain, requestId, row.id, jobId);
          });
        } catch { errors++; }
      }
      if (!tasks.length) {
        toast(errors ? "بررسی امکان اجرا ناموفق بود. وضعیت سایت‌ها را بررسی کنید." : "موردی برای اجرا باقی نمانده است.", "warning");
        return;
      }
      if (!await confirm.yes({
        title: research ? "تحقیق گروهی شرکت‌ها" : action === "retry" ? "تلاش مجدد برای بخش‌های ناقص سئو" : "تحلیل بخش‌های باقی‌ماندهٔ سئو",
        message: <>از {faNum(rows.length)} سایت انتخابی، {faNum(tasks.length)} سایت بررسی می‌شود.
          {cost == null ? " هزینه دقیق مشخص نیست و ممکن است اعتبار مصرف شود." : <> برآورد هزینه <b dir="ltr">${cost.toFixed(5)}</b></>}
          {!!errors && <> بررسی اولیهٔ {faNum(errors)} سایت ناموفق بود.</>}</>,
        confirmLabel: "تأیید و شروع",
      })) return;
      let sent = 0;
      for (const task of tasks) {
        try { await task(); sent++; } catch { errors++; }
      }
      toast(`درخواست برای ${faNum(sent)} سایت ثبت شد.` + (errors ? ` مشکل در ${faNum(errors)} سایت.` : ""), errors ? "warning" : "success");
      for (const key of ["discovery", "enrichment-boot"]) void qc.invalidateQueries({ queryKey: [key, requestId] });
    } finally { setBusy(false); }
  }

  return <select aria-label="عملیات گروهی سایت‌ها" value="" disabled={busy}
    className="rounded-xl bg-surface px-3 py-2 text-xs font-bold text-navy" onChange={event => void submit(event.target.value)}>
    <option value="" disabled>{busy ? "در حال بررسی…" : "عملیات گروهی"}</option>
    <option value="seo">تحلیل سئوی باقی‌مانده</option>
    <option value="retry">تلاش مجدد سئوی ناقص</option>
    <option value="research">تحقیق شرکت‌ها</option>
  </select>;
}
