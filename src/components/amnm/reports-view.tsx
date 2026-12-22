"use client";

// ─── Reports & Analytics center (brief Part 9) ────────────────────────────────
import { useCallback, useEffect, useState } from "react";
import { BarChart3, FileDown, FileText, Loader2, Table2 } from "lucide-react";
import { toast } from "sonner";
import { useAmnm } from "@/lib/store";
import { todayISO, fmtDate } from "@/lib/money";
import { PageHeader, SectionCard, Field, inputCls, Toolbar, LoadingBlock, Money } from "./ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const REPORTS = [
  { key: "site", label: "Site Report", desc: "Daily operations + finance", needsSite: true },
  { key: "machines", label: "Excavator Performance", desc: "Hours, diesel, utilization" },
  { key: "dumpers", label: "Dumper Performance", desc: "Trips, tonnage, rent & challan" },
  { key: "expenses", label: "Expense Breakdown", desc: "By category & method" },
  { key: "income-statement", label: "Income Statement", desc: "Recorded revenue − expenses" },
  { key: "cashflow", label: "Cash Flow", desc: "In vs out by month" },
  { key: "trial-balance", label: "Trial Balance", desc: "Debit = credit check" },
  { key: "suppliers", label: "Supplier Balances", desc: "Outstanding payables" },
  { key: "customers", label: "Customer Balances", desc: "Outstanding receivables" },
  { key: "comparison", label: "Site Comparison", desc: "All sites side by side" },
] as const;

export function ReportsView() {
  const { activeSiteId, sites } = useAmnm();
  const [from, setFrom] = useState(todayISO().slice(0, 8) + "01");
  const [to, setTo] = useState(todayISO());
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<null | { kind: string; label: string; sections: { heading?: string; columns: { key: string; label: string; align?: string }[]; rows: Record<string, string | number>[]; totalsRow?: Record<string, string | number>; note?: string }[]; empty: boolean }>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const download = useCallback(async (kind: string, format: "pdf" | "xlsx" | "docx") => {
    setBusy(`${kind}:${format}`);
    try {
      const p = new URLSearchParams({ from, to, format, ...(activeSiteId ? { siteId: activeSiteId } : {}) });
      const res = await fetch(`/api/reports/${kind}?${p}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Report failed");
      }
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `AM&M_${kind}_${from}_${to}.${format}`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast.success(`${format.toUpperCase()} downloaded`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Report failed");
    } finally {
      setBusy(null);
    }
  }, [from, to, activeSiteId]);

  const openPreview = useCallback(async (kind: string, label: string) => {
    setPreviewLoading(true);
    setPreview(null);
    try {
      const p = new URLSearchParams({ from, to, format: "json", ...(activeSiteId ? { siteId: activeSiteId } : {}) });
      const res = await fetch(`/api/reports/${kind}?${p}`);
      const data = await res.json();
      setPreview({ kind, label, sections: data.sections ?? [], empty: Boolean(data.empty) });
    } catch {
      toast.error("Preview failed");
    } finally {
      setPreviewLoading(false);
    }
  }, [from, to, activeSiteId]);

  return (
    <div className="animate-in">
      <PageHeader
        icon={<BarChart3 className="size-5" />}
        title="Reports & Analytics"
        subtitle="Generated from recorded AM&M data — never fabricated"
      />

      <Toolbar>
        <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-[140px] text-[13px]" aria-label="From" />
        <span className="text-xs text-muted-foreground">to</span>
        <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-[140px] text-[13px]" aria-label="To" />
        <span className="rounded-full bg-muted px-3 py-1.5 text-[12px] font-medium text-muted-foreground">
          {activeSiteId ? sites.find((s) => s.id === activeSiteId)?.name ?? "" : "All sites"}
        </span>
      </Toolbar>

      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {REPORTS.map((r) => (
          <div key={r.key} className="flex flex-col rounded-2xl border bg-card p-4 shadow-sm">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-xl bg-primary/8 text-primary dark:bg-primary/15 dark:text-gold">
                <Table2 className="size-4.5" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-[14px] font-bold text-foreground">{r.label}</p>
                <p className="truncate text-[12px] text-muted-foreground">{r.desc}</p>
              </div>
            </div>
            <div className="mt-3 flex gap-1.5 border-t pt-3">
              <Button variant="outline" size="sm" className="h-8 flex-1 rounded-lg text-[12px]" onClick={() => void openPreview(r.key, r.label)}>
                Preview
              </Button>
              {(["pdf", "xlsx", "docx"] as const).map((f) => (
                <Button key={f} variant="outline" size="sm" className="h-8 w-11 rounded-lg px-0 text-[11px] font-bold uppercase"
                  disabled={busy === `${r.key}:${f}`} onClick={() => void download(r.key, f)}>
                  {busy === `${r.key}:${f}` ? <Loader2 className="size-3.5 animate-spin" /> : <FileDown className="size-3.5" />}
                </Button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {previewLoading && <div className="mt-5"><LoadingBlock rows={3} /></div>}

      {preview && (
        <div className="mt-5">
          <SectionCard
            title={`Preview — ${preview.label}`}
            description={`${fmtDate(from)} → ${fmtDate(to)}`}
            actions={
              <Button variant="outline" size="sm" className="h-8 rounded-lg text-[12px]" onClick={() => setPreview(null)}>
                Close
              </Button>
            }
          >
            {preview.empty ? (
              <p className="py-8 text-center text-[13.5px] text-muted-foreground">
                No records in this period — nothing will be fabricated.
              </p>
            ) : (
              <div className="space-y-5">
                {preview.sections.map((s, i) => (
                  <div key={i}>
                    {s.heading && <p className="mb-2 text-[12.5px] font-bold uppercase tracking-wider text-primary dark:text-gold">{s.heading}</p>}
                    <div className="ios-scroll overflow-x-auto">
                      <table className="am-table min-w-[520px]">
                        <thead>
                          <tr>{s.columns.map((c) => <th key={c.key} className={c.align === "right" ? "text-right" : ""}>{c.label}</th>)}</tr>
                        </thead>
                        <tbody>
                          {s.rows.map((row, ri) => (
                            <tr key={ri}>
                              {s.columns.map((c) => (
                                <td key={c.key} className={c.align === "right" ? "tabular text-right" : ""}>{String(row[c.key] ?? "")}</td>
                              ))}
                            </tr>
                          ))}
                          {s.totalsRow && (
                            <tr className="font-bold">
                              {s.columns.map((c) => (
                                <td key={c.key} className={`tabular ${c.align === "right" ? "text-right" : ""}`}>{String(s.totalsRow?.[c.key] ?? "")}</td>
                              ))}
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                    {s.note && <p className="mt-2 text-[12px] italic text-muted-foreground">{s.note}</p>}
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      <p className="mt-5 flex items-center gap-1.5 text-[12px] text-muted-foreground">
        <FileText className="size-3.5" /> Empty periods are labelled honestly — AM&M never invents numbers.
      </p>
    </div>
  );
}

// keep Money referenced for future preview money formatting
void Money;
