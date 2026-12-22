"use client";

// ─── Receivables / Payables — invoices (Part 7.3-7.4) ─────────────────────────
import { useCallback, useEffect, useState } from "react";
import { CircleCheck, FileText, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAmnm } from "@/lib/store";
import { fmtDate, parseToPaisa, todayISO, uuid } from "@/lib/money";
import { PageHeader, SectionCard, EmptyState, Money, StatusPill, LoadingBlock, Field, inputCls, StatCard } from "./ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface Party { id: string; name: string }
interface Invoice {
  id: string; number: string; description: string; issueDate: string; dueDate: string | null;
  amountPaisa: number; paidPaisa: number; remainingPaisa: number; computedStatus: string;
  supplier?: { name: string } | null; customer?: { name: string } | null;
}

export function InvoicesView({ kind }: { kind: "RECEIVABLE" | "PAYABLE" }) {
  const { activeSiteId } = useAmnm();
  const [items, setItems] = useState<Invoice[]>([]);
  const [summary, setSummary] = useState<{ totalOutstandingPaisa: number; count: number; overdueCount: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [paying, setPaying] = useState<Invoice | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ kind, ...(activeSiteId ? { siteId: activeSiteId } : {}) });
      const res = await fetch(`/api/finance/invoices?${p}`, { cache: "no-store" });
      const data = await res.json();
      setItems(data.items ?? []);
      setSummary(data.summary ?? null);
    } finally {
      setLoading(false);
    }
  }, [kind, activeSiteId]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 30);
    return () => window.clearTimeout(t);
  }, [load]);

  const isAR = kind === "RECEIVABLE";

  async function remove(id: string) {
    const res = await fetch(`/api/finance/invoices?id=${id}`, { method: "DELETE" });
    if (res.ok) { toast.success("Invoice cancelled"); void load(); } else toast.error("Failed");
  }

  return (
    <div className="animate-in">
      <PageHeader
        icon={isAR ? <CircleCheck className="size-5" /> : <FileText className="size-5" />}
        title={isAR ? "Receivables" : "Payables"}
        subtitle={isAR ? "Money owed TO the company" : "Money the company OWES"}
        actions={
          <Button onClick={() => setAdding(true)} disabled={!activeSiteId} className="ios-press h-10 rounded-xl bg-primary px-4 text-[14px] font-semibold">
            <Plus className="size-4.5" /> New invoice
          </Button>
        }
      />

      {summary && (
        <div className="mb-4 grid grid-cols-3 gap-3">
          <StatCard label="Outstanding" value={<Money paisa={summary.totalOutstandingPaisa} compact />} tone={isAR ? "gold" : "danger"} />
          <StatCard label="Invoices" value={String(summary.count)} />
          <StatCard label="Overdue" value={String(summary.overdueCount)} tone={summary.overdueCount > 0 ? "danger" : "default"} />
        </div>
      )}

      {loading ? (
        <LoadingBlock rows={4} />
      ) : items.length === 0 ? (
        <EmptyState icon={<FileText className="size-6" />} title={`No ${isAR ? "receivable" : "payable"} invoices`} hint={isAR ? "Record customer invoices to track what you're owed." : "Record supplier invoices to track what you owe."} />
      ) : (
        <div className="space-y-2">
          {items.map((i) => (
            <div key={i.id} className="rounded-2xl border bg-card p-3.5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[14px] font-bold text-foreground">{i.number || "Invoice"}</p>
                    <StatusPill status={i.computedStatus} />
                  </div>
                  <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">
                    {i.supplier?.name ?? i.customer?.name ?? "—"} · issued {fmtDate(i.issueDate)}{i.dueDate ? ` · due ${fmtDate(i.dueDate)}` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <Money paisa={i.remainingPaisa} className="text-[15px] font-bold text-foreground" />
                  <p className="text-[11px] text-muted-foreground">
                    of <Money paisa={i.amountPaisa} className="font-medium" />
                    {i.paidPaisa > 0 && <> · paid <Money paisa={i.paidPaisa} /></>}
                  </p>
                </div>
              </div>
              <div className="mt-2.5 flex gap-1.5 border-t pt-2.5">
                {i.computedStatus !== "PAID" && i.computedStatus !== "CANCELLED" && (
                  <Button variant="outline" size="sm" className="h-8 rounded-lg text-[12.5px]" onClick={() => setPaying(i)}>
                    Record payment
                  </Button>
                )}
                <button aria-label="Cancel invoice" onClick={() => void remove(i.id)} className="rounded-lg p-2 text-destructive hover:bg-destructive/10">
                  <Trash2 className="size-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {adding && <InvoiceEditor kind={kind} siteId={activeSiteId ?? ""} onClose={(d) => { setAdding(false); if (d) void load(); }} />}
      {paying && <PaymentEditor invoice={paying} onClose={(d) => { setPaying(null); if (d) void load(); }} />}
    </div>
  );
}

function InvoiceEditor({ kind, siteId, onClose }: { kind: "RECEIVABLE" | "PAYABLE"; siteId: string; onClose: (d: boolean) => void }) {
  const [parties, setParties] = useState<Party[]>([]);
  const [partyId, setPartyId] = useState("");
  const [number, setNumber] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [issueDate, setIssueDate] = useState(todayISO());
  const [dueDate, setDueDate] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(`/api/finance/parties?kind=${kind === "PAYABLE" ? "suppliers" : "customers"}`)
      .then((r) => r.json())
      .then((d) => setParties(d.items ?? []))
      .catch(() => undefined);
  }, [kind]);

  const isAP = kind === "PAYABLE";

  async function save() {
    const paisa = parseToPaisa(amount);
    if (!partyId) { toast.error(isAP ? "Pick a supplier" : "Pick a customer"); return; }
    if (paisa <= 0) { toast.error("Enter a valid amount"); return; }
    setBusy(true);
    try {
      const res = await fetch("/api/finance/invoices", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind, siteId, number, description, issueDate, dueDate: dueDate || null, amountPaisa: paisa,
          supplierId: isAP ? partyId : undefined, customerId: isAP ? undefined : partyId, clientUuid: uuid(),
        }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error ?? "Save failed"); return; }
      toast.success("Invoice recorded");
      onClose(true);
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent className="rounded-3xl sm:max-w-md">
        <DialogHeader><DialogTitle className="text-[16px]">{isAP ? "New supplier invoice (payable)" : "New customer invoice (receivable)"}</DialogTitle></DialogHeader>
        <div className="space-y-3.5">
          <Field label={isAP ? "Supplier" : "Customer"}>
            <select value={partyId} onChange={(e) => setPartyId(e.target.value)} className={inputCls}>
              <option value="">— select —</option>
              {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Invoice number"><Input value={number} onChange={(e) => setNumber(e.target.value)} className={inputCls} placeholder="INV-001" /></Field>
          <Field label="Description"><Input value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount (PKR)"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputCls} tabular`} /></Field>
            <Field label="Due date"><Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputCls} /></Field>
          </div>
          <Button className="btn-hero h-11 w-full rounded-xl font-bold" onClick={() => void save()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} Create invoice
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PaymentEditor({ invoice, onClose }: { invoice: Invoice; onClose: (d: boolean) => void }) {
  const [amount, setAmount] = useState(String(invoice.remainingPaisa / 100));
  const [date, setDate] = useState(todayISO());
  const [method, setMethod] = useState("CASH");
  const [busy, setBusy] = useState(false);

  async function save() {
    const paisa = parseToPaisa(amount);
    if (paisa <= 0 || paisa > invoice.remainingPaisa) { toast.error("Amount must be within remaining balance"); return; }
    setBusy(true);
    try {
      const res = await fetch(`/api/finance/invoices/${invoice.id}/pay`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountPaisa: paisa, date, method }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error ?? "Payment failed"); return; }
      toast.success("Payment recorded & posted (balanced)");
      onClose(true);
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent className="rounded-3xl sm:max-w-md">
        <DialogHeader><DialogTitle className="text-[16px]">Record payment</DialogTitle></DialogHeader>
        <p className="text-[13px] text-muted-foreground">
          {invoice.number || "Invoice"} — remaining <Money paisa={invoice.remainingPaisa} className="font-bold text-foreground" />
        </p>
        <div className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount (PKR)"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputCls} tabular`} /></Field>
            <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
          </div>
          <Field label="Method">
            <select value={method} onChange={(e) => setMethod(e.target.value)} className={inputCls}>
              {["CASH", "BANK", "CHEQUE"].map((m) => <option key={m} value={m}>{m === "BANK" ? "Bank Transfer" : m[0] + m.slice(1).toLowerCase()}</option>)}
            </select>
          </Field>
          <Button className="btn-hero h-11 w-full rounded-xl font-bold" onClick={() => void save()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} Post payment
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
