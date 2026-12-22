// ─── AM&M sync-conflict detection (brief Part 11) ────────────────────────────
// When a device replays a write whose stable clientUuid already exists on the
// server, we compare the incoming payload with the stored row. Identical
// payloads are plain idempotent replays. Divergent payloads are CONFLICTS:
// they are recorded durably (SyncRecord) and surfaced to the user — never
// silently discarded, never blindly last-write-wins.

import type { Prisma } from "@prisma/client";

type Tx = Prisma.TransactionClient | Pick<Prisma.TransactionClient, "syncRecord">;

export interface ComparableFields {
  date?: string;
  category?: string;
  amountPaisa?: number;
  siteId?: string;
}

/** Compare only business-meaningful fields; formatting noise is ignored. */
export function payloadDiffers(
  incoming: ComparableFields,
  existing: ComparableFields
): boolean {
  if (
    incoming.amountPaisa !== undefined &&
    existing.amountPaisa !== undefined &&
    Math.round(incoming.amountPaisa) !== Math.round(existing.amountPaisa)
  )
    return true;
  if (incoming.date !== undefined && existing.date !== undefined && incoming.date !== existing.date)
    return true;
  if (
    incoming.category !== undefined &&
    existing.category !== undefined &&
    incoming.category !== existing.category
  )
    return true;
  return false;
}

/**
 * Record a durable conflict row. Upserts by clientUuid so repeated replays
 * of the same divergent payload never duplicate rows — the latest divergence
 * overwrites the stored evidence.
 */
export async function recordConflict(
  tx: Tx,
  opts: {
    orgId: string;
    entityType: string;
    clientUuid: string;
    serverId: string;
    incoming: unknown;
    existing: unknown;
  }
): Promise<void> {
  const conflictData = JSON.stringify({
    incoming: opts.incoming,
    existing: opts.existing,
    detectedAt: new Date().toISOString(),
  });
  await tx.syncRecord.upsert({
    where: { clientUuid: opts.clientUuid },
    create: {
      orgId: opts.orgId,
      entityType: opts.entityType,
      clientUuid: opts.clientUuid,
      serverId: opts.serverId,
      status: "CONFLICT",
      conflictData,
    },
    update: {
      serverId: opts.serverId,
      status: "CONFLICT",
      conflictData,
    },
  });
}
