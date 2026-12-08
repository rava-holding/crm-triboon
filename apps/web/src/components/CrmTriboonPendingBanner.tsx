import { CRM_TRIBOON_PENDING_BODY, CRM_TRIBOON_PENDING_TITLE } from "@triboon/shared";

export function CrmTriboonPendingBanner({ className = "" }: { className?: string }) {
  return (
    <div className={`rounded-lg border border-gold/25 bg-gold/8 px-3 py-2.5 ${className}`} role="note">
      <p className="text-[11px] font-black text-gold-deep">{CRM_TRIBOON_PENDING_TITLE}</p>
      <p className="mt-1 text-[10.5px] font-bold leading-5 text-navy/80">{CRM_TRIBOON_PENDING_BODY}</p>
    </div>
  );
}