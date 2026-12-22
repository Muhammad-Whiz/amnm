import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { verifyPassword } from "@/lib/auth/password";
import { generateTotpSecret, otpauthUrl, verifyTotp } from "@/lib/auth/totp";
import { audit, fail, json, requireUser } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

// POST /api/auth/2fa — begin setup: returns secret + otpauth URL (not enabled yet)
export async function POST() {
  const guard = await requireUser();
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const secret = generateTotpSecret();
  await db.user.update({ where: { id: user.id }, data: { twoFactorSecret: secret } });

  return json({ secret, otpauthUrl: otpauthUrl(secret, user.username) });
}

// PUT /api/auth/2fa — confirm enable with a valid code
export async function PUT(req: NextRequest) {
  const guard = await requireUser();
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const body = await req.json().catch(() => null);
  const code = body ? String(body.code ?? "") : "";
  const dbUser = await db.user.findUnique({ where: { id: user.id } });
  if (!dbUser?.twoFactorSecret) return fail("Start 2FA setup first", 400);
  if (!verifyTotp(dbUser.twoFactorSecret, code)) return fail("Invalid code", 403);

  await db.user.update({ where: { id: user.id }, data: { twoFactorEnabled: true } });
  await audit({
    orgId: user.orgId, actorId: user.id, action: "auth.2fa_enabled",
    entityType: "User", entityId: user.id,
  });
  return json({ ok: true });
}

// DELETE /api/auth/2fa — disable with password + valid code (brief: proper verification)
export async function DELETE(req: NextRequest) {
  const guard = await requireUser();
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const body = await req.json().catch(() => null);
  const password = body ? String(body.password ?? "") : "";
  const code = body ? String(body.code ?? "") : "";

  const dbUser = await db.user.findUnique({ where: { id: user.id } });
  if (!dbUser?.twoFactorSecret) return fail("2FA is not enabled", 400);
  if (!(await verifyPassword(password, dbUser.passwordHash))) {
    return fail("Password incorrect", 403);
  }
  if (!verifyTotp(dbUser.twoFactorSecret, code)) return fail("Invalid code", 403);

  await db.user.update({
    where: { id: user.id },
    data: { twoFactorEnabled: false, twoFactorSecret: null },
  });
  await audit({
    orgId: user.orgId, actorId: user.id, action: "auth.2fa_disabled",
    entityType: "User", entityId: user.id,
  });
  return json({ ok: true });
}
