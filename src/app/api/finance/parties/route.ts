import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requirePermission } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

function outstanding(amountPaisa: number, paidPaisa: number) {
  return Math.max(0, amountPaisa - paidPaisa);
}

// ─── Suppliers & Customers (unified: ?kind=suppliers|customers) ──────────────
export async function GET(req: NextRequest) {
  const kind = req.nextUrl.searchParams.get("kind") ?? "suppliers";
  const guard =
    kind === "customers"
      ? await requirePermission("customers.manage")
      : await requirePermission("suppliers.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  if (kind === "customers") {
    const customers = await db.customer.findMany({
      where: { orgId: user.orgId, deletedAt: null },
      orderBy: { name: "asc" },
      include: { invoices: { where: { kind: "RECEIVABLE", deletedAt: null } } },
    });
    return json({
      items: customers.map((c) => ({
        ...c,
        invoices: undefined,
        outstandingPaisa: c.invoices.reduce((sum, i) => sum + outstanding(i.amountPaisa, i.paidPaisa), 0),
        invoiceCount: c.invoices.length,
      })),
    });
  }

  const suppliers = await db.supplier.findMany({
    where: { orgId: user.orgId, deletedAt: null },
    orderBy: { name: "asc" },
    include: { invoices: { where: { kind: "PAYABLE", deletedAt: null } } },
  });
  return json({
    items: suppliers.map((s) => ({
      ...s,
      invoices: undefined,
      outstandingPaisa: s.invoices.reduce((sum, i) => sum + outstanding(i.amountPaisa, i.paidPaisa), 0),
      invoiceCount: s.invoices.length,
    })),
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");
  const isCustomer = String(body.kind ?? "supplier") === "customer";
  const guard = isCustomer
    ? await requirePermission("customers.manage")
    : await requirePermission("suppliers.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const name = String(body.name ?? "").trim();
  if (name.length < 2) return fail("Name required (2+ chars)");

  const common = {
    orgId: user.orgId,
    name,
    contact: String(body.contact ?? "").slice(0, 120),
    phone: String(body.phone ?? "").slice(0, 40),
    email: String(body.email ?? "").slice(0, 120),
    notes: String(body.notes ?? "").slice(0, 500),
  };
  const siteId = body.siteId ? String(body.siteId) : null;

  const item = isCustomer
    ? await db.customer.create({ data: { ...common, siteId } })
    : await db.supplier.create({ data: { ...common, address: String(body.address ?? "").slice(0, 200), siteId } });

  await audit({
    orgId: user.orgId, actorId: user.id,
    action: isCustomer ? "customer.create" : "supplier.create",
    entityType: isCustomer ? "Customer" : "Supplier", entityId: item.id,
  });
  return json({ item }, 201);
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body || !body.id) return fail("id required");
  const isCustomer = String(body.kind ?? "supplier") === "customer";
  const guard = isCustomer
    ? await requirePermission("customers.manage")
    : await requirePermission("suppliers.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const id = String(body.id);
  const existing = isCustomer
    ? await db.customer.findFirst({ where: { id, orgId: user.orgId, deletedAt: null } })
    : await db.supplier.findFirst({ where: { id, orgId: user.orgId, deletedAt: null } });
  if (!existing) return fail("Not found", 404);

  const data: Record<string, unknown> = {};
  for (const k of ["name", "contact", "phone", "email", "notes"]) {
    if (body[k] !== undefined) data[k] = String(body[k] ?? "").slice(0, 200);
  }
  if (!isCustomer && body.address !== undefined) data.address = String(body.address).slice(0, 200);

  if (isCustomer) await db.customer.update({ where: { id }, data: data as never });
  else await db.supplier.update({ where: { id }, data: data as never });

  await audit({
    orgId: user.orgId, actorId: user.id,
    action: isCustomer ? "customer.update" : "supplier.update",
    entityType: isCustomer ? "Customer" : "Supplier", entityId: id,
  });
  return json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const isCustomer = (req.nextUrl.searchParams.get("kind") ?? "suppliers") === "customers";
  const guard = isCustomer
    ? await requirePermission("customers.manage")
    : await requirePermission("suppliers.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id required");

  const existing = isCustomer
    ? await db.customer.findFirst({ where: { id, orgId: user.orgId } })
    : await db.supplier.findFirst({ where: { id, orgId: user.orgId } });
  if (!existing) return fail("Not found", 404);

  if (isCustomer) await db.customer.update({ where: { id }, data: { deletedAt: new Date() } });
  else await db.supplier.update({ where: { id }, data: { deletedAt: new Date() } });

  await audit({
    orgId: user.orgId, actorId: user.id,
    action: isCustomer ? "customer.delete" : "supplier.delete",
    entityType: isCustomer ? "Customer" : "Supplier", entityId: id,
  });
  return json({ ok: true });
}
