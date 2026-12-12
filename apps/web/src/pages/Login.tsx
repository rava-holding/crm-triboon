import { useState, type FormEvent } from "react";
import { motion } from "framer-motion";
import { Eye, EyeOff, LogIn, TimerOff } from "lucide-react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { homePath, type Role } from "@triboon/shared";
import { useLogin, useMeQuery } from "../lib/auth";
import { ApiError } from "../lib/api";
import { Field, ThemeToggle, TriboonLockup } from "../components/ui";

export default function LoginPage() {
  const { data: me } = useMeQuery();
  const login = useLogin();
  const navigate = useNavigate();
  const state = useLocation().state as { from?: string; expired?: boolean } | null;
  const rawFrom = state?.from;
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);

  const loginDest = (role: Role) => (rawFrom && rawFrom !== "/" ? rawFrom : homePath(role));

  if (me) return <Navigate to={loginDest(me.role)} replace />;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate({ username, password }, { onSuccess: (u) => navigate(loginDest(u.role), { replace: true }) });
  };
  const err = login.error instanceof ApiError ? login.error : null;

  return (
    <div className="relative grid min-h-dvh place-items-center px-4">
      <div className="pointer-events-none fixed inset-0 -z-10">
        <div className="absolute inset-0 bg-grid [mask-image:radial-gradient(ellipse_75%_65%_at_50%_0%,black,transparent)]" />
        <div className="absolute -top-32 left-1/4 h-96 w-96 rounded-full bg-mint/[0.06] blur-3xl" />
      </div>
      <div className="absolute left-4 top-4"><ThemeToggle /></div>

      <motion.form
        onSubmit={submit}
        initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
        className="glass-strong w-full max-w-sm space-y-5 rounded-3xl p-6 sm:p-8"
      >
        <div className="flex flex-col items-center gap-2 pb-1">
          <TriboonLockup />
          <p className="text-[11.5px] font-bold text-mist">ورود به پنل تهاتر</p>
        </div>

        {state?.expired && !err && (
          <p role="status" className="flex items-center gap-2 rounded-xl bg-gold/12 px-3 py-2 text-[11.5px] font-bold text-gold-deep">
            <TimerOff size={15} className="shrink-0" /> نشست شما به پایان رسید؛ دوباره وارد شوید تا به همان صفحه برگردید.
          </p>
        )}
        <Field label="نام کاربری" required error={err?.fields?.username}>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus
            dir="ltr" className="field text-left" required />
        </Field>
        <Field label="رمز عبور" required error={err?.fields?.password}>
          <div className="relative">
            <input type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password"
              onKeyUp={(e) => setCaps(e.getModifierState("CapsLock"))} dir="ltr" className="field pr-11! text-left" required />
            <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "پنهان کردن رمز" : "نمایش رمز"} aria-pressed={show}
              className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-mist transition hover:bg-surface hover:text-navy">
              {show ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
          {caps && <p className="mt-1.5 text-[10.5px] font-bold text-gold-deep">Caps Lock روشن است.</p>}
          <Link to="/forgot-password" className="mt-2 inline-block text-[11px] font-extrabold text-mist transition hover:text-navy">فراموشی رمز عبور؟</Link>
        </Field>

        {err && !err.fields && (
          <p role="alert" className="rounded-xl bg-rose-soft/10 px-3 py-2 text-[11.5px] font-bold text-rose-deep">{err.message}</p>
        )}

        <button type="submit" disabled={login.isPending} className="btn-triboon w-full justify-center py-2.5 text-[13px]">
          <LogIn size={15} /> {login.isPending ? "در حال ورود…" : "ورود"}
        </button>
      </motion.form>
    </div>
  );
}
