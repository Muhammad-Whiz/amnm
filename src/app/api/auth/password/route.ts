import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { hashPassword, verifyPassword, isStrongPassword } from "@/lib/auth/password";
import { audit, fail, json, requireUser } from "@/lib/api-auth";
import { revokeAllSessions } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

// PUT /api/auth/password — change own password (requires current password)
export async function PUT(req: NextRequest) {
  const guard = await requireUser();
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");
  const current = String(body.currentPassword ?? "");
  const next = String(body.newPassword ?? "");

  const dbUser = await db.user.findUnique({ where: { id: user.id } });
  if (!dbUser) return fail("User not found", 404);

  if (!(await verifyPassword(current, dbUser.passwordHash))) {
    return fail("Current password is incorrect", 403);
  }
  if (!isStrongPassword(next)) {
    return fail("New password too weak (10+ chars, letter, number, symbol)");
  }
  if (await verifyPassword(next, dbUser.passwordHash)) {
    return fail("New password must differ from the current one");
  }

  await db.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(next), mustChangePwd: false },
  });

  // Security: after a password change, kill every other session
  await revokeAllSessions(user.id, user.sessionDbId);
  await audit({
    orgId: user.orgId,
    actorId: user.id,
    action: "auth.password_changed",
    entityType: "User",
    entityId: user.id,
  });

  return json({ ok: true });
}
