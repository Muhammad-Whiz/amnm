import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requirePermission } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

// GET /api/ops/sites — sites visible to the current user
export async function GET() {
  const guard = await requirePermission("dashboard.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const where = user.isSupreme
    ? { orgId: user.orgId }
    : { orgId: user.orgId, id: { in: user.siteIds } };

  const sites = await db.site.findMany({
    where,
    orderBy: { createdAt: "asc" },
    include: {
      _count: { select: { machines: true, trucks: true, operators: true, drivers: true } },
    },
  });

  return json({
    sites: sites.map((s) => ({
      id: s.id,
      name: s.name,
      location: s.location,
      status: s.status,
      isDefault: s.isDefault,
      counts: {
        machines: s._count.machines,
        trucks: s._count.trucks,
        operators: s._count.operators,
        drivers: s._count.drivers,
      },
    })),
  });
}

// POST /api/ops/sites (settings.manage) — create a mining site
export async function POST(req: NextRequest) {
  const guard = await requirePermission("settings.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");
  const name = String(body.name ?? "").trim();
  const location = body.location ? String(body.location).trim() : null;
  if (name.length < 2 || name.length > 80) return fail("Site name must be 2-80 characters");

  const site = await db.site.create({ data: { orgId: user.orgId, name, location } });
  await audit({
    orgId: user.orgId, actorId: user.id, siteId: site.id,
    action: "site.create", entityType: "Site", entityId: site.id, meta: { name },
  });
  return json({ site }, 201);
}

// PATCH /api/ops/sites?id=… (settings.manage) — rename / relocate / archive / restore
export async function PATCH(req: NextRequest) {
  const guard = await requirePermission("settings.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id required");
  const site = await db.site.findFirst({ where: { id, orgId: user.orgId } });
  if (!site) return fail("Site not found", 404);

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");

  const data: Record<string, unknown> = {};
  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (name.length < 2 || name.length > 80) return fail("Site name must be 2-80 characters");
    data.name = name;
  }
  if (body.location !== undefined) data.location = String(body.location ?? "").trim() || null;
  if (body.status !== undefined) {
    const status = String(body.status);
    if (!["ACTIVE", "ARCHIVED"].includes(status)) return fail("Invalid status");
    data.status = status;
    data.archivedAt = status === "ARCHIVED" ? new Date() : null;
  }
  if (body.isDefault === true) {
    await db.site.updateMany({ where: { orgId: user.orgId }, data: { isDefault: false } });
    data.isDefault = true;
  }

  const updated = await db.site.update({ where: { id }, data });
  await audit({
    orgId: user.orgId, actorId: user.id, siteId: id,
    action: "site.update", entityType: "Site", entityId: id, meta: data,
  });
  return json({ site: updated });
}
