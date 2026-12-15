import { DevPanel } from "./components/DevPanel";
import { AnimatePresence, motion } from "framer-motion";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useSearchParams } from "react-router";
import { Compass } from "lucide-react";
import { homePath, type Permission } from "@triboon/shared";
import { AppProvider } from "./lib/store";
import { RequireAuth, useCan, useMe } from "./lib/auth";
import { Shell } from "./components/Shell";
import Dashboard from "./components/Dashboard";
import Pipeline, { LeadLayer } from "./components/Pipeline";
import RequestsPage from "./pages/Requests";
import RequestDetailPage from "./pages/RequestDetail";
import OAuthConsentPage from "./pages/OAuthConsent";
import LoginPage from "./pages/Login";
import { ForgotPasswordPage, ResetPasswordPage } from "./pages/PasswordReset";
import SettingsPage from "./pages/Settings";
import CallsPage from "./pages/Calls";
import DealsPage from "./pages/Deals";
import ReportsPage from "./pages/Reports";
import { SupplierDetailPage, SuppliersPage } from "./pages/Suppliers";
import { ContactsPage } from "./pages/Contacts";
import { AccountDetailPage, AccountsPage } from "./pages/Accounts";
import PortalPage from "./pages/Portal";
import { ConfirmProvider } from "./components/ConfirmDialog";

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false } },
});

/** صفحه‌ای که نقش کاربر اجازه‌اش را ندارد، به اولین صفحهٔ مجاز می‌رود. */
function Guard({ perm, children }: { perm: Permission; children: React.ReactNode }) {
  const can = useCan();
  const me = useMe();
  if (can(perm)) return <>{children}</>;
  return <Navigate to={homePath(me.role)} replace />;
}

/** آدرس اشتباه یا قدیمی: به‌جای پرش بی‌صدا به داشبورد، توضیح و راه برگشت. */
function NotFound() {
  const { pathname } = useLocation();
  const me = useMe();
  return (
    <div className="glass mx-auto mt-6 max-w-md space-y-3 rounded-3xl p-8 text-center">
      <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-surface text-mist"><Compass size={22} /></span>
      <h2 className="text-[16px] font-black text-navy-deep">این صفحه پیدا نشد</h2>
      <p className="text-[12px] font-bold leading-6 text-mist">آدرس <span dir="ltr" className="ltr font-mono">{pathname}</span> در پنل وجود ندارد یا جابه‌جا شده است.</p>
      <Link to={homePath(me.role)} className="btn-triboon px-5 py-2.5 text-[12.5px]">رفتن به صفحهٔ اصلی</Link>
    </div>
  );
}

/** لینک قدیمی کشف به صفحهٔ همان نیاز می‌رود؛ بدون نیاز، به فهرست نیازها. */
function LegacyDiscoveryRedirect() {
  const [params] = useSearchParams();
  const id = Number(params.get("request"));
  if (Number.isFinite(id) && id > 0) {
    const next = new URLSearchParams(params);
    next.delete("request");
    const q = next.toString();
    return <Navigate to={`/request/${id}${q ? `?${q}` : ""}#discovery`} replace />;
  }
  return <Navigate to="/request" replace />;
}

function Screen() {
  const location = useLocation();
  // زیرمسیرهای تنظیمات انیمیشن صفحه را دوباره اجرا نکنند
  const key = location.pathname.split("/")[1] ?? "";
  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={key}
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -12 }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      >
        <Routes location={location}>
          <Route index element={<Guard perm="dashboard.view"><Dashboard /></Guard>} />
          <Route path="calls" element={<Guard perm="pipeline.work"><CallsPage /></Guard>} />
          <Route path="suppliers" element={<Guard perm="pipeline.work"><SuppliersPage /></Guard>} />
          <Route path="suppliers/:id" element={<Guard perm="pipeline.work"><SupplierDetailPage /></Guard>} />
          <Route path="contacts" element={<Guard perm="suppliers.contacts.view"><ContactsPage /></Guard>} />
          <Route path="deals" element={<Guard perm="deals.view"><DealsPage /></Guard>} />
          <Route path="accounts" element={<Guard perm="accounts.view"><AccountsPage /></Guard>} />
          <Route path="accounts/:id" element={<Guard perm="accounts.view"><AccountDetailPage /></Guard>} />
          <Route path="reports" element={<Guard perm="commissions.view"><ReportsPage /></Guard>} />
          <Route path="request" element={<Guard perm="requests.create"><RequestsPage /></Guard>} />
          <Route path="request/:id" element={<Guard perm="requests.create"><RequestDetailPage /></Guard>} />
          <Route path="discovery" element={<Guard perm="pipeline.work"><LegacyDiscoveryRedirect /></Guard>} />
          <Route path="pipeline" element={<Guard perm="pipeline.work"><Pipeline /></Guard>} />
          <Route path="settings/*" element={<Guard perm="mcp.use"><SettingsPage /></Guard>} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </motion.div>
    </AnimatePresence>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ConfirmProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/p/:token" element={<PortalPage />} />
          <Route path="/oauth/consent" element={<RequireAuth><OAuthConsentPage /></RequireAuth>} />
          <Route path="/*" element={
            <RequireAuth>
              <AppProvider>
                <Shell>
                  <Screen />
                </Shell>
                <LeadLayer />
                <DevPanel />
              </AppProvider>
            </RequireAuth>
          } />
        </Routes>
        </ConfirmProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
