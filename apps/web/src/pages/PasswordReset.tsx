import { useState, type FormEvent, type ReactNode } from "react";
import { motion } from "framer-motion";
import { ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, Mail } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { useMutation } from "@tanstack/react-query";
import { api, ApiError } from "../lib/api";
import { Field, ThemeToggle, TriboonLockup } from "../components/ui";

/** قالب مشترک صفحه‌های بازیابی رمز؛ هم‌شکل صفحهٔ ورود. */
function AuthCard({ subtitle, onSubmit, children }: { subtitle: string; onSubmit: (e: FormEvent) => void; children: ReactNode }) {
  return (
    <div className="relative grid min-h-dvh place-items-center px-4">
      <div className="pointer-events-none fixed inset-0 -z-10">
        <div className="absolute inset-0 bg-grid [mask-image:radial-gradient(ellipse_75%_65%_at_50%_0%,black,transparent)]" />
        <div className="absolute -top-32 left-1/4 h-96 w-96 rounded-full bg-mint/[0.06] blur-3xl" />
      </div>
      <div className="absolute left-4 top-4"><ThemeToggle /></div>
      <motion.form
        onSubmit={onSubmit}
        initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
        className="glass-strong w-full max-w-sm space-y-5 rounded-3xl p-6 sm:p-8"
      >
        <div className="flex flex-col items-center gap-2 pb-1">
          <TriboonLockup />
          <p className="text-[11.5px] font-bold text-mist">{subtitle}</p>
        </div>
        {children}
        <Link to="/login" className="flex items-center justify-center gap-1.5 text-[11.5px] font-extrabold text-mist transition hover:text-navy">
          <ArrowRight size={13} /> بازگشت به ورود
        </Link>
      </motion.form>
    </div>
  );
}

const Notice = ({ children }: { children: ReactNode }) => (
  <p role="status" className="flex items-start gap-2 rounded-xl bg-growth/10 px-3 py-2.5 text-[11.5px] font-bold leading-6 text-growth-deep">
    <CheckCircle2 size={15} className="mt-1 shrink-0" /> <span>{children}</span>
  </p>
);

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const send = useMutation({ mutationFn: () => api<{ ok: boolean; message: string }>("/auth/forgot", { method: "POST", body: { email } }) });
  const err = send.error instanceof ApiError ? send.error : null;
  const submit = (e: FormEvent) => { e.preventDefault(); send.mutate(); };

  return (
    <AuthCard subtitle="فراموشی رمز عبور" onSubmit={submit}>
      {send.data ? <Notice>{send.data.message} (لینک تا ۶۰ دقیقه معتبر است؛ پوشهٔ اسپم را هم ببینید.)</Notice> : (
        <>
          <p className="text-[11.5px] font-bold leading-6 text-mist">ایمیل حساب خود را وارد کنید تا لینک تعیین رمز جدید برایتان ارسال شود.</p>
          <Field label="ایمیل" error={err?.fields?.email}>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus dir="ltr" className="field text-left" required />
          </Field>
          {err && !err.fields && <p role="alert" className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">{err.message}</p>}
          <button type="submit" disabled={send.isPending} className="btn-triboon w-full justify-center py-2.5 text-[13px]">
            <Mail size={15} /> {send.isPending ? "در حال ارسال…" : "ارسال لینک بازیابی"}
          </button>
        </>
      )}
    </AuthCard>
  );
}

export function ResetPasswordPage() {
  const token = useSearchParams()[0].get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const reset = useMutation({ mutationFn: () => api<{ ok: boolean; message: string }>("/auth/reset", { method: "POST", body: { token, password } }) });
  const err = reset.error instanceof ApiError ? reset.error : null;
  const mismatch = confirm !== "" && confirm !== password;
  const submit = (e: FormEvent) => { e.preventDefault(); if (!mismatch) reset.mutate(); };

  return (
    <AuthCard subtitle="تعیین رمز عبور جدید" onSubmit={submit}>
      {reset.data ? (
        <>
          <Notice>{reset.data.message}</Notice>
          <Link to="/login" className="btn-triboon w-full justify-center py-2.5 text-[13px]">ورود</Link>
        </>
      ) : !token ? (
        <p role="alert" className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">
          لینک ناقص است. از صفحهٔ «فراموشی رمز عبور» دوباره درخواست دهید.
        </p>
      ) : (
        <>
          <Field label="رمز عبور جدید" hint="حداقل ۸ کاراکتر" error={err?.fields?.password}>
            <div className="relative">
              <input type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" autoFocus
                dir="ltr" className="field pr-11! text-left" required minLength={8} />
              <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "پنهان کردن رمز" : "نمایش رمز"} aria-pressed={show}
                className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-mist transition hover:bg-surface hover:text-navy">
                {show ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </Field>
          <Field label="تکرار رمز عبور" error={mismatch ? "با رمز بالا یکسان نیست" : undefined}>
            <input type={show ? "text" : "password"} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" dir="ltr" className="field text-left" required />
          </Field>
          {err && !err.fields && <p role="alert" className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">{err.message}</p>}
          <button type="submit" disabled={reset.isPending || mismatch} className="btn-triboon w-full justify-center py-2.5 text-[13px]">
            <KeyRound size={15} /> {reset.isPending ? "در حال ذخیره…" : "ذخیرهٔ رمز جدید"}
          </button>
        </>
      )}
    </AuthCard>
  );
}
