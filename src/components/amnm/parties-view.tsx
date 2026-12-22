"use client";

// ─── Suppliers registry (Part 7.2) ────────────────────────────────────────────
import { useCallback, useEffect, useState } from "react";
import { Boxes, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAmnm } from "@/lib/store";
import { parseToPaisa } from "@/lib/money";
import { PageHeader, EmptyState, Money, LoadingBlock, Field, inputCls } from "./ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface Supplier { id: string; name: string; contact: string; phone: string; email: string; address: string; outstandingPaisa: number; invoiceCount: number }

export function SuppliersView() {
  const { activeSiteId } = useAmnm();
  const [items, setItems] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/finance/parties?kind=suppliers", { cache: "no-store" });
      const data = await res.json();
      setItems(data.items ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 30);
    return () => window.clearTimeout(t);
  }, [load]);

  async function remove(id: string) {
    const res = await fetch(`/api/finance/parties?kind=suppliers&id=${id}`, { method: "DELETE" });
    if (res.ok) { toast.success("Supplier removed"); void load(); } else toast.error("Remove failed");
  }

  return (
    <div className="animate-in">
      <PageHeader
        icon={<Boxes className="size-5" />}
        title="Suppliers"
        subtitle="Vendor directory with outstanding balances"
        actions={
          <Button onClick={() => setAdding(true)} className="ios-press h-10 rounded-xl bg-primary px-4 text-[14px] font-semibold">
            <Plus className="size-4.5" /> Add Supplier
          </Button>
        }
      />
      {loading ? (
        <LoadingBlock rows={4} />
      ) : items.length === 0 ? (
        <EmptyState icon={<Boxes className="size-6" />} title="No suppliers yet" hint="Register diesel, parts and service vendors to track what you owe." />
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((s) => (
            <div key={s.id} className="rounded-2xl border bg-card p-4 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-bold text-foreground">{s.name}</p>
                  <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">{s.phone || s.contact || "—"}</p>
                </div>
                <button aria-label="Remove supplier" onClick={() => void remove(s.id)} className="rounded-lg p-2 text-destructive hover:bg-destructive/10">
                  <Trash2 className="size-4" />
                </button>
              </div>
              <div className="mt-2.5 border-t pt-2.5">
                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">Outstanding payable</p>
                <Money paisa={s.outstandingPaisa} className={`text-[16px] font-bold ${s.outstandingPaisa > 0 ? "text-destructive" : "text-muted-foreground"}`} />
              </div>
            </div>
          ))}
        </div>
      )}
      {adding && <SupplierEditor siteId={activeSiteId ?? ""} onClose={(d) => { setAdding(false); if (d) void load(); }} />}
    </div>
  );
}

function SupplierEditor({ siteId, onClose }: { siteId: string; onClose: (d: boolean) => void }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [contact, setContact] = useState("");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const res = await fetch("/api/finance/parties", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "supplier", name, phone, contact, address, siteId: siteId || undefined }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error ?? "Save failed"); return; }
      toast.success("Supplier added");
      onClose(true);
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent className="rounded-3xl sm:max-w-md">
        <DialogHeader><DialogTitle className="text-[16px]">Add supplier</DialogTitle></DialogHeader>
        <div className="space-y-3.5">
          <Field label="Supplier name"><Input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Phone"><Input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} inputMode="tel" /></Field>
            <Field label="Contact person"><Input value={contact} onChange={(e) => setContact(e.target.value)} className={inputCls} /></Field>
          </div>
          <Field label="Address (optional)"><Input value={address} onChange={(e) => setAddress(e.target.value)} className={inputCls} /></Field>
          <Button className="btn-hero h-11 w-full rounded-xl font-bold" onClick={() => void save()} disabled={busy || name.length < 2}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} Add supplier
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// keep import used
void parseToPaisa;
