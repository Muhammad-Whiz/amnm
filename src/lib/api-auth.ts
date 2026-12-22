// ─── API guards — every privileged route goes through these (brief Part 3) ───
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, type AuthedUser } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { db } from "@/lib/db";

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export function fail(message: string, status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

export async function requireUser(): Promise<
  { user: AuthedUser } | { response: NextResponse }
> {
  const user = await getSessionUser();
  if (!user) return { response: fail("Authentication required", 401) };
  return { user };
}

export async function requirePermission(
  perm: string
): Promise<{ user: AuthedUser } | { response: NextResponse }> {
  const user = await getSessionUser();
  if (!user) return { response: fail("Authentication required", 401) };
  if (!hasPermission(user, perm)) {
    return { response: fail(`Permission denied: ${perm}`, 403) };
  }
  return { user };
}

export async function requireSupreme(): Promise<
  { user: AuthedUser } | { response: NextResponse }
> {
  const user = await getSessionUser();
  if (!user) return { response: fail("Authentication required", 401) };
  if (!user.isSupreme) {
    return { response: fail("Supreme owner authority required", 403) };
  }
  return { user };
}

export function clientIp(req: NextRequest): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "local"
  );
}

export function clientDevice(req: NextRequest): string {
  return req.headers.get("user-agent") ?? "Unknown device";
}

// ─── Audit trail (brief Part 10) ─────────────────────────────────────────────
export async function audit(opts: {
  orgId: string;
  actorId?: string | null;
  siteId?: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  meta?: Record<string, unknown>;
}) {
  try {
    await db.auditLog.create({
      data: {
        orgId: opts.orgId,
        actorId: opts.actorId ?? null,
        siteId: opts.siteId ?? null,
        action: opts.action,
        entityType: opts.entityType ?? null,
        entityId: opts.entityId ?? null,
        meta: JSON.stringify(opts.meta ?? {}),
      },
    });
  } catch {
    // Audit must never break the request path
  }
}

// ─── Record version snapshot before mutation (brief Part 10) ─────────────────
export async function snapshotVersion(opts: {
  entityType: string;
  entityId: string;
  data: unknown;
  actorId?: string | null;
}) {
  try {
    const last = await db.recordVersion.findFirst({
      where: { entityType: opts.entityType, entityId: opts.entityId },
      orderBy: { version: "desc" },
    });
    await db.recordVersion.create({
      data: {
        entityType: opts.entityType,
        entityId: opts.entityId,
        version: (last?.version ?? 0) + 1,
        data: JSON.stringify(opts.data),
        actorId: opts.actorId ?? null,
      },
    });
  } catch {
    // never break request path
  }
}
