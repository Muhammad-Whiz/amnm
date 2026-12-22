"use client";

// ─── Site Journal — daily shift diary + quick notes (brief Part 10) ───────────
import { useCallback, useEffect, useState } from "react";
import { BookOpen, Bell, Loader2, Plus, Play, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAmnm } from "@/lib/store";
import { fmtDate, todayISO, uuid } from "@/lib/money";
import { PageHeader, SectionCard, EmptyState, LoadingBlock, Field, inputCls } from "./ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { TONES, playPreview, startAlarm, stopAlarm } from "@/lib/sound";

interface Entry { id: string; date: string; text: string; user?: { fullName: string }; site?: { name: string }; createdAt: string }

export function JournalView() {
  const { activeSiteId } = useAmnm();
  const [items, setItems] = useState<Entry[]>([]);
  const [streak, setStreak] = useState<{ entries: number; days: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [date, setDate] = useState(todayISO());
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams(activeSiteId ? { siteId: activeSiteId } : {});
      const res = await fetch(`/api/journal?${p}`, { cache: "no-store" });
      const data = await res.json();
      setItems(data.items ?? []);
      setStreak(data.streak ?? null);
    } finally {
      setLoading(false);
    }
  }, [activeSiteId]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 30);
    return () => window.clearTimeout(t);
  }, [load]);

  async function save() {
    if (!text.trim()) { toast.error("Write something first"); return; }
    setBusy(true);
    try {
      const res = await fetch("/api/journal", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ siteId: activeSiteId, date, text, clientUuid: uuid() }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error ?? "Save failed"); return; }
      toast.success("Journal entry saved");
      setText("");
      void load();
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    const res = await fetch(`/api/journal?id=${id}`, { method: "DELETE" });
    if (res.ok) { toast.success("Entry removed"); void load(); } else toast.error("Remove failed");
  }

  return (
    <div className="animate-in">
      <PageHeader
        icon={<BookOpen className="size-5" />}
        title="Site Journal"
        subtitle="Daily shift notes — production, issues, diesel, visitors, plans"
        actions={streak && (
          <span className="rounded-full bg-gold/12 px-3.5 py-1.5 text-[12.5px] font-bold text-[#7a6114] dark:text-gold">
            {streak.entries} entries · {streak.days} days
          </span>
        )}
      />

      <SectionCard title="Today's entry" className="mb-5">
        <div className="space-y-3">
          <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${inputCls} w-[180px]`} /></Field>
          <Textarea
            className="am-textarea"
            rows={4}
            placeholder="How did the shift go? Production, issues, diesel, visitors, plans for tomorrow…"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <Button className="btn-hero h-11 rounded-xl px-6 font-bold" onClick={() => void save()} disabled={busy || !text.trim()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} Save entry
          </Button>
        </div>
      </SectionCard>

      {loading ? (
        <LoadingBlock rows={3} />
      ) : items.length === 0 ? (
        <EmptyState icon={<BookOpen className="size-6" />} title="Your journal is empty" hint="One short entry a day keeps the whole site story." />
      ) : (
        <div className="space-y-2.5">
          {items.map((e) => (
            <div key={e.id} className="rounded-2xl border bg-card p-4 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[13px] font-bold text-foreground">{fmtDate(e.date)}{e.site ? ` — ${e.site.name}` : ""}</p>
                  <p className="mt-1 whitespace-pre-wrap text-[13.5px] leading-relaxed text-foreground/90">{e.text}</p>
                  {e.user && <p className="mt-1.5 text-[11.5px] text-muted-foreground/70">— {e.user.fullName}</p>}
                </div>
                <button aria-label="Delete entry" onClick={() => void remove(e.id)} className="rounded-lg p-2 text-destructive hover:bg-destructive/10">
                  <Trash2 className="size-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <RemindersPanel />
    </div>
  );
}

// ─── Reminders & Alarms (brief Part 10) — real tones, cloud-synced ───────────
interface Reminder { id: string; title: string; time: string; repeat: string; tone: string; enabled: boolean }

function RemindersPanel() {
  const [items, setItems] = useState<Reminder[]>([]);
  const [title, setTitle] = useState("");
  const [time, setTime] = useState("08:00");
  const [repeat, setRepeat] = useState("daily");
  const [tone, setTone] = useState("chime");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/reminders", { cache: "no-store" });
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

  // Alarm engine: tick every 20s, fire matching enabled reminders once per minute
  useEffect(() => {
    const firedKey = (r: Reminder) => `${r.id}:${new Date().toISOString().slice(0, 16)}`;
    const seen = new Set<string>();
    const tick = () => {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const dow = now.getDay();
      for (const r of items) {
        if (!r.enabled || r.time !== hhmm) continue;
        if (r.repeat === "weekdays" && (dow === 0 || dow === 6)) continue;
        const key = firedKey(r);
        if (seen.has(key)) continue;
        seen.add(key);
        try {
          startAlarm(r.tone as never);
          if ("Notification" in window && Notification.permission === "granted") {
            new Notification("AM&M Reminder", { body: r.title });
          }
          window.setTimeout(() => stopAlarm(), 20_000);
        } catch { /* audio unavailable */ }
      }
    };
    const iv = window.setInterval(tick, 20_000);
    return () => window.clearInterval(iv);
  }, [items]);

  async function add() {
    if (!title.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/reminders", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, time, repeat, tone, clientUuid: uuid() }),
      });
      if (!res.ok) { toast.error("Could not save reminder"); return; }
      toast.success("Reminder set");
      setTitle("");
      void load();
    } finally {
      setBusy(false);
    }
  }

  async function toggle(r: Reminder) {
    await fetch(`/api/reminders?id=${r.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: !r.enabled }),
    });
    void load();
  }

  async function remove(id: string) {
    await fetch(`/api/reminders?id=${id}`, { method: "DELETE" });
    void load();
  }

  return (
    <SectionCard
      title="Reminders & alarms"
      description="Shift start, maintenance, payment due — real alarm tones"
      className="mt-6"
      actions={
        <Button variant="outline" size="sm" className="h-8 rounded-lg text-[12px]" onClick={() => playPreview(tone as never)}>
          <Play className="size-3.5" /> Test {TONES.find((t) => t.name === tone)?.label}
        </Button>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <Field label="Reminder"><Input value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="Shift briefing" /></Field>
          <Field label="Time"><Input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={inputCls} /></Field>
          <Field label="Repeat">
            <select value={repeat} onChange={(e) => setRepeat(e.target.value)} className={inputCls}>
              <option value="once">Once</option>
              <option value="daily">Every day</option>
              <option value="weekdays">Mon–Fri</option>
            </select>
          </Field>
          <Field label="Tone">
            <select value={tone} onChange={(e) => setTone(e.target.value)} className={inputCls}>
              {TONES.map((t) => <option key={t.name} value={t.name}>{t.label}</option>)}
            </select>
          </Field>
        </div>
        <Button className="btn-hero h-10 rounded-xl px-5 text-[13.5px] font-bold" onClick={() => void add()} disabled={busy || !title.trim()}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Bell className="size-4" />} Set reminder
        </Button>

        {loading ? null : items.length === 0 ? (
          <p className="rounded-xl bg-muted/60 px-3 py-2.5 text-[12.5px] text-muted-foreground">
            No reminders yet. Alarms ring while AM&M is open (even in a background tab) — install the app for longer-lived timers.
          </p>
        ) : (
          <div className="space-y-1.5">
            {items.map((r) => (
              <div key={r.id} className="flex items-center gap-3 rounded-xl border bg-background/60 px-3 py-2.5">
                <span className="tabular text-[15px] font-bold text-primary dark:text-gold">{r.time}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-semibold text-foreground">{r.title}</p>
                  <p className="text-[11.5px] text-muted-foreground">{r.repeat === "once" ? "Once" : r.repeat === "daily" ? "Every day" : "Mon–Fri"} · {TONES.find((t) => t.name === r.tone)?.label ?? r.tone}</p>
                </div>
                <button role="switch" aria-checked={r.enabled} aria-label={`Toggle ${r.title}`} onClick={() => void toggle(r)}
                  className={`relative h-6 w-11 rounded-full transition ${r.enabled ? "bg-primary dark:bg-gold" : "bg-muted-foreground/30"}`}>
                  <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${r.enabled ? "left-[22px]" : "left-0.5"}`} />
                </button>
                <button aria-label="Delete reminder" onClick={() => void remove(r.id)} className="rounded-lg p-1.5 text-destructive hover:bg-destructive/10">
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </SectionCard>
  );
}
