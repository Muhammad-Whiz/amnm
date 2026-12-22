import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requirePermission, snapshotVersion } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

const KINDS = ["machines", "operators", "drivers", "trucks"] as const;
type Kind = (typeof KINDS)[number];

function isKind(v: string): v is Kind {
  return (KINDS as readonly string[]).includes(v);
}

// GET /api/ops/registry/[kind]?siteId=… — list active registry entries
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ kind: string }> }
) {
  const guard = await requirePermission("sheets.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;
  const { kind } = await params;
  if (!isKind(kind)) return fail("Unknown registry kind", 404);

  const siteId = req.nextUrl.searchParams.get("siteId");
  if (!siteId) return fail("siteId required");

  const site = await db.site.findFirst({ where: { id: siteId, orgId: user.orgId } });
  if (!site) return fail("Site not found", 404);
  if (!user.isSupreme && !user.siteIds.includes(siteId)) return fail("Site not assigned to you", 403);

  const where = { siteId, deletedAt: null };
  if (kind === "machines") {
    return json({ items: await db.machine.findMany({ where, orderBy: { createdAt: "asc" } }) });
  }
  if (kind === "operators") {
    return json({ items: await db.operator.findMany({ where, orderBy: { createdAt: "asc" } }) });
  }
  if (kind === "drivers") {
    return json({ items: await db.driver.findMany({ where, orderBy: { createdAt: "asc" } }) });
  }
  return json({
    items: await db.truck.findMany({
      where,
      orderBy: { createdAt: "asc" },
      include: { driver: { select: { id: true, name: true } } },
    }),
  });
}

// POST /api/ops/registry/[kind] (equipment.manage)
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ kind: string }> }
) {
  const guard = await requirePermission("equipment.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;
  const { kind } = await params;
  if (!isKind(kind)) return fail("Unknown registry kind", 404);

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");
  const siteId = String(body.siteId ?? "");
  const site = await db.site.findFirst({ where: { id: siteId, orgId: user.orgId } });
  if (!site) return fail("Site not found", 404);

  if (kind === "machines") {
    const code = String(body.code ?? "").trim();
    if (!code) return fail("Machine code required");
    const item = await db.machine.create({
      data: {
        siteId, code,
        name: String(body.name ?? "").trim(),
        kind: ["EXCAVATOR", "LOADER", "DRILL", "OTHER"].includes(String(body.kind))
          ? String(body.kind) : "EXCAVATOR",
        notes: String(body.notes ?? "").trim(),
      },
    });
    await audit({ orgId: user.orgId, actorId: user.id, siteId, action: "machine.create", entityType: "Machine", entityId: item.id, meta: { code } });
    return json({ item }, 201);
  }
  if (kind === "operators") {
    const name = String(body.name ?? "").trim();
    if (!name) return fail("Operator name required");
    const item = await db.operator.create({ data: { siteId, name, phone: String(body.phone ?? "").trim() } });
    await audit({ orgId: user.orgId, actorId: user.id, siteId, action: "operator.create", entityType: "Operator", entityId: item.id, meta: { name } });
    return json({ item }, 201);
  }
  if (kind === "drivers") {
    const name = String(body.name ?? "").trim();
    if (!name) return fail("Driver name required");
    const item = await db.driver.create({ data: { siteId, name, phone: String(body.phone ?? "").trim() } });
    await audit({ orgId: user.orgId, actorId: user.id, siteId, action: "driver.create", entityType: "Driver", entityId: item.id, meta: { name } });
    return json({ item }, 201);
  }
  // trucks
  const number = String(body.number ?? "").trim();
  if (!number) return fail("Truck number required");
  const item = await db.truck.create({
    data: {
      siteId, number,
      capacityTons: body.capacityTons != null && Number(body.capacityTons) > 0 ? Math.round(Number(body.capacityTons)) : null,
      driverId: body.driverId ? String(body.driverId) : null,
    },
  });
  await audit({ orgId: user.orgId, actorId: user.id, siteId, action: "truck.create", entityType: "Truck", entityId: item.id, meta: { number } });
  return json({ item }, 201);
}

// PATCH /api/ops/registry/[kind]?id=… — edit or restore
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ kind: string }> }
) {
  const guard = await requirePermission("equipment.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;
  const { kind } = await params;
  if (!isKind(kind)) return fail("Unknown registry kind", 404);

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id required");

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");

  const before = await findItem(kind, id);
  if (!before) return fail("Not found", 404);
  const ownSite = await db.site.findFirst({ where: { id: before.siteId, orgId: user.orgId } });
  if (!ownSite) return fail("Not found", 404);

  const data: Record<string, unknown> = {};
  if (kind === "machines") {
    if (body.code !== undefined) data.code = String(body.code).trim();
    if (body.name !== undefined) data.name = String(body.name).trim();
    if (body.kind !== undefined) data.kind = String(body.kind);
    if (body.status !== undefined && ["ACTIVE", "MAINTENANCE", "RETIRED"].includes(String(body.status))) data.status = String(body.status);
    if (body.notes !== undefined) data.notes = String(body.notes).trim();
  } else if (kind === "operators" || kind === "drivers") {
    if (body.name !== undefined) data.name = String(body.name).trim();
    if (body.phone !== undefined) data.phone = String(body.phone).trim();
    if (body.active !== undefined) data.active = Boolean(body.active);
  } else {
    if (body.number !== undefined) data.number = String(body.number).trim();
    if (body.capacityTons !== undefined) data.capacityTons = Number(body.capacityTons) > 0 ? Math.round(Number(body.capacityTons)) : null;
    if (body.driverId !== undefined) data.driverId = body.driverId ? String(body.driverId) : null;
    if (body.status !== undefined && ["ACTIVE", "RETIRED"].includes(String(body.status))) data.status = String(body.status);
  }
  if (body.restore === true) data.deletedAt = null;

  const after = await updateItem(kind, id, data);
  await audit({ orgId: user.orgId, actorId: user.id, action: `${kind}.update`, entityType: kind, entityId: id, meta: data });
  return json({ item: after });
}

// DELETE /api/ops/registry/[kind]?id=… — soft delete
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ kind: string }> }
) {
  const guard = await requirePermission("equipment.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;
  const { kind } = await params;
  if (!isKind(kind)) return fail("Unknown registry kind", 404);

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id required");

  const item = await findItem(kind, id);
  if (!item) return fail("Not found", 404);
  const ownSite = await db.site.findFirst({ where: { id: item.siteId, orgId: user.orgId } });
  if (!ownSite) return fail("Not found", 404);

  await snapshotVersion({ entityType: kind, entityId: id, data: item, actorId: user.id });
  await updateItem(kind, id, { deletedAt: new Date() });
  await audit({ orgId: user.orgId, actorId: user.id, action: `${kind}.delete`, entityType: kind, entityId: id });
  return json({ ok: true });
}

async function findItem(kind: Kind, id: string) {
  if (kind === "machines") return db.machine.findUnique({ where: { id } });
  if (kind === "operators") return db.operator.findUnique({ where: { id } });
  if (kind === "drivers") return db.driver.findUnique({ where: { id } });
  return db.truck.findUnique({ where: { id } });
}

async function updateItem(kind: Kind, id: string, data: Record<string, unknown>) {
  if (kind === "machines") return db.machine.update({ where: { id }, data: data as never });
  if (kind === "operators") return db.operator.update({ where: { id }, data: data as never });
  if (kind === "drivers") return db.driver.update({ where: { id }, data: data as never });
  return db.truck.update({ where: { id }, data: data as never });
}
