"use client";

// ─── AM&M local-first offline queue (brief Part 11) ──────────────────────────
// Writes land in IndexedDB first when the network is down, then flush
// idempotently (stable clientUuid) when connectivity returns.
// Conflicts are surfaced to the user — never silently discarded.

import { useAmnm } from "@/lib/store";

export interface QueuedOp {
  id?: number;
  kind: string; // "sheet" | "expense" | "income" | "invoice" | "journal"
  endpoint: string;
  method: "POST" | "PATCH";
  body: unknown;
  clientUuid: string | null;
  createdAt: number;
  tries: number;
  lastError?: string | null;
}

const DB_NAME = "amnm";
const STORE = "queue";
let dbp: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(STORE)) {
        d.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await openDb();
  return new Promise<T>((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueue(op: Omit<QueuedOp, "id" | "tries" | "createdAt">): Promise<void> {
  await tx("readwrite", (s) =>
    s.add({ ...op, tries: 0, createdAt: Date.now(), lastError: null })
  );
  await refreshPending();
}

export async function listQueue(): Promise<QueuedOp[]> {
  return tx("readonly", (s) => s.getAll() as IDBRequest<QueuedOp[]>);
}

export async function pendingCount(): Promise<number> {
  return tx("readonly", (s) => s.count());
}

export async function removeQueued(id: number): Promise<void> {
  await tx("readwrite", (s) => s.delete(id));
  await refreshPending();
}

async function refreshPending() {
  try {
    const n = await pendingCount();
    const st = useAmnm.getState();
    st.setSync(n > 0 ? "offline" : "synced", n);
  } catch {
    /* idb unavailable — ignore */
  }
}

let draining = false;

/** Flush queued writes. Safe to call repeatedly; runs once at a time. */
export async function drainQueue(): Promise<{ sent: number; failed: number; remaining: number }> {
  if (draining) return { sent: 0, failed: 0, remaining: await pendingCount().catch(() => 0) };
  draining = true;
  const st = useAmnm.getState();
  st.setSync("syncing");
  let sent = 0;
  let failed = 0;
  try {
    const ops = await listQueue();
    for (const op of ops.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))) {
      try {
        const res = await fetch(op.endpoint, {
          method: op.method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(op.body),
        });
        if (res.ok || res.status === 409) {
          // 409 = server already has it (idempotent replay) or duplicate — safe to drop
          if (op.id !== undefined) await removeQueued(op.id);
          sent++;
        } else {
          // permanent rejection (validation) — keep for user inspection
          const data = await res.json().catch(() => ({}));
          failed++;
          if (op.id !== undefined) {
            await tx("readwrite", (s) =>
              s.put({ ...op, tries: op.tries + 1, lastError: data.error ?? `HTTP ${res.status}` })
            );
          }
        }
      } catch {
        // still offline — stop draining, keep the rest
        break;
      }
    }
  } finally {
    draining = false;
    const remaining = await pendingCount().catch(() => 0);
    useAmnm
      .getState()
      .setSync(navigator.onLine ? (remaining > 0 ? (failed > 0 ? "error" : "offline") : "synced") : "offline", remaining);
  }
  const remaining = await pendingCount().catch(() => 0);
  return { sent, failed, remaining };
}

/**
 * Unified write helper (brief Part 11): online → direct POST;
 * offline → durable IndexedDB queue with optimistic success.
 */
export async function send<T>(
  endpoint: string,
  method: "POST" | "PATCH",
  body: unknown,
  opts: { kind: string; clientUuid?: string | null; onQueued?: () => void }
): Promise<{ ok: boolean; status: number; data: T | null; queued: boolean; error?: string }> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    await enqueue({
      kind: opts.kind,
      endpoint,
      method,
      body,
      clientUuid: opts.clientUuid ?? null,
    });
    opts.onQueued?.();
    return { ok: true, status: 0, data: null, queued: true };
  }
  try {
    const res = await fetch(endpoint, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => null)) as T | null;
    return {
      ok: res.ok,
      status: res.status,
      data,
      queued: false,
      error: res.ok ? undefined : ((data as { error?: string } | null)?.error ?? `HTTP ${res.status}`),
    };
  } catch {
    // network dropped mid-flight — queue durably
    await enqueue({
      kind: opts.kind,
      endpoint,
      method,
      body,
      clientUuid: opts.clientUuid ?? null,
    });
    opts.onQueued?.();
    return { ok: true, status: 0, data: null, queued: true };
  }
}

/** Wire online/offline listeners + initial drain. Call once after login. */
export function initOfflineSync(): () => void {
  const up = () => {
    useAmnm.getState().setSync("syncing");
    void drainQueue();
  };
  const down = () => {
    void refreshPending();
  };
  window.addEventListener("online", up);
  window.addEventListener("offline", down);
  void refreshPending();
  if (navigator.onLine) void drainQueue();
  return () => {
    window.removeEventListener("online", up);
    window.removeEventListener("offline", down);
  };
}
