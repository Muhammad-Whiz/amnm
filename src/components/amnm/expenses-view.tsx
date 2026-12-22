"use client";

// ─── Expenses — independent ledger (brief Part 6) ─────────────────────────────
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Plus, Receipt, Trash2, Filter, Paperclip, Upload, FileText } from "lucide-react";
import { toast } from "sonner";
import { useAmnm } from "@/lib/store";
import { send } from "@/lib/offline";
import { fmtDate, parseToPaisa, todayISO, uuid } from "@/lib/money";
import { PageHeader, SectionCard, EmptyState, Money, StatusPill, LoadingBlock, Field, inputCls, Toolbar, StatCard } from "./ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface AttachmentMeta {
  id: string; filename: string; mime: string; sizeBytes: number; createdAt: string;
}

export function AttachmentDialog({ expenseId, open, onClose }: {
  expenseId: string; open: boolean; onClose: () => void;
}) {
  const [items, setItems] = useState<AttachmentMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/finance/expenses/${expenseId}/attachment`, { cache: "no-store" });
      const data = await res.json();
      setItems(data.items ?? []);
    } finally {
      setLoading(false);
    }
  }, [expenseId]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  async function upload(file: File) {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("file", file);
      const res = await fetch(`/api/finance/expenses/${expenseId}/attachment`, { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (res.ok) { toast.success("Receipt attached"); void load(); }
      else toast.error(data.error ?? "Upload failed");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function remove(attachmentId: string) {
    const res = await fetch(`/api/finance/expenses/${expenseId}/attachment?attachmentId=${attachmentId}`, { method: "DELETE" });
    if (res.ok) { toast.success("Attachment removed"); void load(); }
    else toast.error("Remove failed");
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="rounded-3xl sm:max-w-md">
        <DialogHeader><DialogTitle className="text-[16px]">Receipts &amp; vouchers</DialogTitle></DialogHeader>
        <div className="ios-scroll max-h-[46vh] space-y-2 overflow-y-auto">
          {loading ? (
            <p className="py-6 text-center text-[13px] text-muted-foreground"><Loader2 className="mr-1.5 inline size-4 animate-spin" />Loading…</p>
          ) : items.length === 0 ? (
            <p className="rounded-xl border border-dashed p-4 text-center text-[13px] text-muted-foreground">
              No receipts yet — attach a photo of the bill, slip or voucher.
            </p>
          ) : (
            items.map((a) => (
              <div key={a.id} className="flex items-center gap-2.5 rounded-xl border p-2.5">
                <FileText className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12.5px] font-semibold">{a.filename}</p>
                  <p className="text-[10.5px] text-muted-foreground">
                    {(a.sizeBytes / 1024).toFixed(0)} KB · {new Date(a.createdAt).toLocaleDateString()}
                  </p>
                </div>
                <a
                  href={`/api/attachments/${a.id}/file`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open ${a.filename}`}
                  className="rounded-lg p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <Paperclip className="size-4" />
                </a>
                <button
                  onClick={() => void remove(a.id)}
                  aria-label={`Delete ${a.filename}`}
                  className="rounded-lg p-2 text-destructive hover:bg-destructive/10"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/heic,application/pdf"
          className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }}
        />
        <Button
          className="btn-hero h-11 w-full rounded-xl font-semibold"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
          Attach photo / PDF (max 5 MB)
        </Button>
      </DialogContent>
    </Dialog>
  );
}

interface Expense {
  id: string; date: string; method: string; paidTo: string; category: string;
  description: string; amountPaisa: number; reference: string; status: string;
  site?: { name: string };
}
interface Summary {
  grandTotalPaisa: number; count: number;
  byCategory: { category: string; totalPaisa: number }[];
  byMethod: { method: string; totalPaisa: number }[];
}

export function ExpensesView() {
  const { activeSiteId, user } = useAmnm();
  const [items, setItems] = useState<Expense[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [category, setCategory] = useState("");
  const [q, setQ] = useState("");
  const [categories, setCategories] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [attachId, setAttachId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams(activeSiteId ? { siteId: activeSiteId } : {});
      if (from) p.set("from", from);
      if (to) p.set("to", to);
      if (category) p.set("category", category);
      if (q) p.set("q", q);
      const res = await fetch(`/api/finance/expenses?${p}`, { cache: "no-store" });
      const data = await res.json();
      setItems(data.items ?? []);
      setSummary(data.summary ?? null);
    } finally {
      setLoading(false);
    }
  }, [activeSiteId, from, to, category, q]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 250);
    return () => window.clearTimeout(t);
  }, [load]);

  useEffect(() => {
    fetch("/api/settings").then((r) => r.json()).then((d) => {
      setCategories((d.settings?.expenseCategories as string[]) ?? []);
    }).catch(() => undefined);
  }, []);

  const canApprove = user?.isSupreme || user?.rolePermissions.includes("expenses.approve");

  async function remove(id: string) {
    const res = await fetch(`/api/finance/expenses?id=${id}`, { method: "DELETE" });
    if (res.ok) { toast.success("Expense removed"); void load(); } else toast.error("Remove failed");
  }

  async function approve(id: string) {
    const res = await fetch(`/api/finance/expenses/approve?id=${id}`, { method: "POST" });
    if (res.ok) { toast.success("Approved"); void load(); } else toast.error("Approve failed");
  }

  return (
    <div className="animate-in">
      <PageHeader
        icon={<Receipt className="size-5" />}
        title="Expenses"
        subtitle="Independent ledger — every payment recorded and posted to the books"
        actions={
          <Button onClick={() => setAdding(true)} disabled={!activeSiteId} className="ios-press h-10 rounded-xl bg-primary px-4 text-[14px] font-semibold">
            <Plus className="size-4.5" /> Add Expense
          </Button>
        }
      />

      {summary && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Total (filtered)" value={<Money paisa={summary.grandTotalPaisa} compact />} tone="navy" />
          <StatCard label="Transactions" value={String(summary.count)} />
          <StatCard label="Top category" value={summary.byCategory[0]?.category ?? "—"} sub={summary.byCategory[0] ? <Money paisa={summary.byCategory[0].totalPaisa} compact /> : undefined} tone="gold" />
          <StatCard label="Top method" value={summary.byMethod[0]?.method ?? "—"} sub={summary.byMethod[0] ? <Money paisa={summary.byMethod[0].totalPaisa} compact /> : undefined} />
        </div>
      )}

      <Toolbar>
        <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-[140px] text-[13px]" aria-label="From" />
        <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-[140px] text-[13px]" aria-label="To" />
        <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${inputCls} h-9 w-auto text-[13px]`} aria-label="Category filter">
          <option value="">All categories</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <Input placeholder="Search paid-to / description…" value={q} onChange={(e) => setQ(e.target.value)} className="h-9 w-[180px] text-[13px]" />
        {(from || to || category || q) && (
          <Button variant="ghost" size="sm" className="h-9" onClick={() => { setFrom(""); setTo(""); setCategory(""); setQ(""); }}>
            <Filter className="size-3.5" /> Clear
          </Button>
        )}
      </Toolbar>

      {loading ? (
        <LoadingBlock rows={5} />
      ) : items.length === 0 ? (
        <EmptyState icon={<Receipt className="size-6" />} title="No expenses found" hint="Record diesel purchases, salaries, repairs — every entry posts to the ledger automatically." />
      ) : (
        <div className="space-y-2">
          {items.map((e) => (
            <div key={e.id} className="flex items-center gap-3 rounded-2xl border bg-card p-3.5 shadow-sm">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[14px] font-semibold text-foreground">{e.category}</p>
                  <StatusPill status={e.status} />
                </div>
                <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">
                  {fmtDate(e.date)} · {e.method} · {e.paidTo || "—"}{e.description ? ` · ${e.description}` : ""}
                </p>
              </div>
              <Money paisa={e.amountPaisa} className="text-[15px] font-bold text-foreground" />
              <div className="flex gap-1">
                <button
                  aria-label="Receipts & vouchers"
                  title="Receipts & vouchers"
                  onClick={() => setAttachId(e.id)}
                  className="rounded-lg p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <Paperclip className="size-4" />
                </button>
                {e.status === "PENDING" && canApprove && (
                  <Button variant="outline" size="sm" className="h-8 rounded-lg text-[12px]" onClick={() => void approve(e.id)}>Approve</Button>
                )}
                <button aria-label="Delete expense" onClick={() => void remove(e.id)} className="rounded-lg p-2 text-destructive hover:bg-destructive/10">
                  <Trash2 className="size-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {adding && (
        <ExpenseEditor
          siteId={activeSiteId ?? ""}
          categories={categories}
          onClose={(dirty) => { setAdding(false); if (dirty) void load(); }}
        />
      )}

      {attachId && (
        <AttachmentDialog expenseId={attachId} open onClose={() => setAttachId(null)} />
      )}
    </div>
  );
}

function ExpenseEditor({ siteId, categories, onClose }: { siteId: string; categories: string[]; onClose: (d: boolean) => void }) {
  const [date, setDate] = useState(todayISO());
  const [method, setMethod] = useState("CASH");
  const [paidTo, setPaidTo] = useState("");
  const [category, setCategory] = useState(categories[0] ?? "Other Expenses");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    const paisa = parseToPaisa(amount);
    if (paisa <= 0) { toast.error("Enter a valid amount"); return; }
    setBusy(true);
    try {
      const cu = uuid();
      const res = await send<{ error?: string }>("/api/finance/expenses", "POST",
        { siteId, date, method, paidTo, category, description, amountPaisa: paisa, reference, clientUuid: cu },
        { kind: "expense", clientUuid: cu });
      if (res.queued) {
        toast.success("Saved on this device — will sync automatically");
        onClose(true);
        return;
      }
      if (!res.ok) { toast.error(res.error ?? "Save failed"); return; }
      toast.success("Expense recorded & posted to ledger");
      onClose(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent className="rounded-3xl sm:max-w-md">
        <DialogHeader><DialogTitle className="text-[16px]">Add expense</DialogTitle></DialogHeader>
        <div className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
            <Field label="Method">
              <select value={method} onChange={(e) => setMethod(e.target.value)} className={inputCls}>
                {["CASH", "BANK", "CHEQUE", "OTHER"].map((m) => <option key={m} value={m}>{m === "BANK" ? "Bank Transfer" : m === "OTHER" ? "Other" : m[0] + m.slice(1).toLowerCase()}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Category">
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
              {(categories.length ? categories : ["Other Expenses"]).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Paid to"><Input value={paidTo} onChange={(e) => setPaidTo(e.target.value)} className={inputCls} placeholder="Supplier / person / company" /></Field>
          <Field label="Description"><Input value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} placeholder="What was this payment for?" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount (PKR)"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inputCls} tabular`} placeholder="2,000" /></Field>
            <Field label="Reference (optional)"><Input value={reference} onChange={(e) => setReference(e.target.value)} className={inputCls} placeholder="Receipt # / slip" /></Field>
          </div>
          <Button className="btn-hero h-11 w-full rounded-xl font-bold" onClick={() => void save()} disabled={busy || !amount}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} Record expense
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
