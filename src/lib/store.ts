"use client";

// ─── AM&M client state — session, active site, navigation, sync status ───────
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export type View =
  | "dashboard"
  | "operations" // daily sheets
  | "machines"
  | "trucks"
  | "expenses"
  | "accounting"
  | "suppliers"
  | "receivables"
  | "payables"
  | "employees"
  | "reports"
  | "history"
  | "journal"
  | "notifications"
  | "settings";

export interface SessionUser {
  id: string;
  username: string;
  fullName: string;
  position: string;
  isSupreme: boolean;
  rolePermissions: string[];
  overrides: { permKey: string; effect: string }[];
  siteIds: string[];
}

export interface OrgInfo {
  id: string;
  name: string;
  shortName: string;
  currency: string;
}

export interface SiteInfo {
  id: string;
  name: string;
  status: string;
  isDefault: boolean;
}

interface AmnmState {
  booted: boolean;
  authed: boolean;
  needsSetup: boolean;
  user: SessionUser | null;
  org: OrgInfo | null;
  sites: SiteInfo[];
  activeSiteId: string | null;
  view: View;
  theme: "light" | "dark";
  syncState: "idle" | "offline" | "syncing" | "synced" | "error";
  pendingSync: number;

  setBoot: (v: Partial<Pick<AmnmState, "authed" | "needsSetup" | "user" | "org" | "sites">>) => void;
  setView: (v: View) => void;
  setActiveSite: (id: string) => void;
  setTheme: (t: "light" | "dark") => void;
  setSync: (s: AmnmState["syncState"], pending?: number) => void;
  refreshSites: () => Promise<void>;
  logout: () => Promise<void>;
}

export const useAmnm = create<AmnmState>()(
  persist(
    (set, get) => ({
      booted: false,
      authed: false,
      needsSetup: false,
      user: null,
      org: null,
      sites: [],
      activeSiteId: null,
      view: "dashboard",
      theme: "light",
      syncState: "idle",
      pendingSync: 0,

      setBoot: (v) => set({ ...v, booted: true }),
      setView: (view) => set({ view }),
      setActiveSite: (activeSiteId) => set({ activeSiteId }),
      setTheme: (theme) => {
        set({ theme });
        if (typeof document !== "undefined") {
          document.documentElement.classList.toggle("dark", theme === "dark");
        }
      },
      setSync: (syncState, pending) =>
        set((s) => ({ syncState, pendingSync: pending ?? s.pendingSync })),

      refreshSites: async () => {
        try {
          const res = await fetch("/api/auth/me", { cache: "no-store" });
          const data = await res.json();
          if (data.authenticated) {
            set({
              authed: true,
              user: data.user,
              org: data.org,
              sites: data.sites,
              activeSiteId:
                get().activeSiteId && data.sites.some((s: SiteInfo) => s.id === get().activeSiteId)
                  ? get().activeSiteId
                  : (data.sites.find((s: SiteInfo) => s.isDefault)?.id ?? data.sites[0]?.id ?? null),
            });
          } else {
            set({ authed: false, user: null });
          }
        } catch {
          set({ authed: false });
        }
      },

      logout: async () => {
        try {
          await fetch("/api/auth/logout", { method: "POST" });
        } catch {
          /* ignore */
        }
        set({ authed: false, user: null, view: "dashboard", activeSiteId: null });
      },
    }),
    {
      name: "amnm-state",
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        activeSiteId: s.activeSiteId,
        view: s.view,
        theme: s.theme,
      }),
    }
  )
);

/** Client-side permission check — UI visibility only; server enforces for real. */
export function can(
  user: SessionUser | null,
  perm: string,
  overrides?: { permKey: string; effect: string }[]
): boolean {
  if (!user) return false;
  const ovr = overrides ?? user.overrides;
  if (ovr.some((o) => o.permKey === perm && o.effect === "DENY")) return false;
  if (ovr.some((o) => o.permKey === perm && o.effect === "ALLOW")) return true;
  if (user.isSupreme) return true;
  return user.rolePermissions.includes("*") || user.rolePermissions.includes(perm);
}
