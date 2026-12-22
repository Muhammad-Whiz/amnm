import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requirePermission, snapshotVersion } from "@/lib/api-auth";
import { postJournal, voidJournalForRef, recomputeInvoiceStatus } from "@/lib/accounting";
import { payloadDiffers, recordConflict } from "@/lib/sync-conflicts";
import { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

// GET /api/finance/invoices?kind=PAYABLE|RECEIVABLE&siteId&status&q
export async function GET(req: NextRequest) {
  const guard = await requirePermission("accounting.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const sp = req.nextUrl.searchParams;
  const kind = sp.get("kind") === "PAYABLE" ? "PAYABLE" : "RECEIVABLE";
  const siteId = sp.get("siteId");
  const status = sp.get("status");
  const q = sp.get("q");

  const siteIds = user.isSupreme
    ? (await db.site.findMany({ where: { orgId: user.orgId }, select: { id: true } })).map((s) => s.id)
    : user.siteIds;

  const where: Record<string, unknown> = {
    orgId: user.orgId,
    kind,
    deletedAt: null,
    siteId: siteId ? siteId : { in: siteIds },
  };
  if (q) where.OR = [{ number: { contains: q } }, { description: { contains: q } }];

  const invoices = await db.invoice.findMany({
    where,
    orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
    take: 300,
    include: {
      site: { select: { name: true } },
      supplier: { select: { id: true, name: true } },
      customer: { select: { id: true, name: true } },
    },
  });

  let items = invoices.map((i) => ({
    ...i,
    remainingPaisa: Math.max(0, i.amountPaisa - i.paidPaisa),
    computedStatus:
      i.status === "CANCELLED"
        ? "CANCELLED"
        : recomputeInvoiceStatus(i.amountPaisa, i.paidPaisa) === "PAID"
          ? "PAID"
          : i.dueDate && i.dueDate < todayISO()
            ? "OVERDUE"
            : recomputeInvoiceStatus(i.amountPaisa, i.paidPaisa),
  }));

  if (status && ["OPEN", "PARTIAL", "PAID", "OVERDUE", "CANCELLED"].includes(status)) {
    items = items.filter((i) => i.computedStatus === status);
  }

  const outstanding = items.reduce((s, i) => s + i.remainingPaisa, 0);
  return json({
    items,
    summary: {
      totalOutstandingPaisa: outstanding,
      count: items.length,
      overdueCount: items.filter((i) => i.computedStatus === "OVERDUE").length,
    },
  });
}

// POST /api/finance/invoices
export async function POST(req: NextRequest) {
  const guard = await requirePermission("accounting.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");
  const kind = body.kind === "PAYABLE" ? "PAYABLE" : "RECEIVABLE";
  const siteId = String(body.siteId ?? "");
  const amountPaisa = Math.round(Number(body.amountPaisa ?? 0));
  const issueDate = String(body.issueDate ?? todayISO());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) return fail("issueDate must be yyyy-mm-dd");
  if (!Number.isFinite(amountPaisa) || amountPaisa <= 0) return fail("amount must be positive");
  const site = await db.site.findFirst({ where: { id: siteId, orgId: user.orgId } });
  if (!site) return fail("Site not found", 404);
  if (kind === "PAYABLE" && !body.supplierId) return fail("PAYABLE invoices need a supplierId");
  if (kind === "RECEIVABLE" && !body.customerId) return fail("RECEIVABLE invoices need a customerId");

  const clientUuid = body.clientUuid ? String(body.clientUuid) : null;
  if (clientUuid) {
    const existing = await db.invoice.findUnique({ where: { clientUuid } });
    if (existing) {
      const incomingCmp = { amountPaisa, date: issueDate, category: undefined };
      if (payloadDiffers(incomingCmp, existing)) {
        await recordConflict(db, {
          orgId: user.orgId,
          entityType: "Invoice",
          clientUuid,
          serverId: existing.id,
          incoming: { kind, issueDate, dueDate: body.dueDate ? String(body.dueDate) : null, amountPaisa, number: String(body.number ?? "").slice(0, 60), description: String(body.description ?? "").slice(0, 500) },
          existing: { kind: existing.kind, issueDate: existing.issueDate, dueDate: existing.dueDate, amountPaisa: existing.amountPaisa, number: existing.number, description: existing.description },
        });
        return json({ invoice: existing, idempotent: true, conflict: true });
      }
      return json({ invoice: existing, idempotent: true });
    }
  }

  const invoice = await db.$transaction(async (tx) => {
    const row = await tx.invoice.create({
      data: {
        orgId: user.orgId,
        siteId,
        kind,
        supplierId: body.supplierId ? String(body.supplierId) : null,
        customerId: body.customerId ? String(body.customerId) : null,
        number: String(body.number ?? "").slice(0, 60),
        description: String(body.description ?? "").slice(0, 500),
        issueDate,
        dueDate: body.dueDate ? String(body.dueDate) : null,
        amountPaisa,
        clientUuid,
      },
    });
    // Accrual at issuance (brief Part 7):
    //   RECEIVABLE → Dr AR / Cr INCOME   ·   PAYABLE → Dr EXPENSE:<cat> / Cr AP
    const label = row.number || row.description || row.id.slice(0, 8);
    const party = kind === "PAYABLE"
      ? (await tx.supplier.findUnique({ where: { id: row.supplierId! } }))?.name ?? "supplier"
      : (await tx.customer.findUnique({ where: { id: row.customerId! } }))?.name ?? "customer";
    const expCat = String(body.category ?? "Supplier Payments").slice(0, 60);
    await postJournal(tx, {
      orgId: user.orgId,
      date: issueDate,
      memo: `${kind === "PAYABLE" ? "Supplier invoice" : "Customer invoice"} — ${label} (${party})`,
      refType: "Invoice",
      refId: row.id,
      enteredById: user.id,
      clientUuid,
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
    return row;
  });

  await audit({ orgId: user.orgId, actorId: user.id, siteId, action: "invoice.create", entityType: "Invoice", entityId: invoice.id, meta: { kind, amountPaisa } });
  return json({ invoice }, 201);
}

// PATCH /api/finance/invoices?id=… — metadata edits (versioned)
export async function PATCH(req: NextRequest) {
  const guard = await requirePermission("accounting.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id required");
  const existing = await db.invoice.findFirst({ where: { id, orgId: user.orgId, deletedAt: null } });
  if (!existing) return fail("Not found", 404);

  await snapshotVersion({ entityType: "Invoice", entityId: id, data: existing, actorId: user.id });
  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");

  const data: Record<string, unknown> = {};
  if (body.number !== undefined) data.number = String(body.number).slice(0, 60);
  if (body.description !== undefined) data.description = String(body.description).slice(0, 500);
  if (body.dueDate !== undefined) data.dueDate = body.dueDate ? String(body.dueDate) : null;
  if (body.status !== undefined && ["OPEN", "CANCELLED"].includes(String(body.status)) && existing.paidPaisa === 0) {
    data.status = String(body.status);
  }
  if (body.amountPaisa !== undefined && existing.paidPaisa === 0) {
    const amountPaisa = Math.round(Number(body.amountPaisa));
    if (amountPaisa <= 0) return fail("amount must be positive");
    if (amountPaisa !== existing.amountPaisa) {
      data.amountPaisa = amountPaisa;
      data.__repost = amountPaisa; // re-post accrual below
    }
  } else if (body.amountPaisa !== undefined && existing.paidPaisa > 0) {
    return fail("Cannot change amount once payments exist", 409);
  }

  const repost = data.__repost as number | undefined;
  delete data.__repost;

  const invoice = await db.$transaction(async (tx) => {
    if (repost !== undefined) {
      await voidJournalForRef(tx, "Invoice", id);
      const label = existing.number || existing.description || id.slice(0, 8);
      const expCat = "Supplier Payments";
      await postJournal(tx, {
        orgId: user.orgId,
        date: existing.issueDate,
        memo: `${existing.kind === "PAYABLE" ? "Supplier invoice" : "Customer invoice"} — ${label}`,
        refType: "Invoice",
        refId: id,
        enteredById: user.id,
        lines:
          existing.kind === "PAYABLE"
            ? [
                { accountCode: `EXPENSE:${expCat}`, debitPaisa: repost },
                { accountCode: "AP", creditPaisa: repost },
              ]
            : [
                { accountCode: "AR", debitPaisa: repost },
                { accountCode: "INCOME", creditPaisa: repost },
              ],
      });
    }
    return tx.invoice.update({ where: { id }, data: data as Prisma.InvoiceUpdateInput });
  });
  await audit({ orgId: user.orgId, actorId: user.id, action: "invoice.update", entityType: "Invoice", entityId: id, meta: { repostAmount: repost ?? null } });
  return json({ invoice });
}

// DELETE /api/finance/invoices?id=… — soft delete
export async function DELETE(req: NextRequest) {
  const guard = await requirePermission("accounting.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id required");
  const existing = await db.invoice.findFirst({ where: { id, orgId: user.orgId, deletedAt: null } });
  if (!existing) return fail("Not found", 404);

  await snapshotVersion({ entityType: "Invoice", entityId: id, data: existing, actorId: user.id });
  await db.$transaction(async (tx) => {
    await tx.invoice.update({ where: { id }, data: { deletedAt: new Date(), status: "CANCELLED" } });
    await voidJournalForRef(tx, "Invoice", id);
  });
  await audit({ orgId: user.orgId, actorId: user.id, action: "invoice.delete", entityType: "Invoice", entityId: id, meta: { voidedJournal: true } });
  return json({ ok: true });
}
