import { ExternalLink, FlaskConical, Loader2, Mail, MapPin, Phone, RotateCw } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../lib/api";
import { formatPhone, type CompanyProfileDto } from "@triboon/shared";

const SOCIAL_LABELS: Record<string, string> = {
  instagram: "اینستاگرام", telegram: "تلگرام", linkedin: "لینکدین", whatsapp: "واتس‌اپ", youtube: "یوتیوب", aparat: "آپارات",
  x: "ایکس", facebook: "فیسبوک", eitaa: "ایتا", rubika: "روبیکا", bale: "بله", soroush: "سروش", contact_form: "فرم تماس",
};

/** معرفی شرکت: متن برند، تماس‌ها، شبکه‌های اجتماعی و آدرس‌ها به‌همراه منبع‌ها. */
export function CompanyProfile({ profile, requestId, discovery = false }: { profile: CompanyProfileDto; requestId?: number; discovery?: boolean }) {
  if (profile.status === "pending") return <p className="flex items-center gap-1.5 text-[11px] font-bold text-mist"><Loader2 size={12} className="animate-spin" /> در حال تحقیق دربارهٔ این شرکت…</p>;
  if (profile.status === "failed") return <FailedResearch profile={profile} requestId={requestId} />;
  const empty = !profile.summary && !profile.phones.length && !profile.emails.length && !profile.socials.length && !profile.addresses.length;
  if (!discovery && empty) return <p className="text-[11px] font-bold text-mist">اطلاعاتی از این شرکت پیدا نشد.</p>;
  const { phoneSources, siteReviewed } = profile as CompanyProfileDto & { phoneSources?: Record<string, string>; siteReviewed?: boolean };
  const missing = [
    !profile.phones.length && "شماره تماس", !profile.addresses.length && "نشانی",
    !profile.emails.length && "ایمیل", !profile.socials.some((s) => /^https?:\/\//i.test(s.url)) && "پیام‌رسان یا شبکهٔ اجتماعی",
  ].filter(Boolean);
  const links = profile.socials.filter((s) => /^https?:\/\//i.test(s.url));
  return (
    <div className={discovery ? "min-w-0 space-y-3 text-[13px] font-medium leading-7 text-navy [overflow-wrap:anywhere]" : "space-y-2.5 text-[11.5px] font-bold leading-6 text-navy"}>
      {(profile.activity || profile.foundedYear) && <p className="text-[10.5px] text-mist">{[profile.activity, profile.foundedYear && `سال شروع: ${profile.foundedYear}`].filter(Boolean).join(" · ")}</p>}
      {profile.summary && <p>{profile.summary}</p>}
      {discovery && !profile.summary && !profile.activity && <p className="text-xs text-mist">اطلاعات کافی برای معرفی فعالیت در دسترس نبود.</p>}
      {discovery && (profile.phones.length > 0 || profile.emails.length > 0) && <h5 className="border-t border-navy/10 pt-3 font-black text-navy-deep">تماس مستقیم</h5>}
      {discovery && (profile.phones.length > 0 || profile.emails.length > 0) && (
        <div className="grid gap-2 sm:grid-cols-2">
          {profile.phones.map((phone) => {
            const url = phoneSources?.[phone];
            return (
              <div key={phone} className="flex flex-wrap items-center gap-2 rounded-xl bg-growth/8 px-3 py-2 text-growth-deep">
                <Phone size={15} />
                <a href={`tel:${phone}`} dir="ltr" className="font-extrabold hover:underline">{formatPhone(phone)}</a>
                {url && /^https?:\/\//i.test(url) && <a className="ms-auto inline-flex items-center gap-1 text-xs hover:underline" href={url} title={url} target="_blank" rel="noopener noreferrer">منبع <ExternalLink size={12} /></a>}
              </div>
            );
          })}
          {profile.emails.map((email) => (
            <a key={email} href={`mailto:${email}`} className="flex min-w-0 items-center gap-2 rounded-xl bg-vio/6 px-3 py-2 font-bold text-vio hover:underline">
              <Mail size={15} className="shrink-0" /><bdi dir="ltr">{email}</bdi>
            </a>
          ))}
        </div>
      )}
      {!discovery && profile.phones.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <Phone size={13} className="mt-1 shrink-0 text-mist" />
          {profile.phones.map((p) => <a key={p} href={`tel:${p}`} dir="ltr" className="text-mint-deep hover:underline">{formatPhone(p)}</a>)}
        </div>
      )}
      {!discovery && profile.emails.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <Mail size={13} className="mt-1 shrink-0 text-mist" />
          {profile.emails.map((e) => <a key={e} href={`mailto:${e}`} dir="ltr" className="text-mint-deep hover:underline">{e}</a>)}
        </div>
      )}
      {discovery && profile.addresses.length > 0 && <h5 className="border-t border-navy/10 pt-3 font-black text-navy-deep">نشانی</h5>}
      {profile.addresses.map((a, i) => {
        const { source } = a as typeof a & { source?: string };
        return (
          <div key={i} className={discovery ? "flex items-start gap-2 rounded-xl bg-surface/60 px-3 py-2" : "flex gap-1.5"}>
            <MapPin size={15} className="mt-1.5 shrink-0 text-mist" />
            <p className="min-w-0 flex-1">
              {a.label && <b className="font-extrabold">{a.label} · </b>}{a.text}
              {discovery && source && /^https?:\/\//i.test(source) && (
                <a className="ms-2 inline-flex items-center gap-1 text-[11px] font-bold text-vio hover:underline" href={source}
                  target="_blank" rel="noopener noreferrer">منبع نشانی <ExternalLink size={11} /></a>
              )}
            </p>
          </div>
        );
      })}
      {discovery && links.length > 0 && <h5 className="border-t border-navy/10 pt-3 font-black text-navy-deep">پیام‌رسان‌ها و شبکه‌های اجتماعی</h5>}
      {links.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {links.map((s) => <a key={s.url} href={s.url} title={s.url} target="_blank" rel="noopener noreferrer"
            className="inline-flex min-h-8 max-w-full items-center gap-1 rounded-full bg-surface px-3 py-1 text-[11.5px] font-extrabold text-navy hover:text-vio hover:underline">
            {SOCIAL_LABELS[s.platform] ?? s.platform} <ExternalLink size={11} /></a>)}
        </div>
      )}
      {discovery && missing.length > 0 && (
        <p className="border-t border-navy/10 pt-2 text-[11px] font-medium leading-5 text-mist">
          {missing.join("، ")} {siteReviewed ? "در صفحات بررسی‌شده پیدا نشد." : "در اطلاعات موجود ثبت نشده است."}
        </p>
      )}
      {discovery && profile.sources.length > 0 ? (
        <details className="text-xs font-bold text-mist">
          <summary className="cursor-pointer py-1">منابع معرفی شرکت</summary>
          {profile.sources.filter((url) => /^https?:\/\//i.test(url)).map((url, i) => <a key={i} href={url} target="_blank" rel="noopener noreferrer" dir="ltr" className="block py-1 text-end text-vio hover:underline">{url}</a>)}
        </details>
      ) : profile.sources.length > 0 && (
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
 * وقتی تحقیق خودکار کشف هنوز انجام نشده یا ناموفق بوده (مثلاً قبل از دیپلوی یا خطای مدل):
 * با کلیک تحقیق دستی در پس‌زمینه شروع می‌شود.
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
