import { useEffect, useState } from "react";
import { AppProvider, useApp } from "@/store";
import { Shell, type Route } from "@/components/Shell";
import { ToastStack } from "@/components/ui";
import { DashboardScreen } from "@/screens/Dashboard";
import { RequestsScreen } from "@/screens/Requests";
import { DiscoveryScreen } from "@/screens/Discovery";
import { PipelineScreen } from "@/screens/Pipeline";
import { NewRequestScreen } from "@/screens/NewRequest";

type View = Route | "new";

function Router() {
  const { toasts, dismissToast } = useApp();
  const [view, setView] = useState<View>("dashboard");

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [view]);

  const navigate = (r: Route) => setView(r);

  return (
    <>
      <Shell
        active={view === "new" ? "requests" : (view as Route)}
        onNavigate={navigate}
        onNewRequest={() => setView("new")}
      >
        {view === "dashboard" && (
          <DashboardScreen onNavigate={navigate} onNewRequest={() => setView("new")} />
        )}
        {view === "requests" && (
          <RequestsScreen onNavigate={navigate} onNewRequest={() => setView("new")} />
        )}
        {view === "discovery" && <DiscoveryScreen />}
        {view === "pipeline" && <PipelineScreen />}
        {view === "new" && <NewRequestScreen onDone={() => setView("discovery")} />}
      </Shell>

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Router />
    </AppProvider>
  );
}
