import { ThumbsDown, Trophy } from "lucide-react";
import { useState } from "react";
import { fa, toman } from "@/lib/format";
import { LOST_REASONS } from "@/lib/data";
import { useApp } from "@/store";
import { Btn, Field, Sheet } from "@/components/ui";

export interface ClosingState {
  leadId: string;
  kind: "won" | "lost";
}

export function OutcomeDialog({
  state,
  onClose,
  onDone,
}: {
  state: ClosingState | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { closeLead, leads, supplier } = useApp();
  const [reasons, setReasons] = useState<string[]>([]);
  const [value, setValue] = useState<number | "">("");
  const [note, setNote] = useState("");

  const lead = leads.find((l) => l.id === state?.leadId);
  const sup = lead ? supplier(lead.supplierId) : undefined;

  const submit = () => {
    if (!state || !lead) return;
    closeLead(lead.id, state.kind, {
      value: state.kind === "won" && value !== "" ? Number(value) : undefined,
      reasons: state.kind === "lost" ? (reasons.length ? reasons : ["دلیل ثبت نشد"]) : undefined,
      note: note || undefined,
    });
    setReasons([]);
    setValue("");
    setNote("");
    onDone();
  };

  return (
    <Sheet
      open={!!state}
      onClose={onClose}
      title={state?.kind === "won" ? "ثبت توافق نهایی" : "ثبت دلیل شکست"}
      subtitle={
        state?.kind === "won"
          ? "این اطلاعات مستقیماً به لیست تهاتر و صورت‌حساب کمیسیون می‌رود"
          : "ثبت دلیل، حافظهٔ سازمانی تهاتر را می‌سازد"
      }
      footer={
        <div className="flex gap-2">
          <Btn className="flex-1" variant={state?.kind === "won" ? "success" : "danger"} onClick={submit}>
            {state?.kind === "won" ? <Trophy size={15} /> : <ThumbsDown size={15} />} ثبت نهایی
          </Btn>
          <Btn variant="ghost" onClick={onClose}>
            انصراف
          </Btn>
        </div>
      }
    >
      {state?.kind === "won" ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[rgba(0,138,118,0.25)] bg-[rgba(0,138,118,0.05)] p-4 text-center">
            <span className="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-full bg-[#008a76] text-white">
              <Trophy size={22} />
            </span>
            <p className="text-sm font-extrabold text-[#006b5c]">توافق {sup?.name} بسته شد</p>
            <p className="mt-1 text-[10.5px] text-mist">
              ثبت در لیست تهاتر · محاسبهٔ کمیسیون · اطلاع به مالی
            </p>
          </div>
          <Field label="مبلغ نهایی توافق" required>
            <input
              type="number"
              className="field ltr text-right"
              value={value === "" ? lead?.value ?? "" : value}
              onChange={(e) => setValue(e.target.value === "" ? "" : Number(e.target.value))}
            />
            <p className="mt-1.5 text-[10px] text-mist">
              {toman(Number(value === "" ? lead?.value ?? 0 : value))}
            </p>
          </Field>
          <Field label="نرخ کمیسیون" hint="از تنظیمات سازمانی">
            <div className="flex flex-wrap gap-1.5">
              {[0, 3, 6].map((v) => (
                <span
                  key={v}
                  className="chip"
                  style={
                    v === 3
                      ? { borderColor: "rgba(200,25,63,0.3)", background: "rgba(200,25,63,0.07)", color: "#c8193f" }
                      : undefined
                  }
                >
                  {fa(v)}٪{v === 3 ? " — پیش‌فرض" : ""}
                </span>
              ))}
            </div>
          </Field>
          <Field label="یادداشت توافق">
            <textarea
              className="field min-h-20 resize-none leading-6"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="شرایط تحویل، زمان‌بندی، توافق‌های جانبی…"
            />
          </Field>
        </div>
      ) : (
        <div className="space-y-4">
          <Field label="دلیل شکست" required hint={`${fa(reasons.length)} مورد`}>
            <div className="flex flex-wrap gap-2">
              {LOST_REASONS.map((r) => {
                const on = reasons.includes(r);
                return (
                  <button
                    key={r}
                    onClick={() => setReasons((p) => (on ? p.filter((x) => x !== r) : [...p, r]))}
                    className="chip transition"
                    style={{
                      background: on ? "rgba(225,29,72,0.08)" : "#fff",
                      borderColor: on ? "rgba(225,29,72,0.3)" : "rgba(0,45,74,0.12)",
                      color: on ? "#e11d48" : "#004557",
                    }}
                  >
                    {on ? "✓" : "+"} {r}
                  </button>
                );
              })}
            </div>
          </Field>
          <Field label="یادداشت">
            <textarea
              className="field min-h-20 resize-none leading-6"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="چه چیزی برای بار بعد باید متفاوت باشد؟"
            />
          </Field>
          <div className="rounded-2xl border border-dashed border-[rgba(0,45,74,0.16)] p-3">
            <p className="text-[10.5px] leading-6 text-mist">
              این تأمین‌کننده از نتایج کشف حذف نمی‌شود؛ در نیازهای بعدیِ همین دسته با برچسب «تاریخچهٔ
              ناموفق» نمایش داده می‌شود.
            </p>
          </div>
        </div>
      )}
    </Sheet>
  );
}
