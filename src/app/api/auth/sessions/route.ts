import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requireUser } from "@/lib/api-auth";
import { revokeAllSessions, revokeSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

// GET /api/auth/sessions — list active sessions of current user
export async function GET() {
  const guard = await requireUser();
  if ("response" in guard) return guard.response;

  const sessions = await db.session.findMany({
    where: { userId: guard.user.id, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { lastSeenAt: "desc" },
    select: {
      id: true,
      device: true,
      ip: true,
      createdAt: true,
      lastSeenAt: true,
      expiresAt: true,
    },
  });

  return json({ sessions, currentId: guard.user.sessionDbId });
}

// DELETE /api/auth/sessions — ?id=… revoke one, or ?all=1 revoke others
export async function DELETE(req: NextRequest) {
  const guard = await requireUser();
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const id = req.nextUrl.searchParams.get("id");
  const all = req.nextUrl.searchParams.get("all");

  if (all) {
    await revokeAllSessions(user.id, user.sessionDbId);
  } else if (id) {
    if (id === user.sessionDbId) return fail("Use logout for the current session");
    await revokeSession(id, user.id);
  } else {
    return fail("Provide ?id= or ?all=1");
  }

  await audit({
    orgId: user.orgId,
    actorId: user.id,
    action: all ? "auth.sessions_revoked_all" : "auth.session_revoked",
    entityType: "User",
    entityId: user.id,
    meta: { target: id ?? "all" },
  });

  return json({ ok: true });
}
