import { AnimatePresence, motion } from "framer-motion";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import type { Permission } from "@triboon/shared";
import { AppProvider } from "./lib/store";
import { RequireAuth, useCan } from "./lib/auth";
import { Shell } from "./components/Shell";
import Dashboard from "./components/Dashboard";
import Discovery from "./components/Discovery";
import Pipeline, { LeadLayer } from "./components/Pipeline";
import RequestsPage from "./pages/Requests";
import RequestDetailPage from "./pages/RequestDetail";
import OAuthConsentPage from "./pages/OAuthConsent";
import LoginPage from "./pages/Login";
import SettingsPage from "./pages/Settings";
import CallsPage from "./pages/Calls";
import DealsPage from "./pages/Deals";
import ReportsPage from "./pages/Reports";
import { SupplierDetailPage, SuppliersPage } from "./pages/Suppliers";
import { AccountDetailPage, AccountsPage } from "./pages/Accounts";
import PortalPage from "./pages/Portal";

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false } },
});

/** صفحه‌ای که نقش کاربر اجازه‌اش را ندارد، به اولین صفحهٔ مجاز می‌رود. */
function Guard({ perm, children }: { perm: Permission; children: React.ReactNode }) {
  const can = useCan();
  if (can(perm)) return <>{children}</>;
  return <Navigate to={can("dashboard.view") ? "/" : "/request"} replace />;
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
          <Route path="deals" element={<Guard perm="deals.view"><DealsPage /></Guard>} />
          <Route path="accounts" element={<Guard perm="accounts.view"><AccountsPage /></Guard>} />
          <Route path="accounts/:id" element={<Guard perm="accounts.view"><AccountDetailPage /></Guard>} />
          <Route path="reports" element={<Guard perm="commissions.view"><ReportsPage /></Guard>} />
          <Route path="request" element={<Guard perm="requests.create"><RequestsPage /></Guard>} />
          <Route path="request/:id" element={<Guard perm="requests.create"><RequestDetailPage /></Guard>} />
          <Route path="discovery" element={<Guard perm="pipeline.work"><Discovery /></Guard>} />
          <Route path="pipeline" element={<Guard perm="pipeline.work"><Pipeline /></Guard>} />
          <Route path="settings/*" element={<Guard perm="mcp.use"><SettingsPage /></Guard>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </motion.div>
    </AnimatePresence>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/p/:token" element={<PortalPage />} />
          <Route path="/oauth/consent" element={<RequireAuth><OAuthConsentPage /></RequireAuth>} />
          <Route path="/*" element={
            <RequireAuth>
              <AppProvider>
                <Shell>
                  <Screen />
                </Shell>
                <LeadLayer />
              </AppProvider>
            </RequireAuth>
          } />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
