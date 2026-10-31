import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, useLocation } from "react-router";
import { can, type Permission, type Role } from "@triboon/shared";
import { api, ApiError, SESSION_EXPIRED } from "./api";
import { TriboonMark } from "../components/ui";

export interface Me { id: string; username: string; name: string; role: Role; organizationId: number | null; impersonator?: { id: string; name: string } }

export const ME_KEY = ["auth", "me"] as const;

export function useMeQuery() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: async () => {
      try {
        return await api<Me>("/auth/me");
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { username: string; password: string }) => api<Me>("/auth/login", { method: "POST", body }),
    onSuccess: (me) => qc.setQueryData(ME_KEY, me),
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>("/auth/logout", { method: "POST" }),
    onSettled: () => {
      qc.clear();
      qc.setQueryData(ME_KEY, null);
    },
  });
}

const MeCtx = createContext<Me | null>(null);

/** کاربر واردشده؛ فقط داخل RequireAuth استفاده شود. */
export function useMe(): Me {
  const me = useContext(MeCtx);
  if (!me) throw new Error("useMe outside RequireAuth");
  return me;
}

export function useCan() {
  const me = useMe();
  return (perm: Permission) => can(me.role, perm);
}

/** برای صفحه‌های عمومی (پورتال طرف‌حساب): کاربر مهمان بدون هیچ مجوزی؛ همان کامپوننت‌ها بدون خطا رندر می‌شوند. */
const GUEST: Me = { id: "guest", username: "guest", name: "مهمان", role: "org_member", organizationId: null };
export function GuestScope({ children }: { children: ReactNode }) {
  return <MeCtx.Provider value={GUEST}>{children}</MeCtx.Provider>;
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { data: me, isPending, isError, refetch } = useMeQuery();
  const location = useLocation();
  const qc = useQueryClient();
  const [expired, setExpired] = useState(false);
  // نشست در سرور تمام شد (۴۰۱ از هر درخواستی): دادهٔ کاربر قبلی پاک و صفحهٔ ورود با پیام باز شود
  useEffect(() => {
    const h = () => {
      if (!qc.getQueryData(ME_KEY)) return;
      setExpired(true);
      qc.clear();
      qc.setQueryData(ME_KEY, null);
    };
    window.addEventListener(SESSION_EXPIRED, h);
    return () => window.removeEventListener(SESSION_EXPIRED, h);
  }, [qc]);

  if (isPending) return <Splash />;
  if (isError)
    return (
      <Splash>
        <p className="text-[12px] font-bold text-mist">ارتباط با سرور برقرار نشد.</p>
        <button onClick={() => refetch()} className="btn-ghost px-4 py-2 text-[12px]">تلاش دوباره</button>
      </Splash>
    );
  if (!me) return <Navigate to="/login" replace state={{ from: location.pathname + location.search, expired }} />;
  return <MeCtx.Provider value={me}>{children}</MeCtx.Provider>;
}

function Splash({ children }: { children?: ReactNode }) {
  return (
    <div className="grid min-h-dvh place-items-center">
      <div className="flex flex-col items-center gap-4">
        <span className="animate-pulse"><TriboonMark size={44} /></span>
        {children}
      </div>
    </div>
  );
}
