"use client";

// ─── Administration & Settings center (brief Part 16) ─────────────────────────
import { useCallback, useEffect, useState } from "react";
import {
  Building2, KeyRound, Loader2, LogOut, Plus, Save, Settings as SettingsIcon,
  ShieldCheck, Smartphone, RefreshCcw, Trash2, UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { useAmnm } from "@/lib/store";
import { parseToPaisa } from "@/lib/money";
import { PageHeader, SectionCard, Field, inputCls, Money, LoadingBlock } from "./ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface Signatories { fariqAwal: string; fariqDom: string; supervisor: string; operator: string }
interface SessionRow { id: string; device: string; ip: string; createdAt: string; lastSeenAt: string; current?: boolean }

export function SettingsView() {
  const { user, logout } = useAmnm();
  const [tab, setTab] = useState<"company" | "security">("company");
  const [settings, setSettings] = useState<Record<string, unknown> | null>(null);
  const [sign, setSign] = useState<Signatories>({ fariqAwal: "", fariqDom: "", supervisor: "", operator: "" });
  const [categories, setCategories] = useState<string[]>([]);
  const [newCategory, setNewCategory] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  // security state
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [twoFa, setTwoFa] = useState<{ enabled: boolean; secret?: string; otpauthUrl?: string; code?: string }>({ enabled: false });
  const [totpCode, setTotpCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  const loadCompany = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/settings", { cache: "no-store" });
      const data = await res.json();
      setSettings(data.settings ?? {});
      const s = data.settings?.signatories as Signatories | undefined;
      if (s) setSign(s);
      setCategories((data.settings?.expenseCategories as string[]) ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSecurity = useCallback(async () => {
    const [s, t] = await Promise.all([
      fetch("/api/auth/sessions").then((r) => r.json()),
      fetch("/api/auth/me").then((r) => r.json()),
    ]);
    setSessions((s.sessions ?? []).map((x: SessionRow) => ({ ...x, current: x.id === s.currentId })));
    setTwoFa({ enabled: Boolean((t.user as { twoFactorEnabled?: boolean })?.twoFactorEnabled) });
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void loadCompany(), 30);
    return () => window.clearTimeout(t);
  }, [loadCompany]);

  useEffect(() => {
    if (tab === "security") void loadSecurity();
  }, [tab, loadSecurity]);

  async function saveSign() {
    setSaving(true);
    try {
      const res = await fetch("/api/settings?key=signatories", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sign),
      });
      if (!res.ok) { toast.error("Save failed"); return; }
      toast.success("Signatories saved");
    } finally { setSaving(false); }
  }

  async function addCategory() {
    const c = newCategory.trim();
    if (!c) return;
    const next = [...new Set([...categories, c])];
    const res = await fetch("/api/settings?key=expenseCategories", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next),
    });
    if (res.ok) { setCategories(next); setNewCategory(""); toast.success("Category added"); } else toast.error("Failed");
  }

  async function removeCategory(c: string) {
    const next = categories.filter((x) => x !== c);
    const res = await fetch("/api/settings?key=expenseCategories", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next),
    });
    if (res.ok) { setCategories(next); toast.success("Removed"); } else toast.error("Failed");
  }

  async function changePassword() {
    setPwBusy(true);
    try {
      const res = await fetch("/api/auth/password", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: currentPw, newPassword: newPw }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error ?? "Change failed"); return; }
      toast.success("Password changed — other sessions signed out");
      setCurrentPw(""); setNewPw("");
      void loadSecurity();
    } finally { setPwBusy(false); }
  }

  async function revokeSession(id: string) {
    await fetch(`/api/auth/sessions?id=${id}`, { method: "DELETE" });
    toast.success("Session signed out");
    void loadSecurity();
  }

  async function revokeAll() {
    await fetch("/api/auth/sessions?all=1", { method: "DELETE" });
    toast.success("All other devices signed out");
    void loadSecurity();
  }

  async function start2fa() {
    const res = await fetch("/api/auth/2fa", { method: "POST" });
    const data = await res.json();
    setTwoFa({ enabled: false, secret: data.secret, otpauthUrl: data.otpauthUrl });
  }

  async function confirm2fa() {
    const res = await fetch("/api/auth/2fa", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: totpCode }),
    });
    const data = await res.json();
    if (!res.ok) { toast.error(data.error ?? "Invalid code"); return; }
    toast.success("Two-factor authentication enabled");
    setTotpCode("");
    void loadSecurity();
  }

  async function disable2fa() {
    const pw = prompt("Confirm your password to disable 2FA:");
    if (!pw) return;
    const code = prompt("Enter a current authenticator code:");
    if (!code) return;
    const res = await fetch("/api/auth/2fa", {
      method: "DELETE", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: pw, code }),
    });
    const data = await res.json();
    if (!res.ok) { toast.error(data.error ?? "Failed"); return; }
    toast.success("2FA disabled");
    void loadSecurity();
  }

  async function genRecoveryCodes() {
    const pw = prompt("Confirm your password to generate recovery codes:");
    if (!pw) return;
    const res = await fetch("/api/auth/recovery-codes", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: pw }),
    });
    const data = await res.json();
    if (!res.ok) { toast.error(data.error ?? "Failed"); return; }
    setRecoveryCodes(data.codes);
  }

  return (
    <div className="animate-in">
      <PageHeader
        icon={<SettingsIcon className="size-5" />}
        title="Administration & Settings"
        subtitle="Company profile, rates of operation, security and sessions"
      />

      <div className="mb-4 grid h-10 w-[300px] grid-cols-2 rounded-xl border bg-muted/60 p-1">
        {(["company", "security"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={`rounded-lg text-[13px] font-semibold capitalize transition ${tab === t ? "bg-primary text-primary-foreground shadow" : "text-muted-foreground"}`}>
            {t === "company" ? "Company" : "Account Security"}
          </button>
        ))}
      </div>

      {tab === "company" && (
        loading ? <LoadingBlock rows={3} /> : (
          <div className="space-y-5">
            <SectionCard title="Company profile" description="Organization-wide identity">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Company"><Input value="ABdullah Mine & Minerals" disabled className={`${inputCls} opacity-70`} /></Field>
                <Field label="Currency"><Input value="PKR (Rupee)" disabled className={`${inputCls} opacity-70`} /></Field>
              </div>
            </SectionCard>

            <SectionCard title="Sheet signatories" description="Printed on every daily working sheet export">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Fariq Awal"><Input value={sign.fariqAwal} onChange={(e) => setSign((s) => ({ ...s, fariqAwal: e.target.value }))} className={inputCls} /></Field>
                <Field label="Fariq Dom"><Input value={sign.fariqDom} onChange={(e) => setSign((s) => ({ ...s, fariqDom: e.target.value }))} className={inputCls} /></Field>
                <Field label="Supervisor (Jabri)"><Input value={sign.supervisor} onChange={(e) => setSign((s) => ({ ...s, supervisor: e.target.value }))} className={inputCls} /></Field>
                <Field label="Operator sign"><Input value={sign.operator} onChange={(e) => setSign((s) => ({ ...s, operator: e.target.value }))} className={inputCls} /></Field>
              </div>
              <Button className="btn-hero mt-3.5 h-10 rounded-xl px-5 text-[13.5px] font-bold" onClick={() => void saveSign()} disabled={saving}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Save signatories
              </Button>
            </SectionCard>

            <SectionCard title="Expense categories" description="Used in the expense ledger">
              <div className="flex flex-wrap gap-1.5">
                {categories.map((c) => (
                  <span key={c} className="inline-flex items-center gap-1.5 rounded-full border bg-background/70 px-3 py-1.5 text-[12.5px] font-medium">
                    {c}
                    <button aria-label={`Remove ${c}`} onClick={() => void removeCategory(c)} className="text-destructive hover:opacity-70">
                      <Trash2 className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="mt-3 flex gap-2">
                <Input value={newCategory} onChange={(e) => setNewCategory(e.target.value)} className={`${inputCls} max-w-xs`} placeholder="New category name" />
                <Button variant="outline" className="h-10 rounded-xl px-4" onClick={() => void addCategory()}><Plus className="size-4" /> Add</Button>
              </div>
            </SectionCard>

            <SectionCard title="Sites" description="Create, rename or archive mining sites (Administration)">
              <SitesManager />
            </SectionCard>
          </div>
        )
      )}

      {tab === "security" && (
        <div className="space-y-5">
          <SectionCard title="Change password" description="10+ characters with letter, number and symbol">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Current password"><Input type="password" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} className={inputCls} autoComplete="current-password" /></Field>
              <Field label="New password"><Input type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} className={inputCls} autoComplete="new-password" /></Field>
            </div>
            <Button className="btn-hero mt-3.5 h-10 rounded-xl px-5 text-[13.5px] font-bold" onClick={() => void changePassword()} disabled={pwBusy || !currentPw || !newPw}>
              {pwBusy ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />} Update password
            </Button>
          </SectionCard>

          <SectionCard title="Two-factor authentication" description="TOTP authenticator (Google Authenticator, Authy…)">
            {twoFa.enabled ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600/10 px-3 py-1.5 text-[12.5px] font-bold text-emerald-600">
                  <ShieldCheck className="size-4" /> Enabled
                </span>
                <Button variant="outline" className="h-9 rounded-xl text-[13px]" onClick={() => void disable2fa()}>Disable 2FA</Button>
                <Button variant="outline" className="h-9 rounded-xl text-[13px]" onClick={() => void genRecoveryCodes()}>
                  <RefreshCcw className="size-4" /> Generate recovery codes
                </Button>
              </div>
            ) : twoFa.secret ? (
              <div className="space-y-3">
                <p className="text-[13px] text-muted-foreground">Add this secret to your authenticator app, then confirm:</p>
                <code className="block rounded-xl bg-muted px-3 py-2.5 text-[13px] font-bold tracking-wider">{twoFa.secret}</code>
                <div className="flex gap-2">
                  <Input value={totpCode} onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ""))} maxLength={6} className={`${inputCls} tabular max-w-[160px] text-center tracking-[0.3em]`} placeholder="000000" />
                  <Button className="btn-hero h-10 rounded-xl px-5 text-[13.5px] font-bold" onClick={() => void confirm2fa()}>Confirm & enable</Button>
                </div>
              </div>
            ) : (
              <Button className="btn-hero h-10 rounded-xl px-5 text-[13.5px] font-bold" onClick={() => void start2fa()}>
                <Smartphone className="size-4" /> Set up authenticator
              </Button>
            )}
            {recoveryCodes && (
              <div className="mt-4 rounded-2xl border border-gold/40 bg-gold/8 p-4">
                <p className="text-[13px] font-bold text-[#7a6114] dark:text-gold">Recovery codes — shown ONCE. Store them safely:</p>
                <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-[13px] sm:grid-cols-5">
                  {recoveryCodes.map((c) => <span key={c} className="rounded-lg bg-background px-2 py-1.5">{c}</span>)}
                </div>
                <Button variant="outline" size="sm" className="mt-3 h-8 rounded-lg text-[12px]" onClick={() => setRecoveryCodes(null)}>I saved them — hide</Button>
              </div>
            )}
          </SectionCard>

          <SectionCard title="Active sessions" description="Devices signed in to your account"
            actions={<Button variant="outline" size="sm" className="h-8 rounded-lg text-[12.5px]" onClick={() => void revokeAll()}><LogOut className="size-3.5" /> Sign out all others</Button>}>
            <div className="space-y-2">
              {sessions.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 rounded-xl border bg-background/60 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-semibold text-foreground">
                      {s.device.slice(0, 60) || "Unknown device"} {s.current && <span className="ml-1.5 rounded-full bg-emerald-600/10 px-2 py-0.5 text-[10px] font-bold text-emerald-600">THIS DEVICE</span>}
                    </p>
                    <p className="text-[11.5px] text-muted-foreground">{s.ip} · since {s.createdAt.slice(0, 10)}</p>
                  </div>
                  {!s.current && (
                    <Button variant="outline" size="sm" className="h-8 shrink-0 rounded-lg text-[12px]" onClick={() => void revokeSession(s.id)}>Sign out</Button>
                  )}
                </div>
              ))}
            </div>
          </SectionCard>

          <SectionCard title="Session" description="Your account">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[14px] font-bold text-foreground">{user?.fullName}</p>
                <p className="text-[12.5px] text-muted-foreground">@{user?.username} · {user?.isSupreme ? "Supreme Owner" : user?.position}</p>
              </div>
              <Button variant="outline" className="h-10 rounded-xl text-[13.5px] font-semibold" onClick={() => void logout()}>
                <LogOut className="size-4" /> Sign out
              </Button>
            </div>
          </SectionCard>
        </div>
      )}
    </div>
  );
}

// ─── Sites manager (owner-only) ───────────────────────────────────────────────
function SitesManager() {
  const { refreshSites, sites: shellSites, setActiveSite, user } = useAmnm();
  const [sites, setSites] = useState<Array<{ id: string; name: string; location: string | null; status: string; isDefault: boolean }>>(shellSites as never);
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [busy, setBusy] = useState(false);
  void user;

  const reload = useCallback(async () => {
    const res = await fetch("/api/ops/sites", { cache: "no-store" });
    const data = await res.json();
    setSites(data.sites ?? []);
    void refreshSites();
  }, [refreshSites]);

  useEffect(() => {
    const t = window.setTimeout(() => void reload(), 30);
    return () => window.clearTimeout(t);
  }, [reload]);

  async function add() {
    if (name.trim().length < 2) return;
    setBusy(true);
    try {
      const res = await fetch("/api/ops/sites", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, location }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error ?? "Failed"); return; }
      toast.success("Site created");
      setName(""); setLocation("");
      void reload();
    } finally { setBusy(false); }
  }

  async function archive(id: string, status: string) {
    const res = await fetch(`/api/ops/sites?id=${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (res.ok) { toast.success(status === "ARCHIVED" ? "Site archived" : "Site restored"); void reload(); } else toast.error("Failed");
  }

  return (
    <div>
      <div className="space-y-2">
        {sites.map((s) => (
          <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-background/60 px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-[13.5px] font-semibold text-foreground">
                {s.name} {s.isDefault && <span className="ml-1 rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-bold text-[#7a6114] dark:text-gold">DEFAULT</span>}
              </p>
              <p className="text-[11.5px] text-muted-foreground">{s.location || "—"} · {s.status}</p>
            </div>
            <div className="flex gap-1.5">
              <Button variant="outline" size="sm" className="h-8 rounded-lg text-[12px]" onClick={() => { setActiveSite(s.id); toast.success(`Switched to ${s.name}`); }}>Open</Button>
              {s.status === "ACTIVE" ? (
                <Button variant="outline" size="sm" className="h-8 rounded-lg text-[12px]" onClick={() => void archive(s.id, "ARCHIVED")}>Archive</Button>
              ) : (
                <Button variant="outline" size="sm" className="h-8 rounded-lg text-[12px]" onClick={() => void archive(s.id, "ACTIVE")}>Restore</Button>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} className={`${inputCls} max-w-[220px]`} placeholder="New site name" />
        <Input value={location} onChange={(e) => setLocation(e.target.value)} className={`${inputCls} max-w-[180px]`} placeholder="Location (optional)" />
        <Button variant="outline" className="h-10 rounded-xl px-4" onClick={() => void add()} disabled={busy || name.trim().length < 2}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Building2 className="size-4" />} Create site
        </Button>
      </div>
    </div>
  );
}

// keep imports referenced
void UserCheck; void Money; void parseToPaisa;
