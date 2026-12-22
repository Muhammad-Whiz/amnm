"use client";

// ─── Employees & Personnel — owner's admin console (brief Part 3) ─────────────
import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, ShieldCheck, Trash2, UserRound, Users } from "lucide-react";
import { toast } from "sonner";
import { useAmnm } from "@/lib/store";
import { fmtDate } from "@/lib/money";
import { PageHeader, SectionCard, EmptyState, StatusPill, LoadingBlock, Field, inputCls } from "./ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface Employee {
  id: string; username: string; fullName: string; email: string | null; phone: string | null;
  position: string; isSupreme: boolean; status: string; twoFactorEnabled: boolean;
  createdAt: string; lastLoginAt: string | null; activeSessions: number;
  role: { id: string; name: string } | null;
  sites: { id: string; name: string }[];
}
interface RolePreset { key: string; label: string; description: string }
interface SiteOpt { id: string; name: string }

export function EmployeesView() {
  const [items, setItems] = useState<Employee[]>([]);
  const [roles, setRoles] = useState<RolePreset[]>([]);
  const [sites, setSites] = useState<SiteOpt[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [u, s] = await Promise.all([
        fetch("/api/users", { cache: "no-store" }).then((r) => r.json()),
        fetch("/api/ops/sites", { cache: "no-store" }).then((r) => r.json()),
      ]);
      setItems(u.users ?? []);
      setRoles(u.roles ?? []);
      setSites(s.sites ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 30);
    return () => window.clearTimeout(t);
  }, [load]);

  async function setStatus(u: Employee, status: string) {
    const res = await fetch(`/api/users?id=${u.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (!res.ok) { toast.error(data.error ?? "Failed"); return; }
    toast.success(status === "SUSPENDED" ? "Account suspended" : "Account reactivated");
    void load();
  }

  async function resetPassword(u: Employee) {
    const pwd = prompt(`New password for ${u.fullName} (10+ chars, letter, number, symbol):`);
    if (!pwd) return;
    const res = await fetch(`/api/users?id=${u.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: pwd }),
    });
    const data = await res.json();
    if (!res.ok) { toast.error(data.error ?? "Failed"); return; }
    toast.success("Password reset — employee must change it at next login");
  }

  async function remove(u: Employee) {
    if (!confirm(`Delete account ${u.username}? This is recoverable from audit.`)) return;
    const res = await fetch(`/api/users?id=${u.id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) { toast.error(data.error ?? "Failed"); return; }
    toast.success("Account deleted");
    void load();
  }

  return (
    <div className="animate-in">
      <PageHeader
        icon={<Users className="size-5" />}
        title="Employees & Personnel"
        subtitle="Accounts, roles, site assignments — permissions enforced server-side"
        actions={
          <Button onClick={() => setAdding(true)} className="ios-press h-10 rounded-xl bg-primary px-4 text-[14px] font-semibold">
            <Plus className="size-4.5" /> New account
          </Button>
        }
      />

      {loading ? (
        <LoadingBlock rows={4} />
      ) : items.length === 0 ? (
        <EmptyState icon={<Users className="size-6" />} title="No employee accounts" hint="Create accounts for supervisors, operators, drivers and accountants." />
      ) : (
        <div className="space-y-2.5">
          {items.map((u) => (
            <div key={u.id} className={`rounded-2xl border bg-card p-4 shadow-sm ${u.isSupreme ? "border-gold/40" : ""}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-3">
                  <span className={`flex size-10 shrink-0 items-center justify-center rounded-full text-[13px] font-bold ${u.isSupreme ? "bg-gold/15 text-[#7a6114] dark:text-gold" : "bg-secondary text-secondary-foreground"}`}>
                    {u.isSupreme ? <ShieldCheck className="size-5" /> : u.fullName.slice(0, 1)}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[15px] font-bold text-foreground">{u.fullName}</p>
                      {u.isSupreme && <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#7a6114] dark:text-gold">Supreme Owner</span>}
                      <StatusPill status={u.status} />
                    </div>
                    <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">
                      @{u.username} · {u.role?.name ?? "No role"} · {u.position || "Staff"}
                      {u.sites.length > 0 && ` · ${u.sites.map((s) => s.name).join(", ")}`}
                    </p>
                    <p className="mt-0.5 text-[11.5px] text-muted-foreground/70">
                      Last login {u.lastLoginAt ? fmtDate(u.lastLoginAt.slice(0, 10)) : "never"} · {u.activeSessions} active session(s) {u.twoFactorEnabled ? "· 2FA on" : ""}
                    </p>
                  </div>
                </div>
                {!u.isSupreme && (
                  <div className="flex flex-wrap gap-1.5">
                    {u.status === "ACTIVE" ? (
                      <Button variant="outline" size="sm" className="h-8 rounded-lg text-[12.5px]" onClick={() => void setStatus(u, "SUSPENDED")}>Suspend</Button>
                    ) : (
                      <Button variant="outline" size="sm" className="h-8 rounded-lg text-[12.5px]" onClick={() => void setStatus(u, "ACTIVE")}>Reactivate</Button>
                    )}
                    <Button variant="outline" size="sm" className="h-8 rounded-lg text-[12.5px]" onClick={() => void resetPassword(u)}>Reset password</Button>
                    <button aria-label="Delete account" onClick={() => void remove(u)} className="rounded-lg p-2 text-destructive hover:bg-destructive/10">
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {adding && <EmployeeEditor roles={roles} sites={sites} onClose={(d) => { setAdding(false); if (d) void load(); }} />}
    </div>
  );
}

function EmployeeEditor({ roles, sites, onClose }: { roles: RolePreset[]; sites: SiteOpt[]; onClose: (d: boolean) => void }) {
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [position, setPosition] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [roleKey, setRoleKey] = useState("SUPERVISOR");
  const [siteIds, setSiteIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const res = await fetch("/api/users", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName, username, password, position, email: email || undefined, phone: phone || undefined, roleKey, siteIds }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error ?? "Create failed"); return; }
      toast.success("Employee account created");
      onClose(true);
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-3xl sm:max-w-md">
        <DialogHeader><DialogTitle className="flex items-center gap-2 text-[16px]"><UserRound className="size-4.5 text-primary" /> New employee account</DialogTitle></DialogHeader>
        <div className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Full name"><Input value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputCls} /></Field>
            <Field label="Username"><Input value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} className={inputCls} placeholder="lowercase" autoCapitalize="none" /></Field>
          </div>
          <Field label="Temporary password" hint="Employee must change it at first login">
            <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} placeholder="10+ chars • letter • number • symbol" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Position"><Input value={position} onChange={(e) => setPosition(e.target.value)} className={inputCls} placeholder="Supervisor" /></Field>
            <Field label="Role">
              <select value={roleKey} onChange={(e) => setRoleKey(e.target.value)} className={inputCls}>
                {roles.filter((r) => r.key !== "SUPREME_OWNER").map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
              </select>
            </Field>
          </div>
          <p className="rounded-xl bg-muted/60 px-3 py-2 text-[12px] text-muted-foreground">
            {roles.find((r) => r.key === roleKey)?.description}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Email (optional)"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} /></Field>
            <Field label="Phone (optional)"><Input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} inputMode="tel" /></Field>
          </div>
          <Field label="Assigned sites">
            <div className="flex flex-wrap gap-1.5">
              {sites.map((s) => {
                const on = siteIds.includes(s.id);
                return (
                  <button key={s.id} type="button"
                    onClick={() => setSiteIds((v) => (on ? v.filter((x) => x !== s.id) : [...v, s.id]))}
                    className={`rounded-full border px-3 py-1.5 text-[12.5px] font-semibold transition ${on ? "border-primary bg-primary/10 text-primary dark:text-gold" : "border-border text-muted-foreground"}`}>
                    {s.name}
                  </button>
                );
              })}
            </div>
          </Field>
          <Button className="btn-hero h-11 w-full rounded-xl font-bold" onClick={() => void save()} disabled={busy || !fullName || !username || password.length < 10}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} Create account
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
