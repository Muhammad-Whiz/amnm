import { getSessionUser, clearSessionCookie, revokeSession } from "@/lib/auth/session";
import { audit, json } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

// POST /api/auth/logout — revoke current session + clear cookie
export async function POST() {
  const user = await getSessionUser();
  if (user) {
    await revokeSession(user.sessionDbId, user.id);
    await audit({
      orgId: user.orgId,
      actorId: user.id,
      action: "auth.logout",
      entityType: "User",
      entityId: user.id,
    });
  }
  await clearSessionCookie();
  return json({ ok: true });
}
