"use client";

// ─── AM&M Authentication — premium enterprise login & one-time owner setup ───
// (brief Part 4: beautiful branding, restrained motion, accessible, mobile-first)
import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Eye, EyeOff, KeyRound, Loader2, LogIn, ShieldCheck, AlertTriangle } from "lucide-react";
import { IconTile } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAmnm } from "@/lib/store";

type Mode = "loading" | "login" | "setup" | "unavailable";

export function AuthView() {
  const [mode, setMode] = useState<Mode>("loading");
  const [reason, setReason] = useState<string | null>(null);

  // login form
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsTotp, setNeedsTotp] = useState(false);
  const [totp, setTotp] = useState("");
  const [showRecovery, setShowRecovery] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState("");

  // setup form
  const [setupSecret, setSetupSecret] = useState("");
  const [suUsername, setSuUsername] = useState("");
  const [suPassword, setSuPassword] = useState("");
  const [suEmail, setSuEmail] = useState("");

  const setBoot = useAmnm((s) => s.setBoot);

  useEffect(() => {
    (async () => {
      try {
        const bootRes = await fetch("/api/auth/bootstrap", { cache: "no-store" });
        const boot = await bootRes.json();
        if (boot.available) {
          setMode("setup");
          return;
        }
        if (boot.reason === "Owner already created") {
          setMode("login");
          return;
        }
        setMode("unavailable");
        setReason(boot.reason ?? "Authentication is not configured yet.");
      } catch {
        setMode("unavailable");
        setReason("Cannot reach the AM&M server. Check your connection.");
      }
    })();
  }, []);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          password,
          ...(needsTotp ? { totp } : {}),
          ...(showRecovery && recoveryCode ? { recoveryCode } : {}),
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        await useAmnm.getState().refreshSites();
        setBoot({ authed: true });
        return;
      }
      if (data.needsTotp) {
        setNeedsTotp(true);
        setError("Enter the 6-digit code from your authenticator app.");
        return;
      }
      setError(data.error ?? "Login failed");
    } catch {
      setError("Network error — try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSetup(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/bootstrap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ setupSecret, username: suUsername, password: suPassword, email: suEmail || undefined }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        await useAmnm.getState().refreshSites();
        setBoot({ authed: true });
        return;
      }
      setError(data.error ?? "Setup failed");
    } catch {
      setError("Network error — try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-[#0B1420] px-4">
      {/* Restrained industrial background: slow drifting strata */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(1000px_500px_at_50%_-10%,rgba(35,70,110,0.55),transparent_70%)]" />
        <motion.div
          className="absolute -left-40 top-1/3 h-72 w-[560px] rotate-6 rounded-[3rem] bg-[#12314E]/50 blur-2xl"
          animate={{ x: [0, 40, 0], y: [0, -16, 0] }}
          transition={{ duration: 26, repeat: Infinity, ease: "easeInOut" }}
        />
        <motion.div
          className="absolute -right-32 bottom-10 h-64 w-[480px] -rotate-3 rounded-[3rem] bg-[#2E4A66]/40 blur-2xl"
          animate={{ x: [0, -30, 0], y: [0, 12, 0] }}
          transition={{ duration: 32, repeat: Infinity, ease: "easeInOut" }}
        />
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-[#C9A227]/70 to-transparent" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 24, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 120, damping: 18 }}
        className="relative z-10 w-full max-w-[400px]"
      >
        <div className="mb-7 flex flex-col items-center text-center">
          <IconTile className="size-20 shadow-2xl shadow-black/40" />
          <h1 className="mt-5 text-[34px] font-extrabold leading-none tracking-tight text-white">
            AM<span className="text-[#E9C64F]">&amp;</span>M
          </h1>
          <p className="mt-2.5 text-[10.5px] font-semibold uppercase tracking-[0.34em] text-[#9FB3C8]">
            Abdullah Mine &amp; Minerals
          </p>
        </div>

        <AnimatePresence mode="wait">
          {mode === "loading" && (
            <motion.div key="loading" className="flex justify-center py-10" exit={{ opacity: 0 }}>
              <Loader2 className="size-6 animate-spin text-[#9FB3C8]" />
            </motion.div>
          )}

          {mode === "unavailable" && (
            <motion.div
              key="unavailable"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-2xl border border-white/10 bg-white/5 p-5 text-center"
            >
              <AlertTriangle className="mx-auto mb-3 size-8 text-[#E9C64F]" />
              <p className="text-[15px] font-semibold text-white">Setup required</p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[#9FB3C8]">{reason}</p>
            </motion.div>
          )}

          {mode === "login" && (
            <motion.form
              key="login"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              onSubmit={handleLogin}
              className="rounded-3xl border border-white/10 bg-white/[0.06] p-6 shadow-2xl shadow-black/30 backdrop-blur-xl"
            >
              <h2 className="text-[17px] font-bold text-white">Sign in</h2>
              <p className="mt-0.5 text-[13px] text-[#9FB3C8]">Accounts are issued by the owner only.</p>

              <div className="mt-5 space-y-3.5">
                <div>
                  <Label htmlFor="username" className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#9FB3C8]">
                    Username
                  </Label>
                  <Input
                    id="username"
                    autoCapitalize="none"
                    autoComplete="username"
                    className="mt-1.5 h-11 border-white/15 bg-white/10 text-white placeholder:text-white/35 focus-visible:ring-[#E9C64F]/50"
                    placeholder="e.g. abdullah"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="password" className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#9FB3C8]">
                    Password
                  </Label>
                  <div className="relative">
                    <Input
                      id="password"
                      type={showPw ? "text" : "password"}
                      autoComplete="current-password"
                      className="mt-1.5 h-11 border-white/15 bg-white/10 pr-11 text-white placeholder:text-white/35 focus-visible:ring-[#E9C64F]/50"
                      placeholder="••••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      aria-label={showPw ? "Hide password" : "Show password"}
                      onClick={() => setShowPw((v) => !v)}
                      className="absolute right-3 top-1/2 mt-0.5 -translate-y-1/2 text-white/50 hover:text-white"
                    >
                      {showPw ? <EyeOff className="size-4.5" /> : <Eye className="size-4.5" />}
                    </button>
                  </div>
                </div>

                {needsTotp && !showRecovery && (
                  <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }}>
                    <Label htmlFor="totp" className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#9FB3C8]">
                      Authenticator code
                    </Label>
                    <Input
                      id="totp"
                      inputMode="numeric"
                      maxLength={6}
                      className="tabular mt-1.5 h-11 border-white/15 bg-white/10 text-center text-lg tracking-[0.4em] text-white focus-visible:ring-[#E9C64F]/50"
                      placeholder="000000"
                      value={totp}
                      onChange={(e) => setTotp(e.target.value.replace(/\D/g, ""))}
                    />
                  </motion.div>
                )}

                {showRecovery && (
                  <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }}>
                    <Label htmlFor="rc" className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#9FB3C8]">
                      Recovery code
                    </Label>
                    <Input
                      id="rc"
                      className="mt-1.5 h-11 border-white/15 bg-white/10 font-mono text-white focus-visible:ring-[#E9C64F]/50"
                      placeholder="XXXX-XXXX-XXXX-XXXX"
                      value={recoveryCode}
                      onChange={(e) => setRecoveryCode(e.target.value)}
                    />
                  </motion.div>
                )}
              </div>

              {error && (
                <p className="mt-3.5 rounded-xl border border-[#E9C64F]/30 bg-[#E9C64F]/10 px-3 py-2 text-[13px] font-medium text-[#E9C64F]">
                  {error}
                </p>
              )}

              <Button
                type="submit"
                disabled={busy}
                className="mt-5 h-12 w-full rounded-xl bg-[#E9C64F] text-[15px] font-bold text-[#182430] shadow-lg shadow-[#E9C64F]/20 transition hover:bg-[#F1D36A]"
              >
                {busy ? <Loader2 className="size-4.5 animate-spin" /> : <LogIn className="size-4.5" />}
                {busy ? "Verifying…" : "Sign in to AM&M"}
              </Button>

              <div className="mt-3.5 flex items-center justify-center gap-4 text-[12px] text-[#9FB3C8]">
                {needsTotp && !showRecovery && (
                  <button type="button" className="underline-offset-2 hover:underline" onClick={() => setShowRecovery(true)}>
                    Use a recovery code
                  </button>
                )}
                {showRecovery && (
                  <button type="button" className="underline-offset-2 hover:underline" onClick={() => setShowRecovery(false)}>
                    Use authenticator instead
                  </button>
                )}
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="size-3.5" /> Secured session
                </span>
              </div>
            </motion.form>
          )}

          {mode === "setup" && (
            <motion.form
              key="setup"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              onSubmit={handleSetup}
              className="rounded-3xl border border-white/10 bg-white/[0.06] p-6 shadow-2xl shadow-black/30 backdrop-blur-xl"
            >
              <div className="flex items-center gap-2.5">
                <KeyRound className="size-5 text-[#E9C64F]" />
                <h2 className="text-[17px] font-bold text-white">One-time owner setup</h2>
              </div>
              <p className="mt-1 text-[13px] leading-relaxed text-[#9FB3C8]">
                Create the Supreme Owner account for <span className="font-semibold text-white">Abdullah Mughal</span>.
                This form disables itself permanently after setup.
              </p>

              <div className="mt-5 space-y-3.5">
                <div>
                  <Label htmlFor="secret" className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#9FB3C8]">
                    Setup secret
                  </Label>
                  <Input
                    id="secret"
                    type="password"
                    autoComplete="off"
                    className="mt-1.5 h-11 border-white/15 bg-white/10 text-white placeholder:text-white/35"
                    placeholder="From the SETUP_SECRET environment variable"
                    value={setupSecret}
                    onChange={(e) => setSetupSecret(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="su-username" className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#9FB3C8]">
                    Owner username
                  </Label>
                  <Input
                    id="su-username"
                    autoCapitalize="none"
                    className="mt-1.5 h-11 border-white/15 bg-white/10 text-white placeholder:text-white/35"
                    placeholder="e.g. abdullah"
                    value={suUsername}
                    onChange={(e) => setSuUsername(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="su-email" className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#9FB3C8]">
                    Email <span className="normal-case text-white/40">(optional)</span>
                  </Label>
                  <Input
                    id="su-email"
                    type="email"
                    className="mt-1.5 h-11 border-white/15 bg-white/10 text-white placeholder:text-white/35"
                    placeholder="owner@abdullahmine.pk"
                    value={suEmail}
                    onChange={(e) => setSuEmail(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="su-password" className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#9FB3C8]">
                    Strong password
                  </Label>
                  <Input
                    id="su-password"
                    type="password"
                    autoComplete="new-password"
                    className="mt-1.5 h-11 border-white/15 bg-white/10 text-white placeholder:text-white/35"
                    placeholder="10+ chars • letter • number • symbol"
                    value={suPassword}
                    onChange={(e) => setSuPassword(e.target.value)}
                    required
                  />
                  <p className="mt-1.5 text-[11.5px] text-white/40">
                    Minimum 10 characters with a letter, a number and a symbol.
                  </p>
                </div>
              </div>

              {error && (
                <p className="mt-3.5 rounded-xl border border-[#E9C64F]/30 bg-[#E9C64F]/10 px-3 py-2 text-[13px] font-medium text-[#E9C64F]">
                  {error}
                </p>
              )}

              <Button
                type="submit"
                disabled={busy}
                className="mt-5 h-12 w-full rounded-xl bg-[#E9C64F] text-[15px] font-bold text-[#182430] shadow-lg shadow-[#E9C64F]/20 transition hover:bg-[#F1D36A]"
              >
                {busy ? <Loader2 className="size-4.5 animate-spin" /> : <ShieldCheck className="size-4.5" />}
                {busy ? "Creating owner…" : "Create Supreme Owner account"}
              </Button>
            </motion.form>
          )}
        </AnimatePresence>

        <p className="mt-6 text-center text-[11px] tracking-wide text-white/35">
          AM&M Operations &amp; Financial Management · v1.0
        </p>
      </motion.div>
    </div>
  );
}
