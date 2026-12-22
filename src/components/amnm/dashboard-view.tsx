"use client";

// ─── Executive Dashboard — every figure from real DB records (brief Part 8) ──
import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle, ClipboardList, Droplets, HardHat, Landmark,
  Receipt, TrendingUp, Truck, Wallet,
} from "lucide-react";
import { useAmnm } from "@/lib/store";
import { formatHours, todayISO } from "@/lib/money";
import { PageHeader, StatCard, SectionCard, LoadingBlock, Money } from "./ui-kit";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

interface Kpis {
  sites: number; sheetsToday: number; excavatorMinutes: number; breakdownMinutes: number;
  dieselLtr: number; trips: number; tonnageTons: number; rentPaisa: number; challanPaisa: number;
  sheetGrandPaisa: number; expensesTodayPaisa: number; revenuePeriodPaisa: number;
  expensesPeriodPaisa: number; receivablesPaisa: number; payablesPaisa: number;
  cashPaisa: number; bankPaisa: number; pendingApprovals: number;
}
interface Alerts { overdueInvoices: number; pendingApprovals: number }

export function DashboardView() {
  const { user, activeSiteId } = useAmnm();
  const [from, setFrom] = useState(todayISO());
  const [to, setTo] = useState(todayISO());
  const [kpis, setKpis] = useState<Kpis | null>(null);
  const [alerts, setAlerts] = useState<Alerts | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const q = new URLSearchParams({ from, to, ...(activeSiteId ? { siteId: activeSiteId } : {}) });
      const res = await fetch(`/api/dashboard?${q}`, { cache: "no-store" });
      const data = await res.json();
      setKpis(data.kpis);
      setAlerts(data.alerts);
    } catch {
      setKpis(null);
    } finally {
      setLoading(false);
    }
  }, [from, to, activeSiteId]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 50);
    return () => window.clearTimeout(t);
  }, [load]);

  return (
    <div className="animate-in">
      <PageHeader
        icon={<Wallet className="size-5" />}
        title={`Salaam, ${user?.fullName?.split(" ")[0] ?? "Owner"}`}
        subtitle="Command center — all figures from recorded AM&M data"
        actions={
          <div className="flex items-center gap-2">
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-[140px] text-[13px]" aria-label="From date" />
            <span className="text-xs text-muted-foreground">to</span>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-[140px] text-[13px]" aria-label="To date" />
          </div>
        }
      />

      {/* Alerts strip */}
      {alerts && (alerts.overdueInvoices > 0 || alerts.pendingApprovals > 0) && (
        <div className="mb-5 flex flex-wrap gap-2">
          {alerts.pendingApprovals > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/40 bg-gold/10 px-3 py-1.5 text-[12.5px] font-semibold text-[#7a6114] dark:text-gold">
              <ClipboardList className="size-3.5" /> {alerts.pendingApprovals} awaiting approval
            </span>
          )}
          {alerts.overdueInvoices > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-destructive/30 bg-destructive/8 px-3 py-1.5 text-[12.5px] font-semibold text-destructive">
              <AlertTriangle className="size-3.5" /> {alerts.overdueInvoices} overdue invoice(s)
            </span>
          )}
        </div>
      )}

      {loading && !kpis ? (
        <LoadingBlock rows={6} />
      ) : !kpis ? (
        <p className="py-16 text-center text-sm text-muted-foreground">Could not load dashboard.</p>
      ) : (
        <div className="space-y-5">
          {/* Money position */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Cash" value={<Money paisa={kpis.cashPaisa} compact />} sub="All cash accounts" icon={<Wallet className="size-4" />} tone="navy" />
            <StatCard label="Bank" value={<Money paisa={kpis.bankPaisa} compact />} sub="All bank accounts" icon={<Landmark className="size-4" />} tone="navy" />
            <StatCard label="Receivables" value={<Money paisa={kpis.receivablesPaisa} compact />} sub="Owed to the company" icon={<TrendingUp className="size-4" />} tone={kpis.receivablesPaisa > 0 ? "gold" : "default"} />
            <StatCard label="Payables" value={<Money paisa={kpis.payablesPaisa} compact />} sub="Company owes" icon={<Receipt className="size-4" />} tone={kpis.payablesPaisa > 0 ? "danger" : "default"} />
          </div>

          {/* Today's operations */}
          <SectionCard
            title={from === to ? "Today's operations" : "Operations in period"}
            description={`${formatHours(kpis.excavatorMinutes)} excavator time · ${kpis.sheetsToday} sheet(s)`}
          >
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <OpStat icon={<HardHat className="size-4" />} label="Excavator hours" value={formatHours(kpis.excavatorMinutes)} />
              <OpStat icon={<Truck className="size-4" />} label="Dumper trips" value={String(kpis.trips)} />
              <OpStat icon={<TrendingUp className="size-4" />} label="Tonnage" value={`${kpis.tonnageTons.toLocaleString()} t`} />
              <OpStat icon={<Droplets className="size-4" />} label="Diesel" value={`${kpis.dieselLtr.toLocaleString()} L`} />
            </div>
            {(kpis.rentPaisa > 0 || kpis.challanPaisa > 0) && (
              <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 border-t pt-3 text-[13px]">
                <span className="text-muted-foreground">Rent total: <Money paisa={kpis.rentPaisa} className="font-semibold text-foreground" /></span>
                <span className="text-muted-foreground">Challan total: <Money paisa={kpis.challanPaisa} className="font-semibold text-foreground" /></span>
                <span className="text-muted-foreground">Sheet grand total: <Money paisa={kpis.sheetGrandPaisa} className="font-semibold text-foreground" /></span>
              </div>
            )}
          </SectionCard>

          {/* Finance summary */}
          <SectionCard title="Finance summary" description="Recorded income vs approved expenses in period">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="Revenue" value={<Money paisa={kpis.revenuePeriodPaisa} compact />} tone="success" />
              <StatCard label="Expenses" value={<Money paisa={kpis.expensesPeriodPaisa} compact />} tone={kpis.expensesPeriodPaisa > kpis.revenuePeriodPaisa ? "danger" : "default"} />
              <StatCard
                label="Recorded net"
                value={<Money paisa={kpis.revenuePeriodPaisa - kpis.expensesPeriodPaisa} compact />}
                sub="Income − approved expenses"
              />
              <StatCard label="Today's expenses" value={<Money paisa={kpis.expensesTodayPaisa} compact />} />
            </div>
          </SectionCard>
        </div>
      )}
    </div>
  );
}

function OpStat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-background/60 p-3">
      <div className="flex items-center gap-1.5 text-muted-foreground">
        {icon}
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.07em]">{label}</span>
      </div>
      <p className="tabular mt-1 text-lg font-bold text-foreground">{value}</p>
    </div>
  );
}
