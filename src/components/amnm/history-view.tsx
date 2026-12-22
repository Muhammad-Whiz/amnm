"use client";

// ─── History & Records — global search across everything (brief Part 10) ─────
import { useCallback, useEffect, useState } from "react";
import { ClipboardList, History, Loader2, Receipt, TrendingUp, BookOpen } from "lucide-react";
import { useAmnm } from "@/lib/store";
import { fmtDate } from "@/lib/money";
import { PageHeader, EmptyState, Money, LoadingBlock, StatusPill, Toolbar, SectionCard } from "./ui-kit";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

interface FeedItem {
  id: string; kind: string; date: string; title: string; sub: string;
  amountPaisa: number | null; refId: string;
}

const KIND_META: Record<string, { icon: React.ReactNode; label: string; cls: string }> = {
  sheet: { icon: <ClipboardList className="size-4" />, label: "Sheet", cls: "bg-primary/10 text-primary dark:text-gold" },
  expense: { icon: <Receipt className="size-4" />, label: "Expense", cls: "bg-destructive/10 text-destructive" },
  income: { icon: <TrendingUp className="size-4" />, label: "Income", cls: "bg-emerald-600/10 text-emerald-600" },
  journal: { icon: <BookOpen className="size-4" />, label: "Journal", cls: "bg-secondary text-secondary-foreground" },
};

export function HistoryView() {
  const { activeSiteId } = useAmnm();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [items, setItems] = useState<FeedItem[]>([]);
  const [balances, setBalances] = useState<{ receivablesPaisa: number; payablesPaisa: number } | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams(activeSiteId ? { siteId: activeSiteId } : {});
      if (q) p.set("q", q);
      const res = await fetch(`/api/history?${p}`, { cache: "no-store" });
      const data = await res.json();
      setBalances(data.balances ?? null);
      setItems((data.feed ?? []).filter((f: FeedItem) => !kind || f.kind === kind));
    } finally {
      setLoading(false);
    }
  }, [activeSiteId, q, kind]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 250);
    return () => window.clearTimeout(t);
  }, [load]);

  return (
    <div className="animate-in">
      <PageHeader
        icon={<History className="size-5" />}
        title="History & Records"
        subtitle="Every submitted record — permanently preserved, searchable"
      />

      {balances && (
        <div className="mb-4 flex flex-wrap gap-2">
          <span className="rounded-full border border-gold/40 bg-gold/10 px-3.5 py-1.5 text-[12.5px] font-semibold text-[#7a6114] dark:text-gold">
            Receivables: <Money paisa={balances.receivablesPaisa} />
          </span>
          <span className="rounded-full border border-destructive/25 bg-destructive/8 px-3.5 py-1.5 text-[12.5px] font-semibold text-destructive">
            Payables: <Money paisa={balances.payablesPaisa} />
          </span>
        </div>
      )}

      <Toolbar>
        <Input placeholder="Search sheets, expenses, income, journal…" value={q} onChange={(e) => setQ(e.target.value)} className="h-9 w-[240px] text-[13px]" />
        <div className="grid h-9 grid-cols-5 rounded-xl border bg-muted/60 p-0.5 text-[11.5px] font-semibold">
          {["", "sheet", "expense", "income", "journal"].map((k) => (
            <button key={k || "all"} onClick={() => setKind(k)}
              className={`rounded-lg px-2 transition ${kind === k ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>
              {k ? KIND_META[k].label : "All"}
            </button>
          ))}
        </div>
      </Toolbar>

      {loading ? (
        <LoadingBlock rows={6} />
      ) : items.length === 0 ? (
        <EmptyState icon={<History className="size-6" />} title="No records found" hint="Try a different search or filter." />
      ) : (
        <div className="space-y-2">
          {items.map((f) => {
            const meta = KIND_META[f.kind] ?? KIND_META.journal;
            return (
              <div key={f.id} className="flex items-center gap-3 rounded-2xl border bg-card p-3.5 shadow-sm">
                <span className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${meta.cls}`}>
                  {meta.icon}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-semibold text-foreground">{f.title}</p>
                  <p className="truncate text-[12.5px] text-muted-foreground">{fmtDate(f.date)} · {f.sub}</p>
                </div>
                {f.amountPaisa !== null && (
                  <Money paisa={f.amountPaisa} className={`text-[14.5px] font-bold ${f.kind === "expense" ? "text-destructive" : f.kind === "income" ? "text-emerald-600" : "text-foreground"}`} />
                )}
              </div>
            );
          })}
        </div>
      )}

      <p className="mt-4 text-[12px] text-muted-foreground">
        Deletions are soft (recoverable) and every edit is versioned with user attribution.
      </p>
      <StatusPill status="AUDIT LOG ACTIVE" className="mt-2" />
    </div>
  );
}

// keep SectionCard referenced
void SectionCard;
