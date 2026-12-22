"use client";

// ─── Notifications center (brief Part 10) ─────────────────────────────────────
import { useCallback, useEffect, useState } from "react";
import { Bell, CheckCheck, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { fmtDate } from "@/lib/money";
import { PageHeader, EmptyState, LoadingBlock } from "./ui-kit";
import { Button } from "@/components/ui/button";

interface Notif { id: string; title: string; body: string; kind: string; readAt: string | null; createdAt: string }

export function NotificationsView() {
  const [items, setItems] = useState<Notif[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      const data = await res.json();
      setItems(data.items ?? []);
      setUnread(data.unread ?? 0);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 30);
    return () => window.clearTimeout(t);
  }, [load]);

  async function markAll() {
    await fetch("/api/notifications", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ all: true }),
    });
    toast.success("All marked as read");
    void load();
  }

  return (
    <div className="animate-in">
      <PageHeader
        icon={<Bell className="size-5" />}
        title="Notifications"
        subtitle={unread > 0 ? `${unread} unread` : "You're all caught up"}
        actions={unread > 0 && (
          <Button variant="outline" className="h-9 rounded-xl text-[13px]" onClick={() => void markAll()}>
            <CheckCheck className="size-4" /> Mark all read
          </Button>
        )}
      />

      {loading ? (
        <LoadingBlock rows={3} />
      ) : items.length === 0 ? (
        <EmptyState icon={<Bell className="size-6" />} title="No notifications" hint="Approvals, overdue invoices and company alerts appear here." />
      ) : (
        <div className="space-y-2">
          {items.map((n) => (
            <div key={n.id} className={`rounded-2xl border bg-card p-3.5 shadow-sm ${!n.readAt ? "border-gold/40" : ""}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-foreground">{n.title}</p>
                  {n.body && <p className="mt-0.5 text-[12.5px] text-muted-foreground">{n.body}</p>}
                </div>
                {!n.readAt && <span className="mt-1 size-2 shrink-0 rounded-full bg-gold" />}
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground/70">{fmtDate(n.createdAt.slice(0, 10))}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

void Loader2;
