import { ExternalLink, FlaskConical, Loader2, Mail, MapPin, Phone, RotateCw } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../lib/api";
import { formatPhone, type CompanyProfileDto } from "@triboon/shared";

const SOCIAL_LABELS: Record<string, string> = {
  instagram: "اینستاگرام", telegram: "تلگرام", linkedin: "لینکدین", whatsapp: "واتس‌اپ", youtube: "یوتیوب", aparat: "آپارات",
  x: "ایکس", facebook: "فیسبوک", eitaa: "ایتا", rubika: "روبیکا", bale: "بله", soroush: "سروش",
};

/** معرفی شرکت: متن برند، تماس‌ها، شبکه‌های اجتماعی و آدرس‌ها به‌همراه منبع‌ها. */
export function CompanyProfile({ profile, requestId }: { profile: CompanyProfileDto; requestId?: number }) {
  if (profile.status === "pending") return <p className="flex items-center gap-1.5 text-[11px] font-bold text-mist"><Loader2 size={12} className="animate-spin" /> در حال تحقیق دربارهٔ این شرکت…</p>;
  if (profile.status === "failed") return <FailedResearch profile={profile} requestId={requestId} />;
  const empty = !profile.summary && !profile.phones.length && !profile.emails.length && !profile.socials.length && !profile.addresses.length;
  if (empty) return <p className="text-[11px] font-bold text-mist">اطلاعاتی از این شرکت پیدا نشد.</p>;
  return (
    <div className="space-y-2.5 text-[11.5px] font-bold leading-6 text-navy">
      {(profile.activity || profile.foundedYear) && <p className="text-[10.5px] text-mist">{[profile.activity, profile.foundedYear && `سال شروع: ${profile.foundedYear}`].filter(Boolean).join(" · ")}</p>}
      {profile.summary && <p>{profile.summary}</p>}
      {profile.phones.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <Phone size={13} className="mt-1 shrink-0 text-mist" />
          {profile.phones.map((p) => <a key={p} href={`tel:${p}`} dir="ltr" className="text-mint-deep hover:underline">{formatPhone(p)}</a>)}
        </div>
      )}
      {profile.emails.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <Mail size={13} className="mt-1 shrink-0 text-mist" />
          {profile.emails.map((e) => <a key={e} href={`mailto:${e}`} dir="ltr" className="text-mint-deep hover:underline">{e}</a>)}
        </div>
      )}
      {profile.socials.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {profile.socials.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-0.5 text-[10.5px] font-extrabold text-navy hover:text-mint-deep">{SOCIAL_LABELS[s.platform] ?? s.platform} <ExternalLink size={10} /></a>)}
        </div>
      )}
      {profile.addresses.map((a, i) => (
        <p key={i} className="flex gap-1.5"><MapPin size={13} className="mt-1 shrink-0 text-mist" /><span>{a.label && <b className="font-black">{a.label}: </b>}{a.text}</span></p>
      ))}
      {profile.sources.length > 0 && (
        <p className="text-[10px] text-mist">منبع: {profile.sources.slice(0, 4).map((u, i) => <span key={u}>{i > 0 && "، "}<a href={u} target="_blank" rel="noopener noreferrer" dir="ltr" className="hover:underline">{u.replace(/^https?:\/\/(www\.)?/, "").slice(0, 40)}</a></span>)}</p>
      )}
    </div>
  );
}

/** تحقیق ناموفق (مثلاً timeout مدل): یک دکمهٔ «تلاش دوباره» که همان تحقیق را از نو در پس‌زمینه شروع می‌کند. */
function FailedResearch({ profile, requestId }: { profile: CompanyProfileDto; requestId?: number }) {
  const qc = useQueryClient();
  const retry = useMutation({
    mutationFn: () => api("/discovery/profile", { method: "POST", body: { domain: profile.domain, ...(profile.name ? { name: profile.name } : {}), ...(requestId ? { requestId } : {}) } }),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ["discovery"] }), qc.invalidateQueries({ queryKey: ["suppliers"] })]),
  });
  return (
    <div className="space-y-1.5">
      <p className="text-[11px] font-bold text-mist">تحقیق کامل نشد: {profile.error}</p>
      <button type="button" onClick={() => retry.mutate()} disabled={retry.isPending} className="inline-flex items-center gap-1.5 rounded-full border border-navy/12 px-3 py-1 text-[11px] font-extrabold text-navy transition hover:border-vio/50 hover:text-vio disabled:opacity-60 motion-reduce:transition-none">
        {retry.isPending ? <Loader2 size={12} className="animate-spin motion-reduce:animate-none" /> : <RotateCw size={12} />} تلاش دوباره
      </button>
      {retry.isError && <p className="text-[10.5px] font-bold text-rose-deep">{retry.error instanceof ApiError ? retry.error.message : "شروع نشد"}</p>}
    </div>
  );
}

/**
 * شرکتی که هنوز پروفایل ندارد: بعد از هر کشف فقط چند کاندید برتر (تنظیم «تعداد کاندید برای تحقیق») خودکار تحقیق می‌شوند؛
 * برای بقیه این کارت دیده می‌شود. با کلیک، تحقیق در پس‌زمینه شروع می‌شود و همین‌جا به «در حال تحقیق…» و بعد نتیجه تبدیل می‌شود.
 */
export function StartResearch({ domain, name, requestId }: { domain: string; name?: string | null; requestId?: number }) {
  const qc = useQueryClient();
  const start = useMutation({
    mutationFn: () => api("/discovery/profile", { method: "POST", body: { domain, ...(name ? { name } : {}), ...(requestId ? { requestId } : {}) } }),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ["discovery"] }), qc.invalidateQueries({ queryKey: ["suppliers"] })]),
  });
  const busy = start.isPending || start.isSuccess;
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-dashed border-vio/30 bg-vio/5 p-3.5">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-vio/10 text-vio"><FlaskConical size={17} /></span>
      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <p className="text-[12px] font-black text-navy-deep">هنوز دربارهٔ این شرکت تحقیق نشده</p>
          <p className="mt-0.5 text-[11px] font-bold leading-5 text-mist">معرفی برند، تلفن و ایمیل، شبکه‌های اجتماعی و آدرس را از سایت و وب درمی‌آورد. چند ده ثانیه طول می‌کشد و هزینه‌اش ناچیز است.</p>
        </div>
        <button type="button" onClick={() => start.mutate()} disabled={busy} className="btn-triboon inline-flex items-center gap-1.5 px-4 py-1.5 text-[11.5px] disabled:opacity-70">
          {busy ? <><Loader2 size={13} className="animate-spin motion-reduce:animate-none" /> در حال شروع…</> : <><FlaskConical size={13} /> تحقیق دربارهٔ این شرکت</>}
        </button>
        {start.isError && <p className="text-[10.5px] font-bold text-rose-deep">{start.error instanceof ApiError ? start.error.message : "شروع نشد"}</p>}
      </div>
    </div>
  );
}
