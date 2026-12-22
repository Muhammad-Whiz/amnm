import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { fail, json, requirePermission } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

// GET /api/audit?from&to&action&actorId — audit trail viewer (audit.view)
export async function GET(req: NextRequest) {
  const guard = await requirePermission("audit.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const sp = req.nextUrl.searchParams;
  const action = sp.get("action");
  const actorId = sp.get("actorId");

  const logs = await db.auditLog.findMany({
    where: {
      orgId: user.orgId,
      ...(action ? { action } : {}),
      ...(actorId ? { actorId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { actor: { select: { fullName: true, username: true } } },
  });

  return json({
    items: logs.map((l) => ({
      id: l.id,
      action: l.action,
      entityType: l.entityType,
      entityId: l.entityId,
      actor: l.actor?.fullName ?? "System",
      meta: l.meta,
      createdAt: l.createdAt,
    })),
  });
}

// GET version history for a record: /api/audit?versions=1&entityType=Expense&entityId=…
export async function POST(req: NextRequest) {
  const guard = await requirePermission("history.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const body = await req.json().catch(() => null);
  if (!body?.entityType || !body?.entityId) return fail("entityType and entityId required");

  const versions = await db.recordVersion.findMany({
    where: { entityType: String(body.entityType), entityId: String(body.entityId) },
    orderBy: { version: "desc" },
    take: 30,
    include: { actor: { select: { fullName: true } } },
  });

  return json({
    versions: versions.map((v) => ({
      id: v.id,
      version: v.version,
      actor: v.actor?.fullName ?? "System",
      data: v.data,
      createdAt: v.createdAt,
    })),
  });
}
