import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requirePermission, snapshotVersion } from "@/lib/api-auth";
import { postExpenseJournal, voidJournalForRef } from "@/lib/accounting";
import { payloadDiffers, recordConflict } from "@/lib/sync-conflicts";

export const dynamic = "force-dynamic";

// GET /api/finance/expenses — filtered ledger + summary
export async function GET(req: NextRequest) {
  const guard = await requirePermission("expenses.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const sp = req.nextUrl.searchParams;
  const siteId = sp.get("siteId");
  const from = sp.get("from");
  const to = sp.get("to");
  const category = sp.get("category");
  const method = sp.get("method");
  const status = sp.get("status");
  const q = sp.get("q");

  const siteIds = user.isSupreme
    ? (await db.site.findMany({ where: { orgId: user.orgId }, select: { id: true } })).map((s) => s.id)
    : user.siteIds;

  const where: Record<string, unknown> = {
    orgId: user.orgId,
    deletedAt: null,
    siteId: siteId ? siteId : { in: siteIds },
  };
  if (from || to) where.date = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
  if (category) where.category = category;
  if (method) where.method = method;
  if (status && ["PENDING", "APPROVED", "REJECTED"].includes(status)) where.status = status;
  if (q) {
    where.OR = [
      { paidTo: { contains: q } },
      { description: { contains: q } },
      { reference: { contains: q } },
    ];
  }

  const [items, all] = await Promise.all([
    db.expense.findMany({
      where,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 300,
      include: { site: { select: { name: true } }, enteredBy: { select: { fullName: true } } },
    }),
    db.expense.findMany({ where, select: { amountPaisa: true, category: true, method: true, date: true } }),
  ]);

  // Summary from the same filtered set (brief Part 6)
  const byCategory = new Map<string, number>();
  const byMethod = new Map<string, number>();
  const byDay = new Map<string, number>();
  let grand = 0;
  for (const e of all) {
    grand += e.amountPaisa;
    byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + e.amountPaisa);
    byMethod.set(e.method, (byMethod.get(e.method) ?? 0) + e.amountPaisa);
    byDay.set(e.date, (byDay.get(e.date) ?? 0) + e.amountPaisa);
  }

  return json({
    items,
    summary: {
      grandTotalPaisa: grand,
      count: all.length,
      byCategory: [...byCategory.entries()].map(([k, v]) => ({ category: k, totalPaisa: v })).sort((a, b) => b.totalPaisa - a.totalPaisa),
      byMethod: [...byMethod.entries()].map(([k, v]) => ({ method: k, totalPaisa: v })),
      byDay: [...byDay.entries()].map(([k, v]) => ({ date: k, totalPaisa: v })).sort((a, b) => a.date.localeCompare(b.date)),
    },
  });
}

// POST /api/finance/expenses — create + balanced journal posting
export async function POST(req: NextRequest) {
  const guard = await requirePermission("expenses.write");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");

  const siteId = String(body.siteId ?? "");
  const date = String(body.date ?? "");
  const amountPaisa = Math.round(Number(body.amountPaisa ?? 0));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail("date must be yyyy-mm-dd");
  if (!Number.isFinite(amountPaisa) || amountPaisa <= 0) return fail("amount must be positive");
  const site = await db.site.findFirst({ where: { id: siteId, orgId: user.orgId } });
  if (!site) return fail("Site not found", 404);

  const clientUuid = body.clientUuid ? String(body.clientUuid) : null;
  if (clientUuid) {
    const existing = await db.expense.findUnique({ where: { clientUuid } });
    if (existing) {
      const incomingCmp = {
        amountPaisa,
        date,
        category: String(body.category ?? "Other Expenses").slice(0, 60),
      };
      if (payloadDiffers(incomingCmp, existing)) {
        // Divergent replay → durable conflict, surfaced to the user (Part 11)
        await recordConflict(db, {
          orgId: user.orgId,
          entityType: "Expense",
          clientUuid,
          serverId: existing.id,
          incoming: { ...incomingCmp, method: String(body.method ?? "CASH").toUpperCase().slice(0, 30), paidTo: String(body.paidTo ?? "").slice(0, 120), reference: String(body.reference ?? "").slice(0, 60) },
          existing: { date: existing.date, amountPaisa: existing.amountPaisa, category: existing.category, method: existing.method, paidTo: existing.paidTo, reference: existing.reference },
        });
        return json({ expense: existing, idempotent: true, conflict: true });
      }
      return json({ expense: existing, idempotent: true });
    }
  }

  const data = {
    orgId: user.orgId,
    siteId,
    date,
    method: String(body.method ?? "CASH").toUpperCase().slice(0, 30),
    paidTo: String(body.paidTo ?? "").slice(0, 120),
    category: String(body.category ?? "Other Expenses").slice(0, 60),
    description: String(body.description ?? "").slice(0, 500),
    amountPaisa,
    reference: String(body.reference ?? "").slice(0, 60),
    enteredById: user.id,
    status: user.isSupreme || user.rolePermissions.includes("expenses.approve") ? "APPROVED" : "PENDING",
    clientUuid,
  };

  const expense = await db.$transaction(async (tx) => {
    const created = await tx.expense.create({ data });
    // Books only carry approved spend — pending entries post on approval.
    if (created.status === "APPROVED") {
      await postExpenseJournal(tx, { ...created, accountId: body.accountId ? String(body.accountId) : null });
    }
    return created;
  });

  await audit({
    orgId: user.orgId, actorId: user.id, siteId,
    action: "expense.create", entityType: "Expense", entityId: expense.id,
    meta: { amountPaisa, category: expense.category },
  });

  return json({ expense }, 201);
}

// PATCH /api/finance/expenses?id=… — edit (versioned; approved needs approve perm)
export async function PATCH(req: NextRequest) {
  const guard = await requirePermission("expenses.write");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id required");
  const existing = await db.expense.findFirst({ where: { id, orgId: user.orgId, deletedAt: null } });
  if (!existing) return fail("Not found", 404);
  if (existing.status === "APPROVED" && !user.isSupreme && !user.rolePermissions.includes("expenses.approve")) {
    return fail("Approved expenses need approval permission to edit", 403);
  }

  await snapshotVersion({ entityType: "Expense", entityId: id, data: existing, actorId: user.id });

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");
  const amountPaisa = body.amountPaisa !== undefined ? Math.round(Number(body.amountPaisa)) : existing.amountPaisa;
  if (amountPaisa <= 0) return fail("amount must be positive");

  const data = {
    date: body.date !== undefined ? String(body.date) : existing.date,
    method: body.method !== undefined ? String(body.method).toUpperCase().slice(0, 30) : existing.method,
    paidTo: body.paidTo !== undefined ? String(body.paidTo).slice(0, 120) : existing.paidTo,
    category: body.category !== undefined ? String(body.category).slice(0, 60) : existing.category,
    description: body.description !== undefined ? String(body.description).slice(0, 500) : existing.description,
    amountPaisa,
    reference: body.reference !== undefined ? String(body.reference).slice(0, 60) : existing.reference,
  };

  await db.$transaction(async (tx) => {
    await voidJournalForRef(tx, "Expense", id);
    const updated = await tx.expense.update({ where: { id }, data });
    if (updated.status === "APPROVED") {
      await postExpenseJournal(tx, { ...updated, accountId: body.accountId ? String(body.accountId) : null });
    }
  });

  await audit({ orgId: user.orgId, actorId: user.id, action: "expense.update", entityType: "Expense", entityId: id });
  const updated = await db.expense.findUnique({ where: { id } });
  return json({ expense: updated });
}

// DELETE /api/finance/expenses?id=… — soft delete + void journal
export async function DELETE(req: NextRequest) {
  const guard = await requirePermission("expenses.write");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id required");
  const existing = await db.expense.findFirst({ where: { id, orgId: user.orgId, deletedAt: null } });
  if (!existing) return fail("Not found", 404);

  await snapshotVersion({ entityType: "Expense", entityId: id, data: existing, actorId: user.id });
  await db.$transaction(async (tx) => {
    await voidJournalForRef(tx, "Expense", id);
    await tx.expense.update({ where: { id }, data: { deletedAt: new Date() } });
  });

  await audit({ orgId: user.orgId, actorId: user.id, action: "expense.delete", entityType: "Expense", entityId: id, meta: { amountPaisa: existing.amountPaisa } });
  return json({ ok: true });
}
