import { NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { verifyPassword } from "@/lib/auth/password";
import { verifyTotp } from "@/lib/auth/totp";
import { createSession, setSessionCookie } from "@/lib/auth/session";
import { audit, clientDevice, clientIp, fail, json } from "@/lib/api-auth";
import { rateLimit, clearRateLimit } from "@/lib/auth/ratelimit";

export const dynamic = "force-dynamic";

// POST /api/auth/login  { username, password, totp?, recoveryCode? }
export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail("Invalid JSON");
  }

  const username = String(body.username ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const totp = body.totp ? String(body.totp) : null;
  const recoveryCode = body.recoveryCode ? String(body.recoveryCode) : null;

  if (!username || !password) return fail("Username and password are required");

  const rl = rateLimit(`login:${ip}:${username}`, 5, 60_000, 5 * 60_000);
  if (!rl.ok) {
    return fail(
      `Too many failed attempts. Locked for ${rl.retryAfterSec}s.`,
      429,
      { retryAfter: rl.retryAfterSec }
    );
  }

  const user = await db.user.findUnique({ where: { username } });
  const genericError = fail("Invalid username or password", 401);

  if (!user || user.deletedAt) {
    return genericError;
  }
  if (user.status !== "ACTIVE") {
    return fail("Account suspended. Contact the owner.", 403);
  }

  const pwdOk = await verifyPassword(password, user.passwordHash);
  if (!pwdOk) {
    await auditFailed(user.orgId, user.id, username, "bad_password", ip);
    return genericError;
  }

  // TOTP second factor when enabled (brief Part 4)
  if (user.twoFactorEnabled && user.twoFactorSecret) {
    if (recoveryCode) {
      const codeHash = createHash("sha256")
        .update(recoveryCode.trim().toUpperCase())
        .digest("hex");
      const rc = await db.recoveryCode.findUnique({ where: { codeHash } });
      if (!rc || rc.userId !== user.id || rc.usedAt) {
        await auditFailed(user.orgId, user.id, username, "bad_recovery_code", ip);
        return fail("Invalid recovery code", 401);
      }
      await db.recoveryCode.update({ where: { id: rc.id }, data: { usedAt: new Date() } });
    } else if (totp) {
      if (!verifyTotp(user.twoFactorSecret, totp)) {
        await auditFailed(user.orgId, user.id, username, "bad_totp", ip);
        return fail("Invalid authentication code", 401, { needsTotp: true });
      }
    } else {
      return json({ needsTotp: true });
    }
  }

  const session = await createSession(user.id, clientDevice(req), ip);
  await setSessionCookie(session.token, session.expiresAt);
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await audit({
    orgId: user.orgId,
    actorId: user.id,
    action: "auth.login",
    entityType: "User",
    entityId: user.id,
    meta: { ip, device: clientDevice(req).slice(0, 120) },
  });
  clearRateLimit(`login:${ip}:${username}`);

  return json({ ok: true, mustChangePwd: user.mustChangePwd });
}

async function auditFailed(
  orgId: string,
  actorId: string,
  username: string,
  reason: string,
  ip: string
) {
  await audit({
    orgId,
    actorId,
    action: "auth.login_failed",
    entityType: "User",
    entityId: actorId,
    meta: { username, reason, ip },
  });
}
