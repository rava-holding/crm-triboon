import { useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, BarChart3, EyeOff, ListChecks, LogOut, MoreHorizontal, Undo2 } from "lucide-react";
import { Popover } from "./ui";

export type DiscoveryMenuItem = {
  key: string;
  label: string;
  icon: ReactNode;
  danger?: boolean;
  disabledWhy?: string | null;
  onSelect?: () => void;
};

export function DiscoveryResultMenu({ title, items }: { title: string; items: DiscoveryMenuItem[] }) {
  const visible = items.filter((i) => i.onSelect || i.disabledWhy);
  if (!visible.length) return null;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={ref}
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}
        aria-label={`اقدامات «${title}»`}
        aria-expanded={open}
        aria-haspopup="menu"
        className={`grid size-8 shrink-0 place-items-center rounded-full text-mist transition hover:bg-vio hover:text-ink ${open ? "bg-vio text-ink" : ""}`}
      >
        <MoreHorizontal size={16} />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={ref} width={248} label={`اقدامات ${title}`}>
        <ul role="menu" className="-m-1 space-y-0.5">
          {visible.map((i) => (
            <li key={i.key} role="none">
              <button
                type="button"
                role="menuitem"
                disabled={!!i.disabledWhy}
                onClick={(e) => { e.stopPropagation(); if (!i.disabledWhy) { setOpen(false); i.onSelect?.(); } }}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-start text-[12.5px] font-bold transition hover:bg-vio disabled:cursor-not-allowed disabled:opacity-45 ${i.danger ? "text-rose-deep" : "text-navy"}`}
              >
                <span className="shrink-0 text-mist">{i.icon}</span>
                <span className="min-w-0 flex-1">
                  {i.label}
                  {i.disabledWhy && <span className="block text-[10.5px] font-medium text-mist">{i.disabledWhy}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Popover>
    </>
  );
}

export const menuIcons = { detail: BarChart3, pipeline: ListChecks, unpipe: LogOut, hide: EyeOff, restoreHidden: Undo2, restoreRejected: Undo2, openSite: ArrowUpRight };