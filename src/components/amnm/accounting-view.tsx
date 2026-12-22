"use client";

// ─── Accounting & Finance — accounts, ledger, statements, income (Part 7) ─────
import { useCallback, useEffect, useState } from "react";
import { ArrowLeftRight, Landmark, Loader2, Plus, TrendingUp, Wallet } from "lucide-react";
import { toast } from "sonner";
import { useAmnm } from "@/lib/store";
import { fmtDate, parseToPaisa, todayISO, uuid } from "@/lib/money";
import { PageHeader, SectionCard, EmptyState, Money, LoadingBlock, Field, inputCls, StatCard, StatusPill } from "./ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface Account { id: string; name: string; kind: string; bankName?: string; balancePaisa: number }
interface IncomeRow { id: string; date: string; customerName: string; description: string; amountPaisa: number; method: string }

export function AccountingView() {
  const { activeSiteId } = useAmnm();
  const [tab, setTab] = useState<"income" | "accounts" | "trial" | "cashflow">("income");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [summary, setSummary] = useState<{ cashPaisa: number; bankPaisa: number } | null>(null);
  const [incomes, setIncomes] = useState<IncomeRow[]>([]);
  const [incomeTotal, setIncomeTotal] = useState(0);
  const [trial, setTrial] = useState<{ lines: { accountCode: string; debitPaisa: number; creditPaisa: number }[]; totals: { debitPaisa: number; creditPaisa: number; balanced: boolean } } | null>(null);
  const [cashflow, setCashflow] = useState<{ inflowPaisa: number; outflowPaisa: number; netPaisa: number; byMonth: { month: string; inPaisa: number; outPaisa: number }[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [addingIncome, setAddingIncome] = useState(false);
  const [addingAccount, setAddingAccount] = useState(false);
  const [transferring, setTransferring] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [acc, inc] = await Promise.all([
        fetch("/api/finance/accounts", { cache: "no-store" }).then((r) => r.json()),
        fetch(`/api/finance/income${activeSiteId ? `?siteId=${activeSiteId}` : ""}`, { cache: "no-store" }).then((r) => r.json()),
      ]);
      setAccounts(acc.items ?? []);
      setSummary(acc.summary ?? null);
      setIncomes(inc.items ?? []);
      setIncomeTotal(inc.summary?.totalPaisa ?? 0);
      if (tab === "trial") {
        const t = await fetch("/api/finance/ledger?statement=trial").then((r) => r.json());
        setTrial(t);
      }
      if (tab === "cashflow") {
        const c = await fetch("/api/finance/ledger?statement=cashflow").then((r) => r.json());
        setCashflow(c);
      }
    } finally {
      setLoading(false);
    }
  }, [activeSiteId, tab]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 30);
    return () => window.clearTimeout(t);
  }, [load]);

  return (
    <div className="animate-in">
      <PageHeader
        icon={<Wallet className="size-5" />}
        title="Accounting & Finance"
        subtitle="Double-entry books — every posting balanced"
        actions={
          <div className="flex gap-2">
            <Button variant="outline" className="h-10 rounded-xl text-[13px]" onClick={() => setTransferring(true)}><ArrowLeftRight className="size-4" /> Transfer</Button>
            <Button className="ios-press h-10 rounded-xl bg-primary px-4 text-[14px] font-semibold" onClick={() => setAddingIncome(true)}><Plus className="size-4.5" /> Income</Button>
          </div>
        }
      />

      {summary && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Cash" value={<Money paisa={summary.cashPaisa} compact />} tone="navy" />
          <StatCard label="Bank" value={<Money paisa={summary.bankPaisa} compact />} tone="navy" />
          <StatCard label="Revenue (site)" value={<Money paisa={incomeTotal} compact />} tone="gold" />
          <StatCard label="Accounts" value={String(accounts.length)} />
        </div>
      )}

      <div className="mb-4 grid h-10 grid-cols-4 rounded-xl border bg-muted/60 p-1 sm:w-[480px]">
        {(["income", "accounts", "trial", "cashflow"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={`rounded-lg text-[12.5px] font-semibold capitalize transition ${tab === t ? "bg-primary text-primary-foreground shadow" : "text-muted-foreground"}`}>
            {t === "trial" ? "Trial balance" : t === "cashflow" ? "Cash flow" : t}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingBlock rows={4} />
      ) : (
        <>
          {tab === "income" && (
            <SectionCard title="Income records" description="Revenue received, posted to the ledger">
              {incomes.length === 0 ? (
                <EmptyState icon={<TrendingUp className="size-6" />} title="No income recorded" hint="Record customer payments and other revenue." />
              ) : (
                <div className="space-y-2">
                  {incomes.map((i) => (
                    <div key={i.id} className="flex items-center gap-3 rounded-xl border bg-background/60 p-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-semibold text-foreground">{i.customerName || "Income"}</p>
                        <p className="truncate text-[12.5px] text-muted-foreground">{fmtDate(i.date)} · {i.method} · {i.description}</p>
                      </div>
                      <Money paisa={i.amountPaisa} className="text-[15px] font-bold text-emerald-700 dark:text-emerald-400" />
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          )}

          {tab === "accounts" && (
            <SectionCard title="Cash & bank accounts" description="Live balances from the general ledger"
              actions={<Button variant="outline" size="sm" className="h-8 rounded-lg text-[12.5px]" onClick={() => setAddingAccount(true)}><Plus className="size-3.5" /> New account</Button>}>
              {accounts.length === 0 ? (
                <EmptyState icon={<Landmark className="size-6" />} title="No accounts" hint="Create a cash or bank account to start posting payments." />
              ) : (
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {accounts.map((a) => (
                    <div key={a.id} className="rounded-2xl border bg-background/60 p-4">
                      <div className="flex items-center justify-between">
                        <p className="text-[14px] font-bold text-foreground">{a.name}</p>
                        <StatusPill status={a.kind} />
                      </div>
                      {a.bankName && <p className="mt-0.5 text-[12px] text-muted-foreground">{a.bankName}</p>}
                      <Money paisa={a.balancePaisa} className="tabular mt-2 block text-[18px] font-bold text-foreground" />
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          )}

          {tab === "trial" && trial && (
            <SectionCard title="Trial balance" description={`Debit = Credit: ${trial.totals.balanced ? "BALANCED ✓" : "NOT BALANCED"}`}>
              <div className="ios-scroll overflow-x-auto">
                <table className="am-table min-w-[420px]">
                  <thead><tr><th>Account</th><th className="text-right">Debit</th><th className="text-right">Credit</th></tr></thead>
                  <tbody>
                    {trial.lines.map((l) => (
                      <tr key={l.accountCode}>
                        <td className="font-medium">{l.accountCode}</td>
                        <td className="text-right"><Money paisa={l.debitPaisa} /></td>
                        <td className="text-right"><Money paisa={l.creditPaisa} /></td>
                      </tr>
                    ))}
                    <tr className="font-bold">
                      <td>Totals</td>
                      <td className="text-right"><Money paisa={trial.totals.debitPaisa} /></td>
                      <td className="text-right"><Money paisa={trial.totals.creditPaisa} /></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}

          {tab === "cashflow" && cashflow && (
            <SectionCard title="Cash flow" description="Money in vs out across cash & bank">
              <div className="mb-3 grid grid-cols-3 gap-3">
                <StatCard label="Inflow" value={<Money paisa={cashflow.inflowPaisa} compact />} tone="success" />
                <StatCard label="Outflow" value={<Money paisa={cashflow.outflowPaisa} compact />} tone="danger" />
                <StatCard label="Net" value={<Money paisa={cashflow.netPaisa} compact />} tone="navy" />
              </div>
              {cashflow.byMonth.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-muted-foreground">No cash movement recorded yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {cashflow.byMonth.map((m) => (
                    <div key={m.month} className="flex items-center justify-between rounded-xl border bg-background/60 px-3 py-2 text-[13px]">
                      <span className="font-semibold">{m.month}</span>
                      <span className="tabular text-muted-foreground">in <Money paisa={m.inPaisa} className="font-semibold text-emerald-600" /> · out <Money paisa={m.outPaisa} className="font-semibold text-destructive" /></span>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          )}
        </>
      )}

      {addingIncome && <IncomeEditor siteId={activeSiteId ?? ""} onClose={(d) => { setAddingIncome(false); if (d) void load(); }} />}
      {addingAccount && <AccountEditor onClose={(d) => { setAddingAccount(false); if (d) void load(); }} />}
      {transferring && <TransferEditor accounts={accounts} onClose={(d) => { setTransferring(false); if (d) void load(); }} />}
    </div>
  );
}

function IncomeEditor({ siteId, onClose }: { siteId: string; onClose: (d: boolean) => void }) {
  const [date, setDate] = useState(todayISO());
  const [customerName, setCustomerName] = useState("");
  const [description, setDescription] = useState("");
  const [method, setMethod] = useState("CASH");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    const paisa = parseToPaisa(amount);
    if (paisa <= 0) { toast.error("Enter a valid amount"); return; }
    setBusy(true);
    try {
      const res = await fetch("/api/finance/income", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ siteId, date, customerName, description, method, amountPaisa: paisa, clientUuid: uuid() }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error ?? "Save failed"); return; }
      toast.success("Income recorded & posted");
      onClose(true);
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent className="rounded-3xl sm:max-w-md">
        <DialogHeader><DialogTitle className="text-[16px]">Record income</DialogTitle></DialogHeader>
        <div className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
            <Field label="Method">
              <select value={method} onChange={(e) => setMethod(e.target.value)} className={inputCls}>
                {["CASH", "BANK", "CHEQUE"].map((m) => <option key={m} value={m}>{m === "BANK" ? "Bank Transfer" : m[0] + m.slice(1).toLowerCase()}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Customer"><Input value={customerName} onChange={(e) => setCustomerName(e.target.value)} className={inputCls} placeholder="Who paid?" /></Field>
          <Field label="Description"><Input value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} placeholder="What was the payment for?" /></Field>
          <Field label="Amount (PKR)"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputCls} tabular`} /></Field>
          <Button className="btn-hero h-11 w-full rounded-xl font-bold" onClick={() => void save()} disabled={busy || !amount}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} Record income
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function AccountEditor({ onClose }: { onClose: (d: boolean) => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState("CASH");
  const [bankName, setBankName] = useState("");
  const [opening, setOpening] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const res = await fetch("/api/finance/accounts", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, kind, bankName, openingBalancePaisa: parseToPaisa(opening || "0") }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error ?? "Save failed"); return; }
      toast.success("Account created");
      onClose(true);
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent className="rounded-3xl sm:max-w-md">
        <DialogHeader><DialogTitle className="text-[16px]">New cash/bank account</DialogTitle></DialogHeader>
        <div className="space-y-3.5">
          <Field label="Account name"><Input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="Main Cash / Meezan Current" /></Field>
          <Field label="Type">
            <div className="grid h-10 grid-cols-2 rounded-xl border bg-muted/60 p-1">
              {["CASH", "BANK"].map((k) => (
                <button key={k} type="button" onClick={() => setKind(k)} className={`rounded-lg text-[13px] font-semibold ${kind === k ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>{k === "CASH" ? "Cash" : "Bank"}</button>
              ))}
            </div>
          </Field>
          {kind === "BANK" && <Field label="Bank name"><Input value={bankName} onChange={(e) => setBankName(e.target.value)} className={inputCls} /></Field>}
          <Field label="Opening balance (PKR)"><Input inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} className={`${inputCls} tabular`} placeholder="0" /></Field>
          <Button className="btn-hero h-11 w-full rounded-xl font-bold" onClick={() => void save()} disabled={busy || name.length < 2}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} Create account
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function TransferEditor({ accounts, onClose }: { accounts: Account[]; onClose: (d: boolean) => void }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    const paisa = parseToPaisa(amount);
    if (!from || !to || from === to) { toast.error("Pick two different accounts"); return; }
    if (paisa <= 0) { toast.error("Enter a valid amount"); return; }
    setBusy(true);
    try {
      const res = await fetch("/api/finance/accounts", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fromAccountId: from, toAccountId: to, amountPaisa: paisa }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error ?? "Transfer failed"); return; }
      toast.success("Transfer posted (balanced)");
      onClose(true);
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent className="rounded-3xl sm:max-w-md">
        <DialogHeader><DialogTitle className="text-[16px]">Transfer between accounts</DialogTitle></DialogHeader>
        <div className="space-y-3.5">
          <Field label="From">
            <select value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls}>
              <option value="">— select —</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.kind})</option>)}
            </select>
          </Field>
          <Field label="To">
            <select value={to} onChange={(e) => setTo(e.target.value)} className={inputCls}>
              <option value="">— select —</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.kind})</option>)}
            </select>
          </Field>
          <Field label="Amount (PKR)"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputCls} tabular`} /></Field>
          <Button className="btn-hero h-11 w-full rounded-xl font-bold" onClick={() => void save()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} Post transfer
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
