import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requirePermission, snapshotVersion } from "@/lib/api-auth";
import {
  postExpenseJournal,
  postIncomeJournal,
  postJournal,
  voidJournalForRef,
} from "@/lib/accounting";

export const dynamic = "force-dynamic";

interface ConflictIncoming {
  date?: string;
  amountPaisa?: number;
  category?: string;
  method?: string;
  paidTo?: string;
  description?: string;
  reference?: string;
  customerName?: string;
  kind?: string;
  issueDate?: string;
  dueDate?: string | null;
  number?: string;
}

interface ConflictPayload {
  incoming?: ConflictIncoming;
  existing?: Record<string, unknown>;
  detectedAt?: string;
}

// GET /api/sync/conflicts — unresolved conflicts for this organization
export async function GET() {
  const guard = await requirePermission("history.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const rows = await db.syncRecord.findMany({
    where: { orgId: user.orgId, status: "CONFLICT" },
    orderBy: { syncedAt: "desc" },
    take: 100,
  });

  const items = rows.map((r) => {
    let payload: ConflictPayload = {};
    try {
      payload = (JSON.parse(r.conflictData ?? "{}") as ConflictPayload) ?? {};
    } catch {
      /* corrupted evidence — still listed, unresolvable flag below */
    }
    return {
      id: r.id,
      entityType: r.entityType,
      clientUuid: r.clientUuid,
      serverId: r.serverId,
      detectedAt: r.syncedAt,
      incoming: payload.incoming ?? null,
      existing: payload.existing ?? null,
      corrupt: !payload.incoming,
    };
  });

  return json({ items });
}

// POST /api/sync/conflicts?id=…  body { resolution: "KEEP_SERVER" | "ACCEPT_INCOMING" }
// KEEP_SERVER → the on-file record stays authoritative; conflict archived.
// ACCEPT_INCOMING → applies the stored incoming payload through the same
// accounting paths as manual edits (void → update → repost), books stay balanced.
export async function POST(req: NextRequest) {
  const guard = await requirePermission("accounting.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id required");
  const body = (await req.json().catch(() => null)) as { resolution?: string } | null;
  const resolution = body?.resolution === "ACCEPT_INCOMING" ? "ACCEPT_INCOMING" : "KEEP_SERVER";

  const rec = await db.syncRecord.findFirst({ where: { id, orgId: user.orgId } });
  if (!rec) return fail("Conflict not found", 404);
  if (rec.status !== "CONFLICT") return json({ ok: true, alreadyResolved: true });

  if (resolution === "KEEP_SERVER") {
    await db.syncRecord.update({
      where: { id },
      data: { status: "RESOLVED", conflictData: (rec.conflictData ?? "{}").replace(/^\{/, '{"resolution":"KEEP_SERVER",') },
    });
    await audit({ orgId: user.orgId, actorId: user.id, action: "sync.resolve", entityType: rec.entityType, entityId: rec.serverId, meta: { resolution, conflictId: id } });
    return json({ ok: true, resolution });
  }

  // ACCEPT_INCOMING — evidence must be intact
  let payload: ConflictPayload;
  try {
    payload = JSON.parse(rec.conflictData ?? "{}") as ConflictPayload;
  } catch {
    return fail("Conflict evidence unreadable — resolve manually in the module", 422);
  }
  const incoming = payload.incoming;
  if (!incoming) return fail("Conflict evidence missing — resolve manually in the module", 422);

  try {
    if (rec.entityType === "Expense") {
      const existing = await db.expense.findFirst({ where: { id: rec.serverId, orgId: user.orgId, deletedAt: null } });
      if (!existing) return fail("Server record deleted — keeping server state", 409);
      const amountPaisa = Math.round(Number(incoming.amountPaisa ?? existing.amountPaisa));
      if (!Number.isFinite(amountPaisa) || amountPaisa <= 0) return fail("Incoming amount invalid");
      await snapshotVersion({ entityType: "Expense", entityId: existing.id, data: existing, actorId: user.id });
      await db.$transaction(async (tx) => {
        await voidJournalForRef(tx, "Expense", existing.id);
        const updated = await tx.expense.update({
          where: { id: existing.id },
          data: {
            date: incoming.date ?? existing.date,
            method: incoming.method ?? existing.method,
            paidTo: incoming.paidTo ?? existing.paidTo,
            category: incoming.category ?? existing.category,
            description: incoming.description ?? existing.description,
            reference: incoming.reference ?? existing.reference,
            amountPaisa,
          },
        });
        if (updated.status === "APPROVED") await postExpenseJournal(tx, { ...updated, accountId: null });
      });
    } else if (rec.entityType === "Income") {
      const existing = await db.income.findFirst({ where: { id: rec.serverId, orgId: user.orgId, deletedAt: null } });
      if (!existing) return fail("Server record deleted — keeping server state", 409);
      const amountPaisa = Math.round(Number(incoming.amountPaisa ?? existing.amountPaisa));
      if (!Number.isFinite(amountPaisa) || amountPaisa <= 0) return fail("Incoming amount invalid");
      await snapshotVersion({ entityType: "Income", entityId: existing.id, data: existing, actorId: user.id });
      await db.$transaction(async (tx) => {
        await voidJournalForRef(tx, "Income", existing.id);
        const updated = await tx.income.update({
          where: { id: existing.id },
          data: {
            date: incoming.date ?? existing.date,
            method: incoming.method ?? existing.method,
            description: incoming.description ?? existing.description,
            reference: incoming.reference ?? existing.reference,
            amountPaisa,
          },
        });
        await postIncomeJournal(tx, { ...updated, accountId: null });
      });
    } else if (rec.entityType === "Invoice") {
      const existing = await db.invoice.findFirst({ where: { id: rec.serverId, orgId: user.orgId, deletedAt: null } });
      if (!existing) return fail("Server record deleted — keeping server state", 409);
      const amountPaisa = Math.round(Number(incoming.amountPaisa ?? existing.amountPaisa));
      if (!Number.isFinite(amountPaisa) || amountPaisa <= 0) return fail("Incoming amount invalid");
      await snapshotVersion({ entityType: "Invoice", entityId: existing.id, data: existing, actorId: user.id });
      const kind = incoming.kind ?? existing.kind;
      await db.$transaction(async (tx) => {
        await voidJournalForRef(tx, "Invoice", existing.id);
        const updated = await tx.invoice.update({
          where: { id: existing.id },
          data: {
            issueDate: incoming.issueDate ?? existing.issueDate,
            dueDate: incoming.dueDate !== undefined ? incoming.dueDate : existing.dueDate,
            number: incoming.number ?? existing.number,
            description: incoming.description ?? existing.description,
            amountPaisa,
          },
        });
        const label = updated.number || updated.description || updated.id.slice(0, 8);
        const expCat = incoming.category ?? "Supplier Payments";
        await postJournal(tx, {
          orgId: user.orgId,
          date: updated.issueDate,
          memo: `${kind === "PAYABLE" ? "Supplier invoice" : "Customer invoice"} — ${label} (conflict resolution)`,
          refType: "Invoice",
          refId: updated.id,
          enteredById: user.id,
          clientUuid: null, // repost after void — original post owns the clientUuid
          lines:
            kind === "PAYABLE"
              ? [
                  { accountCode: `EXPENSE:${expCat}`, debitPaisa: amountPaisa },
                  { accountCode: "AP", creditPaisa: amountPaisa },
                ]
              : [
                  { accountCode: "AR", debitPaisa: amountPaisa },
                  { accountCode: "INCOME", creditPaisa: amountPaisa },
                ],
        });
      });
    } else {
      // DailySheet: children carry rate snapshots & server math — never blind-overwrite
      return fail("Sheets can't be overwritten remotely — edit the sheet in Operations", 422);
    }
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Applying incoming payload failed", 500);
  }

  await db.syncRecord.update({
    where: { id },
    data: { status: "RESOLVED", conflictData: (rec.conflictData ?? "{}").replace(/^\{/, '{"resolution":"ACCEPT_INCOMING",') },
  });
  await audit({ orgId: user.orgId, actorId: user.id, action: "sync.resolve", entityType: rec.entityType, entityId: rec.serverId, meta: { resolution, conflictId: id } });
  return json({ ok: true, resolution });
}
