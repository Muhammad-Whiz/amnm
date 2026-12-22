"use client";

// ─── AM&M App Shell — desktop sidebar / mobile bottom nav + site switcher ────
// (brief Part 2: intelligent navigation, role-based visibility, never overwhelm)
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  BarChart3, Bell, BookOpen, Boxes, ChevronDown, ClipboardList, CloudOff,
  FileText, History, LayoutDashboard, LogOut, Menu, Moon, Receipt, RotateCcw,
  Settings, ShieldCheck, Sun, Trash2, Truck, Users, Wallet, X, CircleCheck, Loader2, HardHat, AlertTriangle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useAmnm, can, type View } from "@/lib/store";
import { drainQueue, initOfflineSync, listQueue, removeQueued, type QueuedOp } from "@/lib/offline";
import { Mark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger,
} from "@/components/ui/sheet";

interface NavItem {
  view: View;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  perm?: string;
  group: string;
}

const NAV: NavItem[] = [
  { view: "dashboard", label: "Dashboard", icon: LayoutDashboard, perm: "dashboard.view", group: "Overview" },
  { view: "operations", label: "Daily Sheets", icon: ClipboardList, perm: "sheets.view", group: "Operations" },
  { view: "machines", label: "Excavators", icon: HardHat, perm: "equipment.manage", group: "Operations" },
  { view: "trucks", label: "Dumper & Trucks", icon: Truck, perm: "equipment.manage", group: "Operations" },
  { view: "expenses", label: "Expenses", icon: Receipt, perm: "expenses.view", group: "Finance" },
  { view: "accounting", label: "Accounting", icon: Wallet, perm: "accounting.view", group: "Finance" },
  { view: "suppliers", label: "Suppliers", icon: Boxes, perm: "suppliers.manage", group: "Finance" },
  { view: "receivables", label: "Receivables", icon: CircleCheck, perm: "accounting.view", group: "Finance" },
  { view: "payables", label: "Payables", icon: FileText, perm: "accounting.view", group: "Finance" },
  { view: "employees", label: "Employees", icon: Users, perm: "users.manage", group: "Company" },
  { view: "reports", label: "Reports", icon: BarChart3, perm: "reports.view", group: "Company" },
  { view: "history", label: "History & Records", icon: History, perm: "history.view", group: "Company" },
  { view: "journal", label: "Site Journal", icon: BookOpen, perm: "journal.write", group: "Company" },
  { view: "notifications", label: "Notifications", icon: Bell, group: "Company" },
  { view: "settings", label: "Settings", icon: Settings, group: "Company" },
];

const MOBILE_PRIMARY: View[] = ["dashboard", "operations", "expenses", "accounting"];

interface ConflictItem {
  id: string;
  entityType: string;
  clientUuid: string;
  serverId: string;
  detectedAt: string;
  incoming: Record<string, unknown> | null;
  existing: Record<string, unknown> | null;
  corrupt: boolean;
}

export function AppShell() {
  const { user, org, sites, activeSiteId, setActiveSite, view, setView, theme, setTheme, syncState, pendingSync, logout } =
    useAmnm();
  const [moreOpen, setMoreOpen] = useState(false);
  const [online, setOnline] = useState(true);
  const [syncOpen, setSyncOpen] = useState(false);
  const [queue, setQueue] = useState<QueuedOp[]>([]);
  const [draining, setDraining] = useState(false);
  const [conflicts, setConflicts] = useState<ConflictItem[] | null>(null);
  const [resolving, setResolving] = useState<string | null>(null);

  // Local-first sync engine (brief Part 11)
  useEffect(() => initOfflineSync(), []);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    const sync = () => setOnline(navigator.onLine);
    const t = window.setTimeout(sync, 0); // async initial sync (no cascading render)
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);

  const openSyncManager = () => {
    setSyncOpen(true);
    void listQueue().then(setQueue);
    setConflicts(null);
    fetch("/api/sync/conflicts", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setConflicts(d.items ?? []))
      .catch(() => setConflicts([]));
  };
  const syncNow = async () => {
    setDraining(true);
    await drainQueue();
    setQueue(await listQueue());
    setDraining(false);
  };
  const discard = async (op: QueuedOp) => {
    if (op.id !== undefined) await removeQueued(op.id);
    setQueue(await listQueue());
  };
  const resolveConflict = async (c: ConflictItem, resolution: "KEEP_SERVER" | "ACCEPT_INCOMING") => {
    setResolving(c.id);
    try {
      const res = await fetch(`/api/sync/conflicts?id=${c.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resolution }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success(resolution === "KEEP_SERVER" ? "Server version kept" : "Device version applied");
        setConflicts((prev) => prev?.filter((x) => x.id !== c.id) ?? null);
      } else {
        toast.error(data.error ?? "Resolve failed");
      }
    } finally {
      setResolving(null);
    }
  };

  const visible = useMemo(() => NAV.filter((n) => !n.perm || can(user, n.perm)), [user]);
  const activeSite = sites.find((s) => s.id === activeSiteId);

  const groups = useMemo(() => {
    const map = new Map<string, NavItem[]>();
    for (const item of visible) {
      if (!map.has(item.group)) map.set(item.group, []);
      map.get(item.group)!.push(item);
    }
    return [...map.entries()];
  }, [visible]);

  const mobileMore = visible.filter((n) => !MOBILE_PRIMARY.includes(n.view));
  const activeLabel = NAV.find((n) => n.view === view)?.label ?? "AM&M";

  return (
    <div className="flex min-h-dvh bg-background">
      <AppDecor />

      {/* ── Desktop sidebar (navy) ─────────────────────────────────────────── */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col bg-sidebar pt-safe lg:flex">
        <div className="flex items-center gap-2.5 px-5 pb-5 pt-6">
          <Mark className="size-9 shrink-0" />
          <div className="leading-none">
            <p className="text-[19px] font-extrabold tracking-tight text-white">
              AM<span className="text-[#E9C64F]">&amp;</span>M
            </p>
            <p className="mt-1 text-[8.5px] font-semibold uppercase tracking-[0.22em] text-[#8FA3B8]">
              Abdullah Mine &amp; Minerals
            </p>
          </div>
        </div>

        <nav className="ios-scroll flex-1 overflow-y-auto px-3 pb-4" aria-label="Primary">
          {groups.map(([group, items]) => (
            <div key={group} className="mb-4">
              <p className="px-3 pb-1.5 text-[9.5px] font-bold uppercase tracking-[0.18em] text-white/35">
                {group}
              </p>
              {items.map((item) => (
                <button
                  key={item.view}
                  onClick={() => setView(item.view)}
                  aria-current={view === item.view ? "page" : undefined}
                  className={cn(
                    "ios-press mb-0.5 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13.5px] font-medium transition",
                    view === item.view
                      ? "bg-white/12 text-white shadow-sm"
                      : "text-white/60 hover:bg-white/6 hover:text-white/90"
                  )}
                >
                  <item.icon className={cn("size-4.5", view === item.view && "text-[#E9C64F]")} />
                  {item.label}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="border-t border-white/10 px-4 py-3.5 pb-safe">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-full bg-[#E9C64F]/15 text-[13px] font-bold text-[#E9C64F]">
              {initials(user?.fullName)}
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-[13px] font-semibold text-white">{user?.fullName}</p>
              <p className="truncate text-[11px] text-white/45">
                {user?.isSupreme ? "Supreme Owner" : user?.position || user?.username}
              </p>
            </div>
            <button
              onClick={() => void logout()}
              aria-label="Sign out"
              className="rounded-lg p-2 text-white/50 transition hover:bg-white/10 hover:text-white"
            >
              <LogOut className="size-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* ── Main column ────────────────────────────────────────────────────── */}
      <div className="flex min-h-dvh w-full flex-col lg:pl-[248px]">
        {/* Header */}
        <header className="glass sticky top-0 z-20 border-b pt-safe">
          <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4">
            {/* Mobile brand */}
            <div className="flex items-center gap-2 lg:hidden">
              <Mark className="size-7" />
              <span className="text-[16px] font-extrabold tracking-tight text-foreground">
                AM<span className="text-gold">&amp;</span>M
              </span>
            </div>

            <h1 className="hidden text-[15px] font-bold tracking-tight text-foreground lg:block">
              {activeLabel}
            </h1>

            <div className="flex-1" />

            {/* Site switcher */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="ios-press h-9 max-w-[180px] gap-1.5 rounded-full border-border/70 bg-card/80 px-3.5 text-[12.5px] font-semibold"
                >
                  <span className="size-1.5 shrink-0 rounded-full bg-gold" />
                  <span className="truncate">{activeSite?.name ?? "No site"}</span>
                  <ChevronDown className="size-3.5 shrink-0 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="text-[10.5px] uppercase tracking-wider text-muted-foreground">
                  Mining Sites
                </DropdownMenuLabel>
                {sites.map((s) => (
                  <DropdownMenuItem
                    key={s.id}
                    onClick={() => setActiveSite(s.id)}
                    className={cn("gap-2", s.id === activeSiteId && "bg-accent")}
                  >
                    <span className={cn("size-1.5 rounded-full", s.status === "ACTIVE" ? "bg-emerald-500" : "bg-muted-foreground")} />
                    <span className="flex-1 truncate">{s.name}</span>
                    {s.isDefault && <span className="text-[9px] uppercase tracking-wider text-muted-foreground">default</span>}
                  </DropdownMenuItem>
                ))}
                {sites.length === 0 && (
                  <DropdownMenuItem disabled>No sites yet</DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Sync manager (brief Part 11) */}
            <button
              onClick={openSyncManager}
              aria-live="polite"
              aria-label={`Sync status: ${syncState}, ${pendingSync} pending`}
              title={
                syncState === "error"
                  ? "Sync failed — records saved on device, will retry"
                  : online
                    ? `${pendingSync} record(s) pending sync`
                    : "Offline — records save on this device and sync later"
              }
              className={cn(
                "ios-press flex size-9 items-center justify-center rounded-full",
                !online || syncState === "error"
                  ? "bg-destructive/10 text-destructive"
                  : syncState === "syncing"
                    ? "bg-gold/15 text-gold"
                    : "bg-emerald-600/10 text-emerald-600"
              )}
            >
              {!online ? (
                <CloudOff className="size-4" />
              ) : syncState === "syncing" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : syncState === "error" ? (
                <RotateCcw className="size-4" />
              ) : (
                <ShieldCheck className="size-4" />
              )}
            </button>

            <button
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              aria-label="Toggle theme"
              className="ios-press flex size-9 items-center justify-center rounded-full bg-card/80 text-muted-foreground shadow-sm"
            >
              {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
          </div>
        </header>

        {/* Content */}
        <main className="relative z-10 mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-5 lg:pb-10">
          <ModuleView view={view} />
        </main>

        {/* ── Mobile bottom navigation ───────────────────────────────────── */}
        <nav
          aria-label="Primary mobile"
          className="glass fixed inset-x-0 bottom-0 z-30 border-t pb-safe lg:hidden"
        >
          <div className="mx-auto grid max-w-md grid-cols-5 px-2 pt-1.5 pb-1.5">
            {MOBILE_PRIMARY.map((v) => {
              const item = NAV.find((n) => n.view === v)!;
              return (
                <button
                  key={v}
                  onClick={() => setView(v)}
                  aria-current={view === v ? "page" : undefined}
                  className={cn(
                    "ios-press flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold",
                    view === v ? "text-primary dark:text-gold" : "text-muted-foreground"
                  )}
                >
                  <item.icon className="size-5" />
                  {shortLabel(item.label)}
                </button>
              );
            })}
            <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
              <SheetTrigger asChild>
                <button
                  className={cn(
                    "ios-press flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold",
                    mobileMore.some((n) => n.view === view) ? "text-primary dark:text-gold" : "text-muted-foreground"
                  )}
                >
                  <Menu className="size-5" />
                  More
                </button>
              </SheetTrigger>
              <SheetContent side="bottom" className="rounded-t-3xl px-0 pt-2">
                <SheetHeader className="px-5 pb-2 pt-1">
                  <SheetTitle className="text-left text-[15px]">All modules</SheetTitle>
                </SheetHeader>
                <div className="ios-scroll grid max-h-[60vh] grid-cols-3 gap-2 overflow-y-auto px-5 pb-8">
                  {mobileMore.map((item) => (
                    <button
                      key={item.view}
                      onClick={() => {
                        setView(item.view);
                        setMoreOpen(false);
                      }}
                      className={cn(
                        "ios-press flex flex-col items-center gap-2 rounded-2xl border p-3.5 text-center text-[11.5px] font-semibold",
                        view === item.view ? "border-primary/40 bg-primary/6 text-primary dark:text-gold" : "border-border bg-card text-foreground"
                      )}
                    >
                      <item.icon className="size-5" />
                      {shortLabel(item.label)}
                    </button>
                  ))}
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </nav>
      </div>

      {/* ── Sync manager dialog ─────────────────────────────────────────── */}
      <Dialog open={syncOpen} onOpenChange={setSyncOpen}>
        <DialogContent className="rounded-3xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[16px]">Sync &amp; offline queue</DialogTitle>
            <DialogDescription className="text-[12.5px]">
              {online
                ? "You are online. Queued records send automatically."
                : "You are offline. Records keep saving on this device and send when the connection returns."}
            </DialogDescription>
          </DialogHeader>
          <div className="ios-scroll max-h-[50vh] space-y-2 overflow-y-auto">
            {conflicts !== null && conflicts.length > 0 && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3">
                <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-amber-600">
                  <AlertTriangle className="size-3.5" />
                  {conflicts.length} conflict{conflicts.length > 1 ? "s" : ""} need a decision
                </p>
                {conflicts.map((c) => (
                  <div key={c.id} className="mt-2 rounded-lg border bg-card p-2.5">
                    <p className="text-[12px] font-semibold">{c.entityType} · saved {new Date(c.detectedAt).toLocaleString()}</p>
                    <div className="mt-1.5 grid grid-cols-2 gap-2 text-[11px]">
                      <div className="rounded-md bg-muted/60 p-1.5">
                        <p className="font-bold text-muted-foreground">On server</p>
                        <p className="tabular">{c.existing ? conflictSummary(c.existing) : "—"}</p>
                      </div>
                      <div className="rounded-md bg-gold/10 p-1.5">
                        <p className="font-bold text-muted-foreground">From device</p>
                        <p className="tabular">{c.incoming ? conflictSummary(c.incoming) : "—"}</p>
                      </div>
                    </div>
                    {c.corrupt || c.entityType === "DailySheet" ? (
                      <p className="mt-1.5 text-[10.5px] text-muted-foreground">
                        {c.entityType === "DailySheet"
                          ? "Sheets are server-computed — edit it in Operations instead of overwriting."
                          : "Evidence unreadable — edit the record manually in its module."}
                      </p>
                    ) : null}
                    <div className="mt-2 flex gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 flex-1 rounded-lg text-[11px]"
                        disabled={resolving === c.id}
                        onClick={() => void resolveConflict(c, "KEEP_SERVER")}
                      >
                        Keep server
                      </Button>
                      <Button
                        size="sm"
                        className="h-7 flex-1 rounded-lg text-[11px] font-semibold"
                        disabled={resolving === c.id || c.corrupt || c.entityType === "DailySheet"}
                        onClick={() => void resolveConflict(c, "ACCEPT_INCOMING")}
                      >
                        {resolving === c.id ? <Loader2 className="size-3 animate-spin" /> : null}
                        Use device version
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {queue.length === 0 && (conflicts === null || conflicts.length === 0) && (
              <p className="rounded-xl border border-dashed p-4 text-center text-[13px] text-muted-foreground">
                All caught up — nothing pending.
              </p>
            )}
            {queue.map((op) => (
              <div key={op.id} className="rounded-xl border p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px] font-semibold capitalize">
                    {op.kind} · {op.method === "POST" ? "new" : "update"}
                  </p>
                  <button
                    onClick={() => void discard(op)}
                    className="rounded-md p-1.5 text-destructive hover:bg-destructive/10"
                    aria-label={`Discard queued ${op.kind}`}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Saved {op.createdAt ? new Date(op.createdAt).toLocaleTimeString() : ""} · {op.tries} attempt(s)
                </p>
                {op.lastError && (
                  <p className="mt-1 rounded-lg bg-destructive/8 px-2 py-1 text-[11.5px] font-medium text-destructive">
                    {op.lastError}
                  </p>
                )}
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" className="h-10 flex-1 rounded-xl" onClick={() => setSyncOpen(false)}>
              Close
            </Button>
            <Button
              className="btn-hero h-10 flex-1 rounded-xl font-semibold"
              onClick={() => void syncNow()}
              disabled={draining || !online || queue.length === 0}
            >
              {draining ? <Loader2 className="size-4 animate-spin" /> : null}
              {draining ? "Syncing…" : `Sync now (${queue.length})`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function shortLabel(label: string): string {
  const map: Record<string, string> = {
    "Daily Sheets": "Sheets",
    "Dumper & Trucks": "Trucks",
    "History & Records": "History",
    "Site Journal": "Journal",
    Receivables: "Receive",
    Payables: "Pay",
    Excavators: "Rigs",
    Notifications: "Alerts",
  };
  return map[label] ?? label;
}

function initials(name?: string): string {
  if (!name) return "?";
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function conflictSummary(o: Record<string, unknown>): string {
  const parts: string[] = [];
  if (typeof o.date === "string") parts.push(o.date);
  if (typeof o.amountPaisa === "number") parts.push(`PKR ${(o.amountPaisa / 100).toLocaleString()}`);
  if (typeof o.category === "string" && o.category) parts.push(o.category);
  if (typeof o.shift === "string") parts.push(o.shift);
  if (typeof o.method === "string" && o.method) parts.push(o.method);
  if (typeof o.paidTo === "string" && o.paidTo) parts.push(o.paidTo);
  if (typeof o.customerName === "string" && o.customerName) parts.push(o.customerName);
  if (typeof o.number === "string" && o.number) parts.push(o.number);
  return parts.slice(0, 3).join(" · ") || "—";
}

function AppDecor() {
  return <div aria-hidden className="app-decor" />;
}

// ─── Module router (lazy, per-module chunks) ─────────────────────────────────
import dynamic from "next/dynamic";

const Loading = () => (
  <div className="flex items-center justify-center py-24">
    <Loader2 className="size-6 animate-spin text-muted-foreground" />
  </div>
);

const DashboardView = dynamic(() => import("./dashboard-view").then((m) => m.DashboardView), { loading: Loading });
const OperationsView = dynamic(() => import("./operations-view").then((m) => m.OperationsView), { loading: Loading });
const EquipmentView = dynamic(() => import("./equipment-view").then((m) => m.EquipmentView), { loading: Loading });
const ExpensesView = dynamic(() => import("./expenses-view").then((m) => m.ExpensesView), { loading: Loading });
const AccountingView = dynamic(() => import("./accounting-view").then((m) => m.AccountingView), { loading: Loading });
const SuppliersView = dynamic(() => import("./parties-view").then((m) => m.SuppliersView), { loading: Loading });
const InvoicesView = dynamic(() => import("./invoices-view").then((m) => m.InvoicesView), { loading: Loading });
const EmployeesView = dynamic(() => import("./employees-view").then((m) => m.EmployeesView), { loading: Loading });
const ReportsView = dynamic(() => import("./reports-view").then((m) => m.ReportsView), { loading: Loading });
const HistoryView = dynamic(() => import("./history-view").then((m) => m.HistoryView), { loading: Loading });
const JournalView = dynamic(() => import("./journal-view").then((m) => m.JournalView), { loading: Loading });
const NotificationsView = dynamic(() => import("./notifications-view").then((m) => m.NotificationsView), { loading: Loading });
const SettingsView = dynamic(() => import("./settings-view").then((m) => m.SettingsView), { loading: Loading });

export function ModuleView({ view }: { view: View }) {
  switch (view) {
    case "dashboard": return <DashboardView />;
    case "operations": return <OperationsView />;
    case "machines":
    case "trucks": return <EquipmentView key={view} kind={view === "machines" ? "rigs" : "trucks"} />;
    case "expenses": return <ExpensesView />;
    case "accounting": return <AccountingView />;
    case "suppliers": return <SuppliersView />;
    case "receivables": return <InvoicesView key="RECEIVABLE" kind="RECEIVABLE" />;
    case "payables": return <InvoicesView key="PAYABLE" kind="PAYABLE" />;
    case "employees": return <EmployeesView />;
    case "reports": return <ReportsView />;
    case "history": return <HistoryView />;
    case "journal": return <JournalView />;
    case "notifications": return <NotificationsView />;
    case "settings": return <SettingsView />;
    default: return <DashboardView />;
  }
}
