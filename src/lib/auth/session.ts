// ─── AM&M sessions — opaque token, sha256 at rest, httpOnly cookie ───────────
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { db } from "@/lib/db";

export const SESSION_COOKIE = "amnm_session";
const SESSION_TTL_DAYS = 30;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(
  userId: string,
  device: string,
  ip: string
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86400_000);
  await db.session.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      device: device.slice(0, 180),
      ip: ip.slice(0, 60),
      expiresAt,
    },
  });
  return { token, expiresAt };
}

export async function setSessionCookie(token: string, expiresAt: Date) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}

export interface AuthedUser {
  id: string;
  orgId: string;
  username: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  position: string;
  isSupreme: boolean;
  status: string;
  roleId: string | null;
  rolePermissions: string[];
  overrides: { permKey: string; effect: string }[];
  sessionDbId: string;
  siteIds: string[];
}

/** Resolve the current user from the session cookie, or null. */
export async function getSessionUser(): Promise<AuthedUser | null> {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE)?.value;
  if (!raw) return null;

  const session = await db.session.findUnique({
    where: { tokenHash: hashToken(raw) },
    include: { user: { include: { role: true, assignments: true, permissionGrant: true } } },
  });

  if (!session || session.revokedAt) return null;
  if (session.expiresAt.getTime() < Date.now()) return null;
  if (session.user.status !== "ACTIVE" || session.user.deletedAt) return null;

  const u = session.user;
  return {
    id: u.id,
    orgId: u.orgId,
    username: u.username,
    fullName: u.fullName,
    email: u.email,
    phone: u.phone,
    position: u.position,
    isSupreme: u.isSupreme,
    status: u.status,
    roleId: u.roleId,
    rolePermissions: u.role ? safePermissions(u.role.permissions) : [],
    overrides: u.permissionGrant.map((o) => ({
      permKey: o.permKey,
      effect: o.effect,
    })),
    sessionDbId: session.id,
    siteIds: u.assignments.map((a) => a.siteId),
  };
}

function safePermissions(json: string): string[] {
  try {
    const arr = JSON.parse(json);
    return Array.isArray(arr) ? arr.map(String) : [];
  } catch {
    return [];
  }
}

export async function revokeSession(sessionId: string, userId: string) {
  await db.session.updateMany({
    where: { id: sessionId, userId },
    data: { revokedAt: new Date() },
  });
}

export async function revokeAllSessions(userId: string, exceptId?: string) {
  await db.session.updateMany({
    where: { userId, revokedAt: null, ...(exceptId ? { id: { not: exceptId } } : {}) },
    data: { revokedAt: new Date() },
  });
}

export async function touchSession(sessionId: string) {
  await db.session.update({
    where: { id: sessionId },
    data: { lastSeenAt: new Date() },
  });
}
