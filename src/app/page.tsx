"use client";

// ─── AM&M root — boot sequence: session probe → AuthView | AppShell ─────────
import { useEffect, useState } from "react";
import { useAmnm } from "@/lib/store";
import { AuthView } from "@/components/amnm/auth-view";
import { AppShell } from "@/components/amnm/app-shell";
import { Loader2 } from "lucide-react";

export default function AmnmRoot() {
  const [mounted, setMounted] = useState(false);
  const { authed, setTheme: _t } = useAmnm();
  const refreshSites = useAmnm((s) => s.refreshSites);
  const theme = useAmnm((s) => s.theme);

  // Hydration guard (zustand persist)
  useEffect(() => {
    const t = window.setTimeout(() => setMounted(true), 0);
    return () => window.clearTimeout(t);
  }, []);

  // Apply persisted theme
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  // Probe session once
  useEffect(() => {
    void refreshSites();
  }, [refreshSites]);

  if (!mounted) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#0B1420]">
        <div aria-hidden className="sr-only">Loading AM&M</div>
      </div>
    );
  }

  if (!authed) return <AuthView />;

  return <AppShell />;
}
