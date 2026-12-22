import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requirePermission, requireSupreme } from "@/lib/api-auth";
import { hashPassword, isStrongPassword } from "@/lib/auth/password";
import { ROLE_PRESETS } from "@/lib/auth/permissions";
import { revokeAllSessions } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

// GET /api/users — employee directory (users.manage) OR own profile
export async function GET() {
  const guard = await requirePermission("users.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const users = await db.user.findMany({
    where: { orgId: user.orgId, deletedAt: null },
    orderBy: [{ isSupreme: "desc" }, { fullName: "asc" }],
    include: {
      role: { select: { id: true, name: true, permissions: true } },
      assignments: { include: { site: { select: { id: true, name: true } } } },
      _count: { select: { sessions: { where: { revokedAt: null } } } },
    },
  });

  return json({
    users: users.map((u) => ({
      id: u.id,
      username: u.username,
      fullName: u.fullName,
      email: u.email,
      phone: u.phone,
      position: u.position,
      isSupreme: u.isSupreme,
      status: u.status,
      twoFactorEnabled: u.twoFactorEnabled,
      createdAt: u.createdAt,
      lastLoginAt: u.lastLoginAt,
      role: u.role,
      sites: u.assignments.map((a) => a.site),
      activeSessions: u._count.sessions,
    })),
    roles: Object.entries(ROLE_PRESETS).map(([key, p]) => ({
      key,
      label: p.label,
      description: p.description,
      permissions: p.permissions,
    })),
  });
}

// POST /api/users (users.manage) — create employee account
export async function POST(req: NextRequest) {
  const guard = await requirePermission("users.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");

  const username = String(body.username ?? "").trim().toLowerCase();
  const fullName = String(body.fullName ?? "").trim();
  const password = String(body.password ?? "");
  const roleKey = String(body.roleKey ?? "");

  if (!/^[a-z0-9_.-]{3,30}$/.test(username)) return fail("Username must be 3-30 chars (a-z, 0-9, . _ -)");
  if (fullName.length < 2) return fail("Full name required");
  if (!isStrongPassword(password)) return fail("Password too weak (10+ chars, letter, number, symbol)");
  if (!ROLE_PRESETS[roleKey]) return fail("Unknown role");

  const existing = await db.user.findUnique({ where: { username } });
  if (existing) return fail("Username already taken", 409);

  const role = await db.role.findUnique({ where: { id: String(roleKey) } }).catch(() => null);
  let roleId: string;
  if (role && role.orgId === user.orgId) {
    roleId = role.id;
  } else {
    // roleKey may be a preset key — resolve or create the system role in this org
    const preset = ROLE_PRESETS[roleKey];
    const orgRole = await db.role.findFirst({ where: { orgId: user.orgId, name: roleKey } });
    roleId =
      orgRole?.id ??
      (
        await db.role.create({
          data: {
            orgId: user.orgId,
            name: roleKey,
            description: preset.description,
            permissions: JSON.stringify(preset.permissions),
            isSystem: true,
          },
        })
      ).id;
  }

  // Supreme creation is reserved for the bootstrap only
  const created = await db.user.create({
    data: {
      orgId: user.orgId,
      username,
      fullName,
      email: body.email ? String(body.email).trim() : null,
      phone: body.phone ? String(body.phone).trim() : null,
      position: String(body.position ?? "").slice(0, 80),
      passwordHash: await hashPassword(password),
      mustChangePwd: true,
      isSupreme: false, // never via this endpoint (privilege escalation guard)
      roleId,
    },
  });

  const siteIds: string[] = Array.isArray(body.siteIds) ? body.siteIds.map(String) : [];
  if (siteIds.length) {
    const valid = await db.site.findMany({ where: { id: { in: siteIds }, orgId: user.orgId } });
    await db.siteAssignment.createMany({
      data: valid.map((s) => ({ userId: created.id, siteId: s.id })),
    });
  }

  await audit({
    orgId: user.orgId, actorId: user.id,
    action: "user.create", entityType: "User", entityId: created.id,
    meta: { username, roleKey, sites: siteIds.length },
  });

  return json({ user: { id: created.id, username: created.username } }, 201);
}

// PATCH /api/users?id=… — suspend/reactivate, change role, sites, position, reset password
export async function PATCH(req: NextRequest) {
  const guard = await requirePermission("users.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id required");
  const target = await db.user.findFirst({ where: { id, orgId: user.orgId, deletedAt: null } });
  if (!target) return fail("Not found", 404);

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");

  // ── SUPREME OWNER PROTECTION (brief Part 3) ──
  if (target.isSupreme) {
    const forbidden =
      body.status !== undefined ||
      body.roleKey !== undefined ||
      body.password !== undefined ||
      body.isSupreme !== undefined ||
      body.delete === true;
    if (forbidden && !user.isSupreme) {
      return fail("The supreme owner account cannot be modified by others", 403);
    }
    if (user.isSupreme && (body.isSupreme === false || body.delete === true || body.status === "SUSPENDED")) {
      return fail("The supreme owner cannot be demoted, suspended or deleted", 403);
    }
  }
  if (body.isSupreme !== undefined && !user.isSupreme) {
    return fail("Only the supreme owner can change privileges", 403);
  }

  const data: Record<string, unknown> = {};
  if (body.status !== undefined && ["ACTIVE", "SUSPENDED"].includes(String(body.status))) {
    data.status = String(body.status);
  }
  if (body.position !== undefined) data.position = String(body.position).slice(0, 80);
  if (body.fullName !== undefined) data.fullName = String(body.fullName).slice(0, 120);
  if (body.email !== undefined) data.email = String(body.email).slice(0, 120) || null;
  if (body.phone !== undefined) data.phone = String(body.phone).slice(0, 40) || null;
  if (body.password !== undefined) {
    if (!isStrongPassword(String(body.password))) return fail("Password too weak");
    data.passwordHash = await hashPassword(String(body.password));
    data.mustChangePwd = true;
  }
  if (body.roleKey !== undefined) {
    const preset = ROLE_PRESETS[String(body.roleKey)];
    const orgRole = await db.role.findFirst({ where: { orgId: user.orgId, name: String(body.roleKey) } });
    if (!preset && !orgRole) return fail("Unknown role");
    data.roleId =
      orgRole?.id ??
      (
        await db.role.create({
          data: {
            orgId: user.orgId,
            name: String(body.roleKey),
            description: preset!.description,
            permissions: JSON.stringify(preset!.permissions),
            isSystem: true,
          },
        })
      ).id;
  }

  const updated = await db.user.update({ where: { id }, data: data as never });

  if (Array.isArray(body.siteIds)) {
    await db.siteAssignment.deleteMany({ where: { userId: id } });
    const valid = await db.site.findMany({
      where: { id: { in: body.siteIds.map(String) }, orgId: user.orgId },
    });
    if (valid.length) {
      await db.siteAssignment.createMany({ data: valid.map((s) => ({ userId: id, siteId: s.id })) });
    }
  }

  // Suspension / password reset → kill sessions
  if (data.status === "SUSPENDED" || data.passwordHash) {
    await revokeAllSessions(id);
  }

  await audit({
    orgId: user.orgId, actorId: user.id,
    action: "user.update", entityType: "User", entityId: id,
    meta: { fields: Object.keys(data), sitesChanged: Array.isArray(body.siteIds) },
  });
  return json({ ok: true, user: { id: updated.id, status: updated.status } });
}

// DELETE /api/users?id=… — soft delete (never the supreme owner)
export async function DELETE(req: NextRequest) {
  const guard = await requireSupreme();
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id required");
  const target = await db.user.findFirst({ where: { id, orgId: user.orgId, deletedAt: null } });
  if (!target) return fail("Not found", 404);
  if (target.isSupreme) return fail("The supreme owner account cannot be deleted", 403);
  if (id === user.id) return fail("You cannot delete your own account", 400);

  await db.user.update({ where: { id }, data: { deletedAt: new Date(), status: "SUSPENDED" } });
  await revokeAllSessions(id);
  await audit({
    orgId: user.orgId, actorId: user.id,
    action: "user.delete", entityType: "User", entityId: id, meta: { username: target.username },
  });
  return json({ ok: true });
}
