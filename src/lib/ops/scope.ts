// ─── Site scope resolution — the isolation boundary for every ops query ──────
// Every ops query must filter by orgId = user.orgId AND
// siteId ∈ (user.isSupreme ? all org sites : user.siteIds). Never mix sites.

import { db } from "@/lib/db";
import type { AuthedUser } from "@/lib/auth/session";

/** All site ids the user is allowed to see for their org. */
export async function allowedSiteIds(user: AuthedUser): Promise<string[]> {
  if (user.isSupreme) {
    const sites = await db.site.findMany({
      where: { orgId: user.orgId },
      select: { id: true },
    });
    return sites.map((s) => s.id);
  }
  return user.siteIds;
}

export interface Scope {
  /** List of allowed site ids. Empty list = user sees nothing. */
  siteIds: string[];
}

/**
 * Resolve scope; optionally narrowed to one requested site.
 * Returns null when the requested siteId is outside the user's scope.
 */
export async function resolveScope(
  user: AuthedUser,
  siteId?: string | null
): Promise<Scope | null> {
  const ids = await allowedSiteIds(user);
  if (!siteId) return { siteIds: ids };
  return ids.includes(siteId) ? { siteIds: [siteId] } : null;
}

/** Prisma `where` fragment restricting a model's siteId column to the scope. */
export function siteWhere(scope: Scope): { siteId: { in: string[] } } {
  return { siteId: { in: scope.siteIds } };
}
