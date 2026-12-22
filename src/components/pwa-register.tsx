// ─── PWA registration + install prompt handling ──────────────────────────────
"use client";

import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<(v: boolean) => void>();

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    listeners.forEach((fn) => fn(true));
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    listeners.forEach((fn) => fn(false));
  });
}

/** Subscribe to install-ability + expose install() trigger. */
export function usePwaInstall() {
  const [canInstall, setCanInstall] = useState(false);

  useEffect(() => {
    const fn = (v: boolean) => setCanInstall(v);
    listeners.add(fn);
    // async initial sync (avoids sync setState-in-effect + hydration mismatch)
    const t = window.setTimeout(() => setCanInstall(deferredPrompt !== null), 0);
    return () => {
      listeners.delete(fn);
      window.clearTimeout(t);
    };
  }, []);

  const install = async (): Promise<"accepted" | "dismissed" | "unavailable"> => {
    if (!deferredPrompt) return "unavailable";
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") deferredPrompt = null;
    return outcome;
  };

  return { canInstall, install };
}

export function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return; // avoid SW churn in dev
    if (!("serviceWorker" in navigator)) return;
    const t = window.setTimeout(() => {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }, 1200);
    return () => window.clearTimeout(t);
  }, []);
  return null;
}
