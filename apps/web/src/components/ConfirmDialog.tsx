import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, HelpCircle } from "lucide-react";
import { Modal } from "./ui";

interface Choice { value: string; label: string; hint?: string; danger?: boolean }
interface Request {
  title: string;
  message?: ReactNode;
  /** دکمهٔ تأیید (برای حالت ساده) */
  confirmLabel?: string;
  danger?: boolean;
  /** چند گزینهٔ صریح به‌جای «تأیید/انصراف»؛ مقدار گزینهٔ انتخاب‌شده برمی‌گردد */
  choices?: Choice[];
  /** دلیل الزامی؛ متن دلیل برمی‌گردد */
  reason?: { label?: string; placeholder?: string; min?: number };
}
type Answer = string | boolean | null;

const Ctx = createContext<((r: Request) => Promise<Answer>) | null>(null);

/** پنجرهٔ تأیید یکدست برای کل برنامه (جایگزین window.confirm مرورگر). */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [req, setReq] = useState<Request | null>(null);
  const [reason, setReason] = useState("");
  const resolver = useRef<((a: Answer) => void) | null>(null);
  // اگر پرسش قبلی هنوز باز است، «انصراف» حساب می‌شود تا هیچ await بی‌جواب نماند
  const ask = useCallback((r: Request) => new Promise<Answer>((resolve) => { resolver.current?.(null); resolver.current = resolve; setReason(""); setReq(r); }), []);
  const close = (a: Answer) => { resolver.current?.(a); resolver.current = null; setReq(null); };
  const min = req?.reason?.min ?? 3;

  return (
    <Ctx.Provider value={ask}>
      {children}
      <Modal open={!!req} onClose={() => close(null)}>
        {req && (
          <form onSubmit={(e) => { e.preventDefault(); if (req.reason) { if (reason.trim().length >= min) close(reason.trim()); } else if (!req.choices) close(true); }} className="space-y-4 pt-1">
            <span className={`grid size-11 place-items-center rounded-2xl ${req.danger ? "bg-rose-soft/10 text-rose-deep" : "bg-vio/10 text-vio"}`}>
              {req.danger ? <AlertTriangle size={20} /> : <HelpCircle size={20} />}
            </span>
            <h3 className="text-[17px] font-black text-navy-deep">{req.title}</h3>
            {req.message && <div className="text-[12.5px] font-bold leading-7 text-navy/80">{req.message}</div>}
            {req.reason && (
              <label className="block">
                <span className="mb-1.5 block text-[11.5px] font-extrabold text-navy">{req.reason.label ?? "دلیل"}</span>
                <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} autoFocus className="field resize-none text-[12.5px]" placeholder={req.reason.placeholder} />
              </label>
            )}
            {req.choices ? (
              <div className="space-y-2">
                {req.choices.map((c, i) => (
                  <button key={c.value} type="button" autoFocus={i === 0} onClick={() => close(c.value)}
                    className={`w-full rounded-2xl border p-3 text-start transition ${c.danger ? "border-rose-soft/40 hover:bg-rose-soft/[0.06]" : "border-navy/12 hover:border-mint/50 hover:bg-mint/[0.04]"}`}>
                    <span className={`block text-[12.5px] font-black ${c.danger ? "text-rose-soft" : "text-navy-deep"}`}>{c.label}</span>
                    {c.hint && <span className="mt-0.5 block text-[11px] font-bold text-mist">{c.hint}</span>}
                  </button>
                ))}
                <button type="button" onClick={() => close(null)} className="btn-ghost w-full justify-center py-2.5 text-[12.5px]">انصراف</button>
              </div>
            ) : (
              <div className="flex gap-2.5">
                {/* در کار خطرناک فوکوس اول روی «انصراف» است تا Enter ناخواسته چیزی را پاک نکند */}
                <button type="submit" autoFocus={!req.reason && !req.danger} disabled={!!req.reason && reason.trim().length < min}
                  className={`flex-1 justify-center py-2.5 text-[12.5px] disabled:opacity-50 ${req.danger ? "rounded-full bg-rose-soft font-extrabold text-white" : "btn-triboon"}`}>
                  {req.confirmLabel ?? "تأیید"}
                </button>
                <button type="button" autoFocus={!req.reason && !!req.danger} onClick={() => close(null)} className="btn-ghost px-5 py-2.5 text-[12.5px]">انصراف</button>
              </div>
            )}
          </form>
        )}
      </Modal>
    </Ctx.Provider>
  );
}

/** `const confirm = useConfirm(); if (await confirm({ title, danger: true })) …` */
export function useConfirm() {
  const ask = useContext(Ctx);
  if (!ask) throw new Error("useConfirm outside ConfirmProvider");
  return {
    /** تأیید ساده؛ true یا false */
    yes: async (r: Omit<Request, "choices" | "reason">) => (await ask(r)) === true,
    /** چند گزینه؛ مقدار گزینه یا null (انصراف) */
    choose: async (r: Request & { choices: Choice[] }) => { const a = await ask(r); return typeof a === "string" ? a : null; },
    /** با دلیل الزامی؛ متن دلیل یا null */
    reason: async (r: Request & { reason: NonNullable<Request["reason"]> }) => { const a = await ask(r); return typeof a === "string" ? a : null; },
  };
}
