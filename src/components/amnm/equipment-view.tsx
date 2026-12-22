"use client";

// ─── Equipment registries — Excavators / Operators / Trucks & Drivers ────────
import { useCallback, useEffect, useState } from "react";
import { HardHat, Loader2, Plus, Truck, Trash2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { useAmnm } from "@/lib/store";
import { PageHeader, SectionCard, EmptyState, LoadingBlock, Field, inputCls, Toolbar, StatusPill } from "./ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface Item { id: string; code?: string; name?: string; number?: string; kind?: string; phone?: string; capacityTons?: number | null; driverId?: string | null; status?: string; active?: boolean; driver?: { id: string; name: string } | null }

export function EquipmentView({ kind }: { kind: "rigs" | "trucks" }) {
  const { activeSiteId } = useAmnm();
  const [tab, setTab] = useState<"machines" | "operators" | "trucks" | "drivers">(
    kind === "rigs" ? "machines" : "trucks"
  );
  const [items, setItems] = useState<Item[]>([]);
  const [drivers, setDrivers] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<null | { kind: string; item?: Item }>(null);

  const load = useCallback(async () => {
    if (!activeSiteId) return;
    setLoading(true);
    try {
      const [a, d] = await Promise.all([
        fetch(`/api/ops/registry/${tab}?siteId=${activeSiteId}`).then((r) => r.json()),
        tab === "trucks" ? fetch(`/api/ops/registry/drivers?siteId=${activeSiteId}`).then((r) => r.json()) : Promise.resolve({ items: [] }),
      ]);
      setItems(a.items ?? []);
      setDrivers(d.items ?? []);
    } finally {
      setLoading(false);
    }
  }, [tab, activeSiteId]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 30);
    return () => window.clearTimeout(t);
  }, [load]);

  async function remove(id: string) {
    const res = await fetch(`/api/ops/registry/${tab}?id=${id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success("Removed (recoverable from history)");
      void load();
    } else toast.error("Remove failed");
  }

  const title = kind === "rigs" ? "Excavator Management" : "Dumper & Truck Management";
  const tabs: Array<{ key: typeof tab; label: string }> =
    kind === "rigs"
      ? [{ key: "machines", label: "Machines" }, { key: "operators", label: "Operators" }]
      : [{ key: "trucks", label: "Trucks" }, { key: "drivers", label: "Drivers" }];

  return (
    <div className="animate-in">
      <PageHeader
        icon={kind === "rigs" ? <HardHat className="size-5" /> : <Truck className="size-5" />}
        title={title}
        subtitle="Registry used by daily sheets — data entry stays fast"
        actions={
          <Button onClick={() => setEditing({ kind: tab })} disabled={!activeSiteId} className="ios-press h-10 rounded-xl bg-primary px-4 text-[14px] font-semibold">
            <Plus className="size-4.5" /> Add
          </Button>
        }
      />

      <Toolbar>
        <div className="grid h-10 grid-cols-2 rounded-xl border bg-muted/60 p-1 sm:w-72">
          {tabs.map((t) => (
            <button key={t.key} onClick={() => setTab(t.key)}
              className={`rounded-lg text-[13px] font-semibold transition ${tab === t.key ? "bg-primary text-primary-foreground shadow" : "text-muted-foreground"}`}>
              {t.label}
            </button>
          ))}
        </div>
      </Toolbar>

      {loading ? (
        <LoadingBlock rows={4} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={kind === "rigs" ? <HardHat className="size-6" /> : <Truck className="size-6" />}
          title={`No ${tab} registered`}
          hint="Add machines and people here so daily sheets can pick them instantly."
          action={<Button className="rounded-xl bg-primary font-semibold" onClick={() => setEditing({ kind: tab })}><Plus className="size-4" /> Add {tab.slice(0, -1)}</Button>}
        />
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((it) => (
            <div key={it.id} className="rounded-2xl border bg-card p-4 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-bold text-foreground">
                    {it.code ?? it.number ?? it.name}
                  </p>
                  <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">
                    {it.name && it.code ? it.name : it.phone || (it.driver ? `Driver: ${it.driver.name}` : it.kind === "EXCAVATOR" ? "Excavator" : it.capacityTons ? `${it.capacityTons} t capacity` : "—")}
                  </p>
                </div>
                <StatusPill status={it.status ?? (it.active === false ? "INACTIVE" : "ACTIVE")} />
              </div>
              <div className="mt-3 flex gap-1.5 border-t pt-3">
                <Button variant="outline" size="sm" className="h-8 rounded-lg text-[12.5px]" onClick={() => setEditing({ kind: tab, item: it })}>
                  <Pencil className="size-3.5" /> Edit
                </Button>
                <Button variant="outline" size="sm" className="h-8 rounded-lg text-[12.5px] text-destructive" onClick={() => void remove(it.id)}>
                  <Trash2 className="size-3.5" /> Remove
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <RegistryEditor
          tab={editing.kind}
          item={editing.item}
          drivers={drivers}
          siteId={activeSiteId ?? ""}
          onClose={(dirty) => {
            setEditing(null);
            if (dirty) void load();
          }}
        />
      )}
    </div>
  );
}

function RegistryEditor({ tab, item, drivers, siteId, onClose }: {
  tab: string; item?: Item; drivers: Item[]; siteId: string; onClose: (dirty: boolean) => void;
}) {
  const [code, setCode] = useState(item?.code ?? item?.number ?? "");
  const [name, setName] = useState(item?.name ?? "");
  const [phone, setPhone] = useState(item?.phone ?? "");
  const [mkind, setMkind] = useState(item?.kind ?? "EXCAVATOR");
  const [cap, setCap] = useState(item?.capacityTons ? String(item.capacityTons) : "");
  const [driverId, setDriverId] = useState(item?.driverId ?? "");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const body: Record<string, unknown> = { siteId };
      if (tab === "machines") Object.assign(body, { code, name, kind: mkind });
      if (tab === "operators" || tab === "drivers") Object.assign(body, { name, phone });
      if (tab === "trucks") Object.assign(body, { number: code, capacityTons: cap ? Number(cap) : null, driverId: driverId || null });

      const res = await fetch(`/api/ops/registry/${tab}${item ? `?id=${item.id}` : ""}`, {
        method: item ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json();
        toast.error(data.error ?? "Save failed");
        return;
      }
      toast.success(item ? "Updated" : "Added");
      onClose(true);
    } finally {
      setBusy(false);
    }
  }

  const labelMap: Record<string, string> = { machines: "Machine", operators: "Operator", drivers: "Driver", trucks: "Truck" };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent className="rounded-3xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-[16px]">{item ? `Edit ${labelMap[tab]}` : `Add ${labelMap[tab]}`}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3.5">
          {(tab === "machines" || tab === "trucks") && (
            <Field label={tab === "machines" ? "Machine code" : "Truck number"}>
              <Input value={code} onChange={(e) => setCode(e.target.value)} className={inputCls} placeholder={tab === "machines" ? "DX140" : "TLB-708"} />
            </Field>
          )}
          {tab === "machines" && (
            <Field label="Name / default operator">
              <Input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="e.g. Rashid Khan" />
            </Field>
          )}
          {(tab === "operators" || tab === "drivers") && (
            <>
              <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></Field>
              <Field label="Phone (optional)"><Input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} inputMode="tel" /></Field>
            </>
          )}
          {tab === "machines" && (
            <Field label="Equipment type">
              <div className="grid h-10 grid-cols-3 rounded-xl border bg-muted/60 p-1">
                {["EXCAVATOR", "LOADER", "OTHER"].map((k) => (
                  <button key={k} type="button" onClick={() => setMkind(k)}
                    className={`rounded-lg text-[12px] font-semibold transition ${mkind === k ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>
                    {k === "EXCAVATOR" ? "Excavator" : k === "LOADER" ? "Loader" : "Other"}
                  </button>
                ))}
              </div>
            </Field>
          )}
          {tab === "trucks" && (
            <>
              <Field label="Capacity (tons, optional)"><Input inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value)} className={inputCls} /></Field>
              <Field label="Default driver">
                <select value={driverId} onChange={(e) => setDriverId(e.target.value)} className={inputCls}>
                  <option value="">— none —</option>
                  {drivers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </Field>
            </>
          )}
          <Button className="btn-hero h-11 w-full rounded-xl font-bold" onClick={() => void save()} disabled={busy || !code.trim() && (tab === "machines" || tab === "trucks") || !name.trim() && (tab === "operators" || tab === "drivers")}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} {item ? "Save changes" : `Add ${labelMap[tab]}`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
