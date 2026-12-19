import { faNum, fmtDate } from "@triboon/shared";
import { Wallet } from "lucide-react";

/** خلاصهٔ مصرف جست‌وجوی وب از API (Serper و سقف داخلی CRM) */
export interface SerperUsageSummary {
  used: number;
  cap: number;
  from: string | null;
  pct: number | null;
  today: number;
  month: number;
  provider: string;
  balance: number | null;
}

function UsageBar({ pct, tone }: { pct: number; tone: "mint" | "gold" | "rose" }) {
  const bg = tone === "rose" ? "bg-rose-soft" : tone === "gold" ? "bg-gold" : "bg-mint";
  return (
    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-navy/10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full transition-[width] duration-300 motion-reduce:transition-none ${bg}`} style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
    </div>
  );
}

type Props = {
  data: SerperUsageSummary;
  /** نام کلید در داشبورد Serper (فقط برچسب نمایشی) */
  accountLabel?: string;
  compact?: boolean;
  editable?: boolean;
  onResetInternalCount?: () => void;
  resetPending?: boolean;
};

/**
 * دو لایهٔ اعتبار را جدا نشان می‌دهد: کیف پول Serper (پول واقعی) و سقف شمارش داخلی CRM (ایمنی).
 */
export function SerperCreditsPanel({ data: r, accountLabel = "CRM Triboon", compact, editable, onResetInternalCount, resetPending }: Props) {
  if (r.provider === "none") return null;

  const capFull = r.cap > 0 && r.pct != null && r.pct >= 100;
  const capPct = r.cap > 0 ? r.pct ?? Math.min(100, Math.round((r.used / r.cap) * 100)) : null;
  const capTone = capPct != null && capPct >= 100 ? "rose" : capPct != null && capPct >= 80 ? "gold" : "mint";

  const walletKnown = r.balance != null;
  const walletLow = walletKnown && r.balance! <= 0;
  const walletTone = !walletKnown ? "mist" : walletLow ? "rose" : "growth";

  const walletHeadline = !walletKnown
    ? "نامشخص"
    : walletLow
      ? `${faNum(r.balance!)} (خالی یا منفی)`
      : faNum(r.balance!);

  return (
    <section className={`rounded-xl border border-navy/8 bg-surface/40 ${compact ? "p-2.5" : "p-3.5"}`} aria-label="اعتبار Serper">
      <div className="flex flex-wrap items-center gap-2">
        <Wallet size={compact ? 14 : 16} className="text-navy-deep" aria-hidden />
        <h5 className={`font-black text-navy-deep ${compact ? "text-[11px]" : "text-[12px]"}`}>اعتبار جست‌وجوی وب</h5>
        {r.provider === "serper" && accountLabel && (
          <span className="rounded-full bg-navy/6 px-2 py-0.5 text-[10px] font-extrabold text-mist">{accountLabel}</span>
        )}
      </div>

      <div className={`grid gap-3 ${compact ? "mt-2" : "mt-3"} ${compact ? "" : "sm:grid-cols-2"}`}>
        <div className="rounded-lg border border-navy/6 bg-panel/50 p-3">
          <p className="text-[10px] font-black text-mist">کیف پول Serper (serper.dev)</p>
          <p className="mt-1 text-[10.5px] font-bold leading-5 text-navy">هر جست‌وجوی گوگل ≈ ۱ اعتبار از همین موجودی کم می‌شود.</p>
          <p className={`mt-2 text-[18px] font-black tabular-nums ${walletTone === "growth" ? "text-growth-deep" : walletTone === "rose" ? "text-rose-deep" : "text-mist"}`} dir="ltr">
            {walletHeadline}
            {walletKnown && !walletLow && <span className="ms-1 text-[11px] font-extrabold text-mist">اعتبار</span>}
          </p>
          {walletLow && (
            <p className="mt-1.5 text-[10.5px] font-extrabold leading-5 text-rose-soft">
              حساب را در serper.dev شارژ کنید؛ چند دقیقه بعد این عدد به‌روز می‌شود (تست اتصال هم نمایش را تازه می‌کند).
            </p>
          )}
          {!walletKnown && r.provider === "serper" && (
            <p className="mt-1.5 text-[10.5px] font-bold text-mist">موجودی از API خوانده نشد؛ کلید یا رلهٔ جست‌وجو را بررسی کنید.</p>
          )}
        </div>

        <div className="rounded-lg border border-navy/6 bg-panel/50 p-3">
          <p className="text-[10px] font-black text-mist">سقف ایمنی داخل CRM</p>
          <p className="mt-1 text-[10.5px] font-bold leading-5 text-navy">مستقل از Serper؛ وقتی پر شود جست‌وجوی جدید متوقف می‌شود.</p>
          {r.cap > 0 ? (
            <>
              <p className="mt-2 text-[14px] font-black text-navy">
                <span dir="ltr" className="tabular-nums">{faNum(r.used)}</span>
                <span className="text-mist"> از </span>
                <span dir="ltr" className="tabular-nums">{faNum(r.cap)}</span>
                <span className="text-[11px] font-extrabold text-mist"> اعتبار شمارش‌شده</span>
              </p>
              {r.from && <p className="text-[10px] font-bold text-mist">از {fmtDate(new Date(r.from))}</p>}
              {capPct != null && <UsageBar pct={capPct} tone={capTone} />}
              {capFull && <p className="mt-1.5 text-[10.5px] font-extrabold text-gold-deep">سقف داخلی پر است — «شمارش از نو» بزنید یا سقف را در تنظیمات بالا ببرید.</p>}
              {editable && capFull && onResetInternalCount && (
                <button type="button" onClick={onResetInternalCount} disabled={resetPending} className="btn-ghost mt-2 px-3 py-1 text-[10.5px] disabled:opacity-50">
                  {resetPending ? "…" : "شمارش داخلی از نو"}
                </button>
              )}
            </>
          ) : (
            <p className="mt-2 text-[11px] font-bold text-navy">بدون سقف داخلی · {faNum(r.used)} اعتبار در لاگ ثبت شده</p>
          )}
        </div>
      </div>

      {!compact && (
        <p className="mt-3 border-t border-navy/6 pt-2 text-[10px] font-bold text-mist">
          مصرف ثبت‌شده: امروز {faNum(r.today)} · این ماه {faNum(r.month)} اعتبار
          {r.provider !== "serper" && <> · ارائه‌دهنده: {r.provider}</>}
        </p>
      )}
    </section>
  );
}