import React from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { AppProvider, useApp } from "./store";
import { Shell } from "./components/Shell";
import { ToastHost } from "./components/ui";
import { Dashboard } from "./views/Dashboard";
import { RequestWizard } from "./views/RequestWizard";
import { Discovery } from "./views/Discovery";
import { Pipeline } from "./views/Pipeline";

const Router: React.FC = () => {
  const { view } = useApp();
  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={view}
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -10 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      >
        {view === "dashboard" && <Dashboard />}
        {view === "wizard" && <RequestWizard />}
        {view === "discovery" && <Discovery />}
        {view === "pipeline" && <Pipeline />}
      </motion.div>
    </AnimatePresence>
  );
};

export default function App() {
  return (
    <AppProvider>
      <MotionConfig reducedMotion="user">
      <div className="noise relative min-h-dvh">
        {/* تزئینات پس‌زمینه */}
        <div className="pointer-events-none fixed inset-0 -z-10">
          <div className="bg-grid absolute inset-x-0 top-0 h-[420px] opacity-70 [mask-image:linear-gradient(to_bottom,#000,transparent)]" />
          <div className="absolute -top-24 left-[8%] size-[380px] rounded-full bg-mint/[0.06] blur-3xl" />
          <div className="absolute bottom-[10%] right-[4%] size-[320px] rounded-full bg-surface blur-3xl" />
        </div>
        <Shell>
          <Router />
        </Shell>
        <ToastHost />
      </div>
      </MotionConfig>
    </AppProvider>
  );
}
