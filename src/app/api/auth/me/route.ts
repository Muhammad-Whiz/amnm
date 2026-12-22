import { getSessionUser, touchSession } from "@/lib/auth/session";
import { json } from "@/lib/api-auth";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

// GET /api/auth/me — session probe with permissions (single source of truth)
export async function GET() {
  const user = await getSessionUser();
  if (!user) return json({ authenticated: false });

  void touchSession(user.sessionDbId).catch(() => undefined);

  const org = await db.organization.findFirst();
  const sites = await db.site.findMany({
    where: user.isSupreme ? { orgId: user.orgId } : { id: { in: user.siteIds } },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, status: true, isDefault: true },
  });

  return json({
    authenticated: true,
    user: {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      position: user.position,
      isSupreme: user.isSupreme,
      rolePermissions: user.rolePermissions,
      overrides: user.overrides,
      siteIds: user.siteIds,
    },
    org: org ? { id: org.id, name: org.name, shortName: org.shortName, currency: org.currency } : null,
    sites,
  });
}
