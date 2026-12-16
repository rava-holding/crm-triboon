import { watchResearch, incompleteProfile } from "./analysisFeedback";
import { useApp } from "../lib/store";
import { useConfirm } from "./ConfirmDialog";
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
  const unique = <T,>(rows: T[], key: (row: T) => string) => [...new Map(rows.map(row => [key(row), row])).values()];
  const addr = (x: string) => x.replace(/[،,.\s‌-]/g, "");
  profile = { ...profile,
    phones: unique(profile.phones, p => p.replace(/[^0-9]/g, "").replace(/^98/, "0") || p),
    emails: unique(profile.emails, e => e.trim().toLowerCase()),
    socials: unique(profile.socials, s => s.url.trim().replace(/\/$/, "")),
    addresses: unique(profile.addresses, a => (a.label ?? "") + addr(a.text)).filter(a =>
      !profile.addresses.some(b => a.label === b.label && addr(a.text).length > 12 && addr(b.text).length > addr(a.text).length && addr(b.text).startsWith(addr(a.text)))),
  };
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
      {incompleteProfile(profile) && <div className="flex flex-wrap items-center justify-between gap-2 text-gold-deep">تحقیق ناقص است<StartResearch domain={profile.domain} name={profile.name} requestId={requestId} compact retry /></div>}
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

function FailedResearch({ profile, requestId }: { profile: CompanyProfileDto; requestId?: number }) {
  return (
    <div className="space-y-2">
      <p className="text-xs font-bold text-mist">تحقیق کامل نشد. {profile.error}</p>
      <StartResearch domain={profile.domain} name={profile.name} requestId={requestId} compact retry />
    </div>
  );
}

export function StartResearch({ domain, name, requestId, compact, retry, again, minimal }: {
  domain: string; name?: string | null; requestId?: number; compact?: boolean; retry?: boolean;
  /** برچسب «تحقیق دوباره» برای تأمین‌کنندگان CRM / موجود در کاتالوگ */
  again?: boolean;
  minimal?: boolean;
}) {
  const confirm = useConfirm();
  const { toast } = useApp();
  const qc = useQueryClient();
  const start = useMutation({
    mutationFn: () => api("/discovery/profile", { method: "POST", body: { domain, name: name?.slice(0, 200) || undefined, requestId } }),
    onError: () => toast("شروع تحقیق " + domain + " ناموفق بود", "danger"),
    onSuccess: () => {
      watchResearch(qc, toast, domain);
      return Promise.all([
        qc.invalidateQueries({ queryKey: ["discovery", ...(requestId ? [requestId] : [])] }),
        qc.invalidateQueries({ queryKey: ["suppliers"] }),
      ]);
    },
  });
  const description = "معرفی شرکت، شماره‌ها، نشانی، ایمیل و پیام‌رسان‌ها در صورت یافتن روی کارت نمایش داده می‌شوند.";
  const relaunch = again || retry || start.isError;
  const Icon = relaunch ? RotateCw : FlaskConical;
  const ask = async () => {
    const accepted = await confirm.yes({
      title: again ? "تحقیق دوباره" : "تحقیق دربارهٔ شرکت",
      message: <>
        <bdi dir="ltr" className="mb-2 block truncate text-start text-vio">{domain}</bdi>
        <p>{description}</p>
        <p className="mt-2 text-mist">این تحقیق جدا از کشف است و ممکن است از اعتبار جست‌وجو و هوش مصنوعی استفاده کند.</p>
      </>,
      confirmLabel: "شروع تحقیق",
    });
    if (accepted === true) start.mutate();
  };
  return (
    <div onClick={e => e.stopPropagation()} className={compact ? "space-y-1" : "space-y-3 rounded-2xl border border-dashed border-vio/30 bg-vio/5 p-4"}>
      {!compact && <div>
        <p className="text-sm font-extrabold text-navy-deep">هنوز تحقیقی انجام نشده</p>
        <p className="mt-1 text-xs font-medium leading-6 text-mist">{description}</p>
      </div>}
      <button type="button" disabled={start.isPending} onClick={() => void ask()}
        aria-label={`${again ? "تحقیق دوباره" : relaunch ? "تلاش مجدد برای تحقیق" : "تحقیق دربارهٔ شرکت"} ${domain}`}
        className={minimal
          ? "inline-flex min-h-7 items-center justify-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-extrabold text-vio transition hover:bg-vio/10 focus-visible:ring-2 focus-visible:ring-vio disabled:opacity-60"
          : "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-vio/20 bg-vio/10 px-3 text-xs font-extrabold text-vio transition hover:bg-vio/15 focus-visible:ring-2 focus-visible:ring-vio disabled:opacity-60"}>
        {start.isPending ? <Loader2 size={minimal ? 12 : 15} className="animate-spin motion-reduce:animate-none" /> : <Icon size={minimal ? 12 : 15} />}
        {start.isPending ? "در حال شروع…" : again ? "تحقیق دوباره" : relaunch ? "تلاش مجدد" : "تحقیق شرکت"}
      </button>
      {start.isError && <p role="alert" className="text-xs font-bold text-rose-deep">{start.error instanceof ApiError ? start.error.message : "تحقیق شروع نشد. دوباره تلاش کنید."}</p>}
    </div>
  );
}
