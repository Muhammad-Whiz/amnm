import { NextRequest } from "next/server";
import { randomBytes, createHash } from "node:crypto";
import { db } from "@/lib/db";
import { verifyPassword } from "@/lib/auth/password";
import { audit, fail, json, requireUser } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

function generateCodes(n = 10): string[] {
  const codes: string[] = [];
  for (let i = 0; i < n; i++) {
    const raw = randomBytes(4).toString("hex").toUpperCase();
    const raw2 = randomBytes(4).toString("hex").toUpperCase();
    codes.push(`${raw}-${raw2}`);
  }
  return codes;
}

// POST /api/auth/recovery-codes — generate/regenerate (requires password).
// Codes are shown ONCE in the response and stored only as sha256 hashes.
export async function POST(req: NextRequest) {
  const guard = await requireUser();
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const body = await req.json().catch(() => null);
  const password = body ? String(body.password ?? "") : "";
  const dbUser = await db.user.findUnique({ where: { id: user.id } });
  if (!dbUser) return fail("User not found", 404);
  if (!(await verifyPassword(password, dbUser.passwordHash))) {
    return fail("Password incorrect", 403);
  }

  const codes = generateCodes();
  await db.recoveryCode.deleteMany({ where: { userId: user.id, usedAt: null } });
  await db.recoveryCode.createMany({
    data: codes.map((c) => ({
      userId: user.id,
      codeHash: createHash("sha256").update(c).digest("hex"),
    })),
  });

  await audit({
    orgId: user.orgId, actorId: user.id, action: "auth.recovery_codes_regenerated",
    entityType: "User", entityId: user.id,
  });

  return json({ codes, warning: "Store these now — they are shown only once." });
}

// GET /api/auth/recovery-codes — how many unused codes remain (never the codes)
export async function GET() {
  const guard = await requireUser();
  if ("response" in guard) return guard.response;
  const remaining = await db.recoveryCode.count({
    where: { userId: guard.user.id, usedAt: null },
  });
  return json({ remaining });
}
