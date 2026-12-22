"use client";

// ─── Mining Daily Working Sheet — unlimited excavators & dumpers, live math ──
// (brief Part 5: server-authoritative totals; UI mirrors the same formulas)
import { useCallback, useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Check, ClipboardList, FileDown, Loader2, Plus, Save, Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useAmnm } from "@/lib/store";
import { send } from "@/lib/offline";
import { formatHours, fmtDate, todayISO, uuid } from "@/lib/money";
import { PageHeader, SectionCard, EmptyState, Money, StatusPill, LoadingBlock, Field, inputCls, Toolbar, ErrorNote } from "./ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { formatPKR } from "@/lib/money";

interface ExcRow {
  key: string; machineId: string | null; machineCode: string; operatorName: string;
  startTime: string; closeTime: string; dieselLtr: string; breakdownMinutes: string;
  workType: "LOADING" | "CUTTING"; remarks: string;
}
interface DumpRow {
  key: string; truckId: string | null; truckNumber: string; driverName: string;
  trips: string; timeIn: string; timeOut: string; tonnageTons: string;
}
interface RegistryItem { id: string; code?: string; name?: string; number?: string; phone?: string }
interface SheetRow {
  id: string; date: string; shift: string; status: string; siteId: string;
  fariqAwal: string; fariqDom: string; supervisor: string; operatorSign: string; notes: string;
  excavatorLogs: { id: string; machineCode: string; operatorName: string; startTime: string; closeTime: string; totalMinutes: number; dieselLtr: number; breakdownMinutes: number; workType: string; remarks: string }[];
  dumperLogs: { id: string; truckNumber: string; driverName: string; trips: number; timeIn: string; timeOut: string; tonnageTons: number; rentTotalPaisa: number; challanTotalPaisa: number; grandTotalPaisa: number }[];
  totals: { excavatorMinutes: number; breakdownMinutes: number; dieselLtr: number; trips: number; tonnageTons: number; rentPaisa: number; challanPaisa: number; grandPaisa: number };
  site?: { name: string };
}

function overnightMinutes(start: string, close: string): number {
  const [sh, sm] = start.split(":").map(Number);
  const [ch, cm] = close.split(":").map(Number);
  if ([sh, sm, ch, cm].some(Number.isNaN)) return 0;
  let m = ch * 60 + cm - (sh * 60 + sm);
  if (m < 0) m += 1440;
  return m;
}

export function OperationsView() {
  const { activeSiteId, sites } = useAmnm();
  const [list, setList] = useState<SheetRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [editor, setEditor] = useState<null | { mode: "new" | "edit"; sheet?: SheetRow }>(null);
  const [exporting, setExporting] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const q = new URLSearchParams(activeSiteId ? { siteId: activeSiteId } : {});
      const res = await fetch(`/api/ops/sheets?${q}`, { cache: "no-store" });
      const data = await res.json();
      setList(data.items ?? []);
    } finally {
      setLoading(false);
    }
  }, [activeSiteId]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 30);
    return () => window.clearTimeout(t);
  }, [load]);

  async function quickExport(id: string, format: "pdf" | "xlsx" | "docx") {
    setExporting(`${id}:${format}`);
    try {
      const res = await fetch("/api/reports/sheet-export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sheetId: id, format }),
      });
      if (!res.ok) throw new Error(await res.text());
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `AM&M_Sheet_${id.slice(0, 8)}.${format}`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast.success(`${format.toUpperCase()} downloaded`);
    } catch {
      toast.error("Export failed");
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="animate-in">
      <PageHeader
        icon={<ClipboardList className="size-5" />}
        title="Mining Daily Working Sheet"
        subtitle="Excavator & local dumper — auto hours, rent & challan"
        actions={
          <Button
            onClick={() => setEditor({ mode: "new" })}
            disabled={!activeSiteId}
            className="ios-press h-10 rounded-xl bg-primary px-4 text-[14px] font-semibold"
          >
            <Plus className="size-4.5" /> New Sheet
          </Button>
        }
      />

      {loading ? (
        <LoadingBlock rows={4} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="size-6" />}
          title="No daily sheets yet"
          hint="Create the first working sheet for this site — excavator hours, diesel, trips, rent and challan all calculate automatically."
          action={
            <Button onClick={() => setEditor({ mode: "new" })} disabled={!activeSiteId} className="rounded-xl bg-primary font-semibold">
              <Plus className="size-4" /> Create first sheet
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {list.map((s) => (
            <motion.div key={s.id} layout className="rounded-2xl border bg-card p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-[15px] font-bold text-foreground">{fmtDate(s.date)}</p>
                    <span className="rounded-full bg-secondary px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide text-secondary-foreground">
                      {s.shift}
                    </span>
                    <StatusPill status={s.status} />
                  </div>
                  <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                    {s.excavatorLogs.length} excavator(s) · {s.dumperLogs.length} dumper(s) · {s.totals.trips} trips · {s.totals.tonnageTons.toLocaleString()} t
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">Rent + Challan</p>
                  <Money paisa={s.totals.grandPaisa} className="text-[17px] font-bold text-foreground" />
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t pt-3">
                <Button variant="outline" size="sm" className="h-8 rounded-lg text-[12.5px]" onClick={() => setEditor({ mode: "edit", sheet: s })}>
                  Open
                </Button>
                {(["pdf", "xlsx", "docx"] as const).map((f) => (
                  <Button key={f} variant="outline" size="sm" className="h-8 rounded-lg text-[12px] uppercase" disabled={exporting === `${s.id}:${f}`} onClick={() => void quickExport(s.id, f)}>
                    {exporting === `${s.id}:${f}` ? <Loader2 className="size-3.5 animate-spin" /> : <FileDown className="size-3.5" />} {f}
                  </Button>
                ))}
              </div>
            </motion.div>
          ))}
        </div>
      )}

      <AnimatePresence>
        {editor && (
          <SheetEditor
            mode={editor.mode}
            sheet={editor.sheet}
            siteId={activeSiteId ?? sites[0]?.id ?? ""}
            onClose={(dirty) => {
              setEditor(null);
              if (dirty) void load();
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

// ─── Editor ──────────────────────────────────────────────────────────────────
function SheetEditor({ mode, sheet, siteId, onClose }: {
  mode: "new" | "edit";
  sheet?: SheetRow;
  siteId: string;
  onClose: (dirty: boolean) => void;
}) {
  const { user } = useAmnm();
  const [date, setDate] = useState(sheet?.date ?? todayISO());
  const [shift, setShift] = useState<"DAY" | "NIGHT">((sheet?.shift as "DAY" | "NIGHT") ?? "DAY");
  const [exc, setExc] = useState<ExcRow[]>(
    sheet
      ? sheet.excavatorLogs.map((e) => ({
          key: e.id, machineId: null, machineCode: e.machineCode, operatorName: e.operatorName,
          startTime: e.startTime, closeTime: e.closeTime, dieselLtr: String(e.dieselLtr || ""),
          breakdownMinutes: String(e.breakdownMinutes || ""), workType: (e.workType as "LOADING" | "CUTTING") ?? "LOADING", remarks: e.remarks,
        }))
      : [{ key: uuid(), machineId: null, machineCode: "", operatorName: "", startTime: "08:00", closeTime: "17:30", dieselLtr: "", breakdownMinutes: "", workType: "LOADING", remarks: "" }]
  );
  const [dump, setDump] = useState<DumpRow[]>(
    sheet
      ? sheet.dumperLogs.map((d) => ({
          key: d.id, truckId: null, truckNumber: d.truckNumber, driverName: d.driverName,
          trips: String(d.trips || ""), timeIn: d.timeIn, timeOut: d.timeOut, tonnageTons: String(d.tonnageTons || ""),
        }))
      : []
  );
  const [sign, setSign] = useState({
    fariqAwal: sheet?.fariqAwal ?? "", fariqDom: sheet?.fariqDom ?? "",
    supervisor: sheet?.supervisor ?? "", operatorSign: sheet?.operatorSign ?? "",
  });
  const [notes, setNotes] = useState(sheet?.notes ?? "");
  const [machines, setMachines] = useState<RegistryItem[]>([]);
  const [trucks, setTrucks] = useState<RegistryItem[]>([]);
  const [drivers, setDrivers] = useState<RegistryItem[]>([]);
  const [rates, setRates] = useState<{ RENT: number; CHALLAN: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      if (!siteId) return;
      try {
        const [m, t, d, r] = await Promise.all([
          fetch(`/api/ops/registry/machines?siteId=${siteId}`).then((x) => x.json()),
          fetch(`/api/ops/registry/trucks?siteId=${siteId}`).then((x) => x.json()),
          fetch(`/api/ops/registry/drivers?siteId=${siteId}`).then((x) => x.json()),
          fetch(`/api/ops/rates?siteId=${siteId}&date=${date}`).then((x) => x.json()),
        ]);
        setMachines(m.items ?? []);
        setTrucks(t.items ?? []);
        setDrivers(d.items ?? []);
        setRates(r.effective ?? null);
      } catch { /* handled on save */ }
    })();
  }, [siteId, date]);

  // Live UI math (server recomputes authoritatively)
  const totals = useMemo(() => {
    let excMin = 0, brk = 0, diesel = 0;
    for (const e of exc) {
      excMin += overnightMinutes(e.startTime, e.closeTime);
      brk += Math.max(0, Math.round(Number(e.breakdownMinutes) || 0));
      diesel += Math.max(0, Math.round(Number(e.dieselLtr) || 0));
    }
    const rent = rates?.RENT ?? 200_000;
    const challan = rates?.CHALLAN ?? 35_000;
    let trips = 0, tons = 0, rentP = 0, chP = 0;
    for (const d of dump) {
      const t = Math.max(0, Math.round(Number(d.trips) || 0));
      trips += t; tons += Math.max(0, Math.round(Number(d.tonnageTons) || 0));
      rentP += t * rent; chP += t * challan;
    }
    return { excMin, brk, diesel, trips, tons, rentP, chP, grand: rentP + chP };
  }, [exc, dump, rates]);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const payload = {
        siteId, date, shift, clientUuid: mode === "new" ? uuid() : undefined,
        excavators: exc.map((e) => ({
          machineId: e.machineId, machineCode: e.machineCode, operatorName: e.operatorName,
          startTime: e.startTime, closeTime: e.closeTime, dieselLtr: Number(e.dieselLtr) || 0,
          breakdownMinutes: Number(e.breakdownMinutes) || 0, workType: e.workType, remarks: e.remarks,
        })),
        dumpers: dump.map((d) => ({
          truckId: d.truckId, truckNumber: d.truckNumber, driverName: d.driverName,
          trips: Number(d.trips) || 0, timeIn: d.timeIn, timeOut: d.timeOut, tonnageTons: Number(d.tonnageTons) || 0,
        })),
        ...sign, notes,
      };
      const res = mode === "new"
        ? await send<{ sheet?: SheetRow; error?: string; idempotent?: boolean }>(
            "/api/ops/sheets", "POST", payload,
            { kind: "sheet", clientUuid: payload.clientUuid ?? null }
          )
        : await send<{ sheet?: SheetRow; error?: string }>(
            `/api/ops/sheets/${sheet!.id}`, "PATCH", payload, { kind: "sheet" }
          );
      if (res.queued) {
        toast.success("Saved on this device — will sync to the cloud automatically");
        onClose(true);
        return;
      }
      if (!res.ok) {
        setError(res.error ?? "Save failed");
        return;
      }
      toast.success(mode === "new" ? "Sheet saved & synced to cloud" : "Sheet updated");
      onClose(true);
    } catch {
      setError("Network error — your data is still in this form.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose(false)}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto rounded-3xl p-0 sm:max-w-3xl">
        <DialogHeader className="border-b px-5 pb-4 pt-5">
          <DialogTitle className="flex items-center gap-2 text-[17px]">
            <ClipboardList className="size-4.5 text-primary" />
            {mode === "new" ? "New Daily Working Sheet" : `Edit sheet — ${fmtDate(sheet!.date)}`}
          </DialogTitle>
          <DialogDescription className="text-[12.5px]">
            Hours, rent and challan are calculated automatically. {rates && `Rates today: ${formatPKR(rates.RENT)} rent · ${formatPKR(rates.CHALLAN)} challan per trip.`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 px-5 pb-6 pt-4">
          {/* Header fields */}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
            <Field label="Shift">
              <div className="grid h-10 grid-cols-2 rounded-xl border bg-muted/60 p-1">
                {(["DAY", "NIGHT"] as const).map((s) => (
                  <button key={s} type="button" onClick={() => setShift(s)}
                    className={`rounded-lg text-[13px] font-semibold transition ${shift === s ? "bg-primary text-primary-foreground shadow" : "text-muted-foreground"}`}>
                    {s}
                  </button>
                ))}
              </div>
            </Field>
          </div>

          {/* Section A — Excavators */}
          <SectionCard title="A · Excavator work" description="Unlimited machines — total hours auto-calculated, overnight safe">
            <div className="space-y-3">
              {exc.map((row, idx) => (
                <div key={row.key} className="rounded-xl border bg-background/60 p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Machine {idx + 1}</span>
                    {exc.length > 1 && (
                      <button aria-label="Remove machine" onClick={() => setExc((r) => r.filter((x) => x.key !== row.key))}
                        className="rounded-md p-1.5 text-destructive hover:bg-destructive/10">
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <Field label="Machine">
                      <Input list={`machines-${row.key}`} value={row.machineCode} placeholder="DX140"
                        onChange={(e) => {
                          const code = e.target.value;
                          const match = machines.find((m) => m.code === code);
                          setExc((r) => r.map((x) => (x.key === row.key ? { ...x, machineCode: code, machineId: match?.id ?? null } : x)));
                        }} className={inputCls} />
                      <datalist id={`machines-${row.key}`}>
                        {machines.map((m) => <option key={m.id} value={m.code!} />)}
                      </datalist>
                    </Field>
                    <Field label="Operator">
                      <Input list={`ops-${row.key}`} value={row.operatorName} placeholder="Name"
                        onChange={(e) => setExc((r) => r.map((x) => (x.key === row.key ? { ...x, operatorName: e.target.value } : x)))} className={inputCls} />
                      <datalist id={`ops-${row.key}`}>
                        {machines.map((m) => m.name && <option key={m.id} value={m.name} />)}
                      </datalist>
                    </Field>
                    <Field label="Start"><Input type="time" value={row.startTime} onChange={(e) => setExc((r) => r.map((x) => (x.key === row.key ? { ...x, startTime: e.target.value } : x)))} className={inputCls} /></Field>
                    <Field label="Close"><Input type="time" value={row.closeTime} onChange={(e) => setExc((r) => r.map((x) => (x.key === row.key ? { ...x, closeTime: e.target.value } : x)))} className={inputCls} /></Field>
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <Field label="Diesel (L)"><Input inputMode="numeric" value={row.dieselLtr} onChange={(e) => setExc((r) => r.map((x) => (x.key === row.key ? { ...x, dieselLtr: e.target.value } : x)))} className={inputCls} placeholder="0" /></Field>
                    <Field label="Breakdown (min)"><Input inputMode="numeric" value={row.breakdownMinutes} onChange={(e) => setExc((r) => r.map((x) => (x.key === row.key ? { ...x, breakdownMinutes: e.target.value } : x)))} className={inputCls} placeholder="0" /></Field>
                    <Field label="Work type">
                      <div className="grid h-10 grid-cols-2 rounded-xl border bg-muted/60 p-1">
                        {(["LOADING", "CUTTING"] as const).map((w) => (
                          <button key={w} type="button" onClick={() => setExc((r) => r.map((x) => (x.key === row.key ? { ...x, workType: w } : x)))}
                            className={`rounded-lg text-[12px] font-semibold transition ${row.workType === w ? "bg-primary text-primary-foreground shadow" : "text-muted-foreground"}`}>
                            {w}
                          </button>
                        ))}
                      </div>
                    </Field>
                    <Field label="Total hours">
                      <div className="tabular flex h-10 items-center rounded-xl border border-primary/25 bg-primary/5 px-3 text-[14px] font-bold text-primary dark:text-gold">
                        {formatHours(overnightMinutes(row.startTime, row.closeTime))}
                      </div>
                    </Field>
                  </div>
                  <Field label="Remarks" className="mt-2.5">
                    <Input value={row.remarks} onChange={(e) => setExc((r) => r.map((x) => (x.key === row.key ? { ...x, remarks: e.target.value } : x)))} className={inputCls} placeholder="Optional" />
                  </Field>
                </div>
              ))}
              <Button type="button" variant="outline" className="w-full rounded-xl border-dashed" onClick={() => setExc((r) => [...r, { key: uuid(), machineId: null, machineCode: "", operatorName: "", startTime: "08:00", closeTime: "17:30", dieselLtr: "", breakdownMinutes: "", workType: "LOADING", remarks: "" }])}>
                <Plus className="size-4" /> Add machine
              </Button>
            </div>
          </SectionCard>

          {/* Section B — Dumpers */}
          <SectionCard title="B · Local dumper / truck work" description="Rent & challan auto-fill from site rates">
            {dump.length === 0 && (
              <p className="mb-3 rounded-xl bg-muted/60 px-3 py-2.5 text-[12.5px] text-muted-foreground">
                No trucks added yet — add one per truck with its trips.
              </p>
            )}
            <div className="space-y-3">
              {dump.map((row, idx) => {
                const trips = Math.max(0, Math.round(Number(row.trips) || 0));
                const rent = (rates?.RENT ?? 200_000) * trips;
                const challan = (rates?.CHALLAN ?? 35_000) * trips;
                return (
                  <div key={row.key} className="rounded-xl border bg-background/60 p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Dumper {idx + 1}</span>
                      <button aria-label="Remove dumper" onClick={() => setDump((r) => r.filter((x) => x.key !== row.key))}
                        className="rounded-md p-1.5 text-destructive hover:bg-destructive/10">
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                      <Field label="Truck no.">
                        <Input list={`trucks-${row.key}`} value={row.truckNumber} placeholder="TLB-708"
                          onChange={(e) => {
                            const num = e.target.value;
                            const match = trucks.find((t) => t.number === num);
                            setDump((r) => r.map((x) => (x.key === row.key ? { ...x, truckNumber: num, truckId: match?.id ?? null } : x)));
                          }} className={inputCls} />
                        <datalist id={`trucks-${row.key}`}>
                          {trucks.map((t) => <option key={t.id} value={t.number!} />)}
                        </datalist>
                      </Field>
                      <Field label="Driver">
                        <Input list={`drv-${row.key}`} value={row.driverName} placeholder="Name"
                          onChange={(e) => setDump((r) => r.map((x) => (x.key === row.key ? { ...x, driverName: e.target.value } : x)))} className={inputCls} />
                        <datalist id={`drv-${row.key}`}>
                          {drivers.map((d) => <option key={d.id} value={d.name!} />)}
                        </datalist>
                      </Field>
                      <Field label="Trips">
                        <Input inputMode="numeric" value={row.trips} onChange={(e) => setDump((r) => r.map((x) => (x.key === row.key ? { ...x, trips: e.target.value } : x)))} className={inputCls} placeholder="0" />
                      </Field>
                      <Field label="Time in"><Input type="time" value={row.timeIn} onChange={(e) => setDump((r) => r.map((x) => (x.key === row.key ? { ...x, timeIn: e.target.value } : x)))} className={inputCls} /></Field>
                      <Field label="Time out"><Input type="time" value={row.timeOut} onChange={(e) => setDump((r) => r.map((x) => (x.key === row.key ? { ...x, timeOut: e.target.value } : x)))} className={inputCls} /></Field>
                    </div>
                    <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <Field label="Tonnage (t)">
                        <Input inputMode="numeric" value={row.tonnageTons} onChange={(e) => setDump((r) => r.map((x) => (x.key === row.key ? { ...x, tonnageTons: e.target.value } : x)))} className={inputCls} placeholder="0" />
                      </Field>
                      <Field label="Rent"><div className="tabular flex h-10 items-center rounded-xl border bg-muted/50 px-3 text-[14px] font-semibold">{formatPKR(rent)}</div></Field>
                      <Field label="Challan"><div className="tabular flex h-10 items-center rounded-xl border bg-muted/50 px-3 text-[14px] font-semibold">{formatPKR(challan)}</div></Field>
                      <Field label="Total"><div className="tabular flex h-10 items-center rounded-xl border border-primary/25 bg-primary/5 px-3 text-[14px] font-bold text-primary dark:text-gold">{formatPKR(rent + challan)}</div></Field>
                    </div>
                  </div>
                );
              })}
              <Button type="button" variant="outline" className="w-full rounded-xl border-dashed" onClick={() => setDump((r) => [...r, { key: uuid(), truckId: null, truckNumber: "", driverName: "", trips: "", timeIn: "", timeOut: "", tonnageTons: "" }])}>
                <Plus className="size-4" /> Add dumper
              </Button>
            </div>
          </SectionCard>

          {/* Live totals */}
          <div className="grid grid-cols-2 gap-2.5 rounded-2xl border border-primary/20 bg-primary/5 p-4 sm:grid-cols-4">
            <Total label="Excavator hours" value={formatHours(totals.excMin)} />
            <Total label="Breakdown" value={formatHours(totals.brk)} />
            <Total label="Diesel" value={`${totals.diesel.toLocaleString()} L`} />
            <Total label="Trips / Tonnage" value={`${totals.trips} · ${totals.tons.toLocaleString()} t`} />
            <Total label="Rent total" value={formatPKR(totals.rentP)} />
            <Total label="Challan total" value={formatPKR(totals.chP)} />
            <Total label="Grand total" value={formatPKR(totals.grand)} highlight />
          </div>

          {/* Signatories */}
          <SectionCard title="Signatures" description="Configurable per company settings">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <Field label="Fariq Awal"><Input value={sign.fariqAwal} onChange={(e) => setSign((s) => ({ ...s, fariqAwal: e.target.value }))} className={inputCls} /></Field>
              <Field label="Fariq Dom"><Input value={sign.fariqDom} onChange={(e) => setSign((s) => ({ ...s, fariqDom: e.target.value }))} className={inputCls} /></Field>
              <Field label="Supervisor (Jabri)"><Input value={sign.supervisor} onChange={(e) => setSign((s) => ({ ...s, supervisor: e.target.value }))} className={inputCls} /></Field>
              <Field label="Operator sign"><Input value={sign.operatorSign} onChange={(e) => setSign((s) => ({ ...s, operatorSign: e.target.value }))} className={inputCls} /></Field>
            </div>
            <Field label="Sheet notes" className="mt-2.5">
              <textarea className="am-textarea" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional notes for this shift" />
            </Field>
          </SectionCard>

          <ErrorNote message={error} />

          <div className="sticky bottom-0 -mx-5 flex gap-2.5 border-t bg-card px-5 pb-1 pt-3">
            <Button variant="outline" className="h-11 flex-1 rounded-xl" onClick={() => onClose(false)} disabled={busy}>Cancel</Button>
            <Button className="btn-hero h-11 flex-[2] rounded-xl text-[15px] font-bold" onClick={() => void save()} disabled={busy}>
              {busy ? <Loader2 className="size-4.5 animate-spin" /> : mode === "new" ? <Save className="size-4.5" /> : <Check className="size-4.5" />}
              {busy ? "Saving…" : mode === "new" ? "Save & sync sheet" : "Save changes"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Total({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-muted-foreground">{label}</p>
      <p className={`tabular mt-0.5 text-[16px] font-bold ${highlight ? "text-primary dark:text-gold" : "text-foreground"}`}>{value}</p>
    </div>
  );
}
