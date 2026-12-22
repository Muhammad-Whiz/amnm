import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requirePermission, snapshotVersion } from "@/lib/api-auth";
import { postIncomeJournal, voidJournalForRef } from "@/lib/accounting";
import { payloadDiffers, recordConflict } from "@/lib/sync-conflicts";

export const dynamic = "force-dynamic";

// GET /api/finance/income
export async function GET(req: NextRequest) {
  const guard = await requirePermission("accounting.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const sp = req.nextUrl.searchParams;
  const siteId = sp.get("siteId");
  const from = sp.get("from");
  const to = sp.get("to");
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
  if (q) where.OR = [{ customerName: { contains: q } }, { description: { contains: q } }, { reference: { contains: q } }];

  const [items, all] = await Promise.all([
    db.income.findMany({
      where,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 300,
      include: { site: { select: { name: true } } },
    }),
    db.income.findMany({ where, select: { amountPaisa: true, date: true } }),
  ]);

  const byDay = new Map<string, number>();
  let total = 0;
  for (const i of all) {
    total += i.amountPaisa;
    byDay.set(i.date, (byDay.get(i.date) ?? 0) + i.amountPaisa);
  }

  return json({
    items,
    summary: {
      totalPaisa: total,
      count: all.length,
      byDay: [...byDay.entries()].map(([k, v]) => ({ date: k, totalPaisa: v })).sort((a, b) => a.date.localeCompare(b.date)),
    },
  });
}

// POST /api/finance/income
export async function POST(req: NextRequest) {
  const guard = await requirePermission("accounting.manage");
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
    const existing = await db.income.findUnique({ where: { clientUuid } });
    if (existing) {
      const incomingCmp = { amountPaisa, date, category: undefined };
      if (payloadDiffers(incomingCmp, existing)) {
        await recordConflict(db, {
          orgId: user.orgId,
          entityType: "Income",
          clientUuid,
          serverId: existing.id,
          incoming: { date, amountPaisa, method: String(body.method ?? "CASH").toUpperCase().slice(0, 30), customerName: String(body.customerName ?? "").slice(0, 120), description: String(body.description ?? "").slice(0, 500), reference: String(body.reference ?? "").slice(0, 60) },
          existing: { date: existing.date, amountPaisa: existing.amountPaisa, method: existing.method, customerName: existing.customerName, description: existing.description, reference: existing.reference },
        });
        return json({ income: existing, idempotent: true, conflict: true });
      }
      return json({ income: existing, idempotent: true });
    }
  }

  const income = await db.$transaction(async (tx) => {
    const created = await tx.income.create({
      data: {
        orgId: user.orgId,
        siteId,
        date,
        customerId: body.customerId ? String(body.customerId) : null,
        customerName: String(body.customerName ?? "").slice(0, 120),
        method: String(body.method ?? "CASH").toUpperCase().slice(0, 30),
        description: String(body.description ?? "").slice(0, 500),
        amountPaisa,
        reference: String(body.reference ?? "").slice(0, 60),
        enteredById: user.id,
        clientUuid,
      },
    });
    await postIncomeJournal(tx, { ...created, accountId: body.accountId ? String(body.accountId) : null });
    return created;
  });

  await audit({ orgId: user.orgId, actorId: user.id, siteId, action: "income.create", entityType: "Income", entityId: income.id, meta: { amountPaisa } });
  return json({ income }, 201);
}

// PATCH /api/finance/income?id=…
export async function PATCH(req: NextRequest) {
  const guard = await requirePermission("accounting.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id required");
  const existing = await db.income.findFirst({ where: { id, orgId: user.orgId, deletedAt: null } });
  if (!existing) return fail("Not found", 404);

  await snapshotVersion({ entityType: "Income", entityId: id, data: existing, actorId: user.id });
  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");
  const amountPaisa = body.amountPaisa !== undefined ? Math.round(Number(body.amountPaisa)) : existing.amountPaisa;
  if (amountPaisa <= 0) return fail("amount must be positive");

  const data = {
    date: body.date !== undefined ? String(body.date) : existing.date,
    customerName: body.customerName !== undefined ? String(body.customerName).slice(0, 120) : existing.customerName,
    method: body.method !== undefined ? String(body.method).toUpperCase().slice(0, 30) : existing.method,
    description: body.description !== undefined ? String(body.description).slice(0, 500) : existing.description,
    amountPaisa,
    reference: body.reference !== undefined ? String(body.reference).slice(0, 60) : existing.reference,
  };

  await db.$transaction(async (tx) => {
    await voidJournalForRef(tx, "Income", id);
    const updated = await tx.income.update({ where: { id }, data });
    await postIncomeJournal(tx, { ...updated, accountId: body.accountId ? String(body.accountId) : null });
  });

  await audit({ orgId: user.orgId, actorId: user.id, action: "income.update", entityType: "Income", entityId: id });
  return json({ income: await db.income.findUnique({ where: { id } }) });
}

// DELETE /api/finance/income?id=…
export async function DELETE(req: NextRequest) {
  const guard = await requirePermission("accounting.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id required");
  const existing = await db.income.findFirst({ where: { id, orgId: user.orgId, deletedAt: null } });
  if (!existing) return fail("Not found", 404);

  await snapshotVersion({ entityType: "Income", entityId: id, data: existing, actorId: user.id });
  await db.$transaction(async (tx) => {
    await voidJournalForRef(tx, "Income", id);
    await tx.income.update({ where: { id }, data: { deletedAt: new Date() } });
  });
  await audit({ orgId: user.orgId, actorId: user.id, action: "income.delete", entityType: "Income", entityId: id });
  return json({ ok: true });
}
