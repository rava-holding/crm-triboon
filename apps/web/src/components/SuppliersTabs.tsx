import { Link } from "react-router";
import { useCan } from "../lib/auth";

/** «تأمین‌کننده‌ها» و «مخاطب‌ها» دو نمای یک بخش‌اند؛ مخاطب‌ها دیگر ورودی جدا در منوی کناری ندارد. */
export function SuppliersTabs({ current }: { current: "suppliers" | "contacts" }) {
  const can = useCan();
  if (!can("suppliers.contacts.view")) return null;
  const tab = (on: boolean) => `rounded-full px-4 py-1.5 text-[12px] font-extrabold transition ${on ? "bg-mint text-white shadow-sm" : "text-navy/75 hover:text-navy"}`;
  return (
    <nav aria-label="بخش تأمین‌کننده‌ها" className="inline-flex gap-0.5 rounded-full border border-navy/12 bg-surface/40 p-0.5">
      <Link to="/suppliers" aria-current={current === "suppliers" ? "page" : undefined} className={tab(current === "suppliers")}>تأمین‌کننده‌ها</Link>
      <Link to="/contacts" aria-current={current === "contacts" ? "page" : undefined} className={tab(current === "contacts")}>مخاطب‌ها</Link>
    </nav>
  );
}
