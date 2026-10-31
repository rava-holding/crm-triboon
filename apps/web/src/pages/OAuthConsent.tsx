import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { ShieldCheck } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { useMe } from "../lib/auth";
import { Chip, TriboonLockup } from "../components/ui";

/** صفحهٔ رضایت OAuth: کاربر (واردشده به پنل) به کلاینت هوش مصنوعی اجازهٔ کار با اعتبار خودش را می‌دهد. */
export default function OAuthConsentPage() {
  const [q] = useSearchParams();
  const me = useMe();
  const [scope, setScope] = useState<"read" | "write">("write");
  const clientId = q.get("client_id") ?? "";
  const client = useQuery({ queryKey: ["oauth-client", clientId], queryFn: () => api<{ id: string; name: string }>(`/oauth/client/${clientId}`), enabled: !!clientId, retry: false });
  const decide = useMutation({
    mutationFn: (deny: boolean) => api<{ redirect: string }>("/oauth/approve", { method: "POST", body: {
      clientId, redirectUri: q.get("redirect_uri"), codeChallenge: q.get("code_challenge"), state: q.get("state") ?? undefined, scope, deny,
    } }),
    onSuccess: (r) => { window.location.assign(r.redirect); },
  });
  const bad = !clientId || !q.get("redirect_uri") || !q.get("code_challenge") || client.isError;

  return (
    <div className="grid min-h-dvh place-items-center p-4">
      <div className="glass w-full max-w-md space-y-5 rounded-3xl p-6">
        <TriboonLockup />
        {bad ? (
          <p className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[12px] font-bold text-rose-deep">درخواست اتصال نامعتبر است. از برنامهٔ هوش مصنوعی دوباره شروع کنید.</p>
        ) : (
          <>
            <div className="flex items-start gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-vio/10 text-vio"><ShieldCheck size={22} /></span>
              <div>
                <h1 className="text-[16px] font-black text-navy-deep">اتصال «{client.data?.name ?? "…"}» به پنل تهاتر</h1>
                <p className="mt-1 text-[11.5px] font-bold leading-6 text-mist">این برنامه با اعتبار شما ({me.name}) و فقط در حد نقش «{me.role}» کار می‌کند. کارهای پرریسک (مالی، حذف و …) قبل از اجرا از شما تأیید می‌گیرد و همهٔ کارهایش در تاریخچه با برچسب MCP ثبت می‌شود.</p>
              </div>
            </div>
            <div className="space-y-2" role="radiogroup" aria-label="سطح دسترسی">
              {([["write", "خواندن و نوشتن", "ثبت و ویرایش نیاز، سرنخ، تماس، توافق و … (با تأیید کارهای پرریسک)"], ["read", "فقط خواندن", "فقط گزارش و اطلاعات؛ هیچ تغییری ایجاد نمی‌کند"]] as const).map(([id, title, desc]) => (
                <button key={id} role="radio" aria-checked={scope === id} onClick={() => setScope(id)} className={`flex w-full items-start gap-3 rounded-2xl border-2 p-3 text-start transition ${scope === id ? "border-mint bg-mint/5" : "border-navy/10"}`}>
                  <span className={`mt-1 grid size-4 shrink-0 place-items-center rounded-full border-2 ${scope === id ? "border-mint" : "border-navy/25"}`}>{scope === id && <span className="size-1.5 rounded-full bg-mint" />}</span>
                  <span><span className="flex items-center gap-2 text-[12.5px] font-extrabold text-navy-deep">{title}{id === "write" && <Chip tone="gold">پیشنهادی</Chip>}</span><span className="text-[10.5px] font-bold text-mist">{desc}</span></span>
                </button>
              ))}
            </div>
            {decide.isError && <p className="text-[11.5px] font-bold text-rose-soft">{decide.error instanceof ApiError ? decide.error.message : "انجام نشد"}</p>}
            <div className="flex gap-2.5">
              <button onClick={() => decide.mutate(false)} disabled={decide.isPending || client.isPending} className="btn-triboon flex-1 justify-center py-3 text-[12.5px] disabled:opacity-50">اجازه می‌دهم</button>
              <button onClick={() => decide.mutate(true)} disabled={decide.isPending} className="btn-ghost px-6 py-3 text-[12.5px]">رد</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
